# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""The wardrobe, cut from whichever body wears it.

A garment is a volume grown outward from the body's own distance field, kept
to the limbs it covers and trimmed by hems, so the same item fits Eva, Adam
and Kai without a separate pattern for anyone. Cloth is solid: whatever a hem
opens onto is the body region next to it, which the garment never hides.
Layers keep their order by distance alone — a top sits a few millimetres off
the skin, outerwear more than a centimetre — so nothing worn can pass through
anything else worn with it. Every piece takes its skinning from the skin
beneath it.
"""
import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from anatomy import FINGERS, INDEX, TOPOLOGY
from figure import dense, top4, transfer
from sdf import Grid, cone, ellipsoid, box, evaluate, finish, frame, loft, smax, smin, smooth_step, unit

HERE = Path(__file__).resolve().parent
NAMES = [b for b, _ in TOPOLOGY]


def limb_of(bone):
    head = bone.split("_")[0]
    side = bone[-1]
    if head in ("head", "jaw", "eye"):
        return "head"
    if head in ("hand",) + FINGERS:
        return "hand_" + side
    if head in ("upperarm", "forearm"):
        return "arm_" + side
    if head in ("thigh", "shin"):
        return "leg_" + side
    if head in ("foot", "toe"):
        return "foot_" + side
    return "torso"


LIMB_IDS = ["torso", "head", "arm_L", "arm_R", "hand_L", "hand_R", "leg_L", "leg_R",
            "foot_L", "foot_R"]
BONE_LIMB = np.array([LIMB_IDS.index(limb_of(b)) for b in NAMES])


class Fitting:
    """Everything a garment needs to know about the body under it."""

    def __init__(self, body, prims, surfaces, palette):
        self.body = body
        self.j = body.j
        self.prims = [p for p in prims if not p.subtract]
        self.v = np.vstack([s[0] for s in surfaces])
        self.jo = np.vstack([s[1] for s in surfaces])
        self.we = np.vstack([s[2] for s in surfaces])
        self.limb = BONE_LIMB[self.jo[np.arange(len(self.jo)), np.argmax(self.we, axis=1)]]
        self.tree = cKDTree(self.v)
        self.palette = palette

    def field(self, lo, hi, step, prims=None):
        g = Grid(lo, hi, step)
        for p in (self.prims if prims is None else prims):
            a, b = p.bounds()
            if np.all(b > g.lo) and np.all(a < hi):
                g.add(p)
        return g

    def limbs(self, points):
        _, idx = self.tree.query(points)
        return self.limb[idx]

    def weights(self, points, falloff=None):
        return transfer(points, self.v, self.jo, self.we, falloff=falloff)


# ── garment construction ────────────────────────────────────────────────────
def plane(origin, normal):
    """Positive on the side `normal` points to: that side is cut away."""
    o, n = np.asarray(origin, float), unit(normal)
    return lambda p: (p - o) @ n


def near_plane(p, origin, normal, width):
    d = (p - np.asarray(origin, float)) @ unit(normal)
    return np.exp(-(d / width) ** 2)


def solid(fit, lo, hi, step, shape, limbs, budget, smooth=6, body=None, band=.11, aux=(),
          keep_largest=True, agg=3):
    """Mesh the volume `shape(points, body_field, limb, *aux_fields)` over a
    box. Only a band around the body is evaluated; farther out is outside."""
    import time
    t0 = time.time()
    g = fit.field(lo, hi, step, body)
    flat = g.points().reshape(-1, 3)
    B = g.field.reshape(-1).astype(float)
    sel = np.nonzero(B < band)[0] if body is None or body else np.arange(len(B))
    p = flat[sel]
    lab = fit.limbs(p) if limbs else np.zeros(len(p), int)
    fields = [fit.field(lo, hi, step, a).field.reshape(-1)[sel].astype(float) for a in aux]
    G = shape(p, B[sel], lab, *fields)
    if limbs:
        allowed = np.isin(lab, [LIMB_IDS.index(x) for x in limbs])
        G = np.where(allowed, G, np.maximum(G, .004))
    full = np.full(len(B), .02)
    full[sel] = G
    g.field = full.reshape(g.shape).astype(np.float32)
    mesh = finish(g.mesh(), budget, smooth=smooth, keep_largest=keep_largest, agg=agg)
    print("  solid %s pts=%d %.1fs" % (g.shape, len(sel), time.time() - t0), flush=True)
    return mesh


def sides():
    return (("L", 1), ("R", -1))


def arm_t(fit, p, s):
    j = fit.j
    sh, el = j["upperarm_" + s], j["forearm_" + s]
    return (p - sh) @ unit(el - sh)


def along_arm(fit, p, s):
    """Distance from the shoulder joint following the bent arm."""
    j = fit.j
    sh, el, wr = j["upperarm_" + s], j["forearm_" + s], j["hand_" + s]
    l1 = np.linalg.norm(el - sh)
    t1 = (p - sh) @ unit(el - sh)
    t2 = (p - el) @ unit(wr - el)
    return np.where(t1 < l1, t1, l1 + t2)


def bbox(fit, z0, z1, wide=.62, deep=.42):
    return np.array([-wide, -deep / 2 - .04, z0]), np.array([wide, deep / 2 + .04, z1])


# Tops ----------------------------------------------------------------------
def top(fit, *, offset, sleeve, hem, neck_extra, budget, drape=0.0, cuff=.0, rib=.0,
        neckline_drop=0.0, folds=.0016, loose=0.0):
    """A top: trunk to `hem` above the hip joint, sleeves to `sleeve` metres
    along the arm, a crew neckline `neck_extra` off the neck."""
    b, j = fit.body, fit.j
    hem_z = j["hips"][2] + hem
    axis = unit(j["head"] - j["neck"])
    neck_r = b.p["neck_radius"] + neck_extra
    shoulder_z = j["neck"][2] - .05 - neckline_drop
    extras = []
    t = b.torso_sections().copy()
    t[:, 1] += offset + drape * .3 + loose
    t[:, 2] += offset + drape + loose
    t[:, 5] += offset + loose * .7
    keep = t[:, 0] > hem_z - .04
    if keep.sum() >= 3:
        extras.append(loft("@", t[keep], blend=.04))
    if b.p["bust"] > 0:
        bx = .078
        z = b.H * .72
        front = b._front_depth(z)
        extras.append(cone("@", [bx, -front + .005, z], [-bx, -front + .005, z],
                           b.p["bust"] * .7 + offset, b.p["bust"] * .7 + offset, blend=.05))
        # Below the bust the cloth falls rather than following the waist in.
        extras.append(loft("@", np.array([[hem_z, t[0, 1], front * .85, 0, t[0, 4], .03],
                                          [z, b._half_width(z) * .8, front + offset * .5, 0, t[0, 4], .03]]),
                           blend=.05))
    for s, x in sides():
        if loose:
            sh, el, wr = j["upperarm_" + s], j["forearm_" + s], j["hand_" + s]
            r = b.p["arm_radius"]
            extras.append(cone("@", sh + unit(el - sh) * .04, el, r * 1.2 + loose, r * .95 + loose, blend=.03))
            if sleeve > np.linalg.norm(el - sh):
                extras.append(cone("@", el, wr, r * .95 + loose, r * .75 + loose * .8, blend=.03))

    def shape(p, B, lab):
        off = np.full(len(p), offset)
        # Folds: soft horizontal ripples low on the trunk, rings at the elbow.
        off += folds * np.sin(p[:, 2] * 95 + np.sin(p[:, 0] * 40) * 2) * smooth_step((hem_z + .25 - p[:, 2]) / .2)
        G = B - off
        for e in extras:
            G = smin(G, e.distance(p), e.blend)
        # Hem and neckline.
        rib_n = 0
        G = smax(G, hem_z - p[:, 2], .008)
        d = p - j["neck"]
        radial = np.linalg.norm(d - np.outer(d @ axis, axis), axis=1)
        inside = np.minimum(neck_r - radial, p[:, 2] - shoulder_z)
        G = smax(G, inside, .009)
        if rib:
            G -= rib * np.exp(-((radial - neck_r) / .006) ** 2) * (p[:, 2] > shoulder_z - .03)
            G -= rib * np.exp(-((p[:, 2] - hem_z) / .012) ** 2)
        for s, x in sides():
            on_arm = (lab == LIMB_IDS.index("arm_" + s)) | (lab == LIMB_IDS.index("hand_" + s))
            a = along_arm(fit, p, s)
            G = np.where(on_arm, smax(G, a - sleeve, .008), G)
            if cuff:
                G = G - np.where(on_arm, cuff * np.exp(-((a - sleeve + .012) / .012) ** 2), 0)
            elbow = np.linalg.norm(j["forearm_" + s] - j["upperarm_" + s])
            G = G - np.where(on_arm, folds * 1.4 * np.sin(a * 140) * np.exp(-((a - elbow) / .05) ** 2), 0)
        return G

    lo, hi = bbox(fit, hem_z - .05, j["neck"][2] + .06, wide=.62)
    return solid(fit, lo, hi, .0045, shape, ["torso", "arm_L", "arm_R"], budget)


# Bottoms -------------------------------------------------------------------
def under_tops(G, p, B, j):
    """Whatever a bottom does at the waist stays within 1.5 mm of the body
    there: every top ends below the hips and stands at least 3 mm off, so a
    waistband never shows through the cloth worn over it."""
    w = smooth_step((p[:, 2] - (j["hips"][2] - .04)) / .03)
    return G + w * np.maximum(0, (B - .0015) - G)


def trousers(fit, *, offset, flare, budget, rise=.06, hem=.035, folds=.002, waistband=.003):
    b, j = fit.body, fit.j
    waist_z = j["hips"][2] + rise
    extras = []
    for s, x in sides():
        hip, knee, ankle = j["thigh_" + s], j["shin_" + s], j["foot_" + s]
        r = b.p["thigh_radius"]
        extras.append(cone("@", hip + [x * .012, .004, -.02], knee, r * 1.04 + offset, r * .62 + flare * .5, blend=.04))
        extras.append(cone("@", knee, ankle + [0, 0, hem - .01], r * .62 + flare * .5, .046 * b.S + flare, blend=.04))
    t = b.torso_sections().copy()
    t[:, 1:3] += offset + .002
    t[:, 5] += offset + .002
    keep = t[:, 0] < waist_z + .05
    extras.append(loft("@", t[keep], blend=.04))

    def shape(p, B, lab):
        off = np.full(len(p), offset)
        G = B - off
        for e in extras:
            G = smin(G, e.distance(p), e.blend)
        # Stacked folds above the hem, a softer set behind the knee.
        for s, x in sides():
            knee, ankle = j["shin_" + s], j["foot_" + s]
            mine = np.sign(p[:, 0]) == x
            G -= np.where(mine, folds * np.sin(p[:, 2] * 120 + p[:, 0] * 30)
                          * np.exp(-((p[:, 2] - ankle[2] - .09) / .07) ** 2), 0)
            G -= np.where(mine, folds * .8 * np.sin(p[:, 2] * 160)
                          * np.exp(-((p[:, 2] - knee[2]) / .04) ** 2) * (p[:, 1] > knee[1]), 0)
        G = smax(G, p[:, 2] - waist_z, .008)
        G -= waistband * np.exp(-((p[:, 2] - waist_z + .018) / .01) ** 4)
        G = smax(G, (j["foot_L"][2] + hem) - p[:, 2], .008)
        return under_tops(G, p, B, j)

    lo, hi = bbox(fit, j["foot_L"][2] + hem - .02, waist_z + .03, wide=.4)
    return solid(fit, lo, hi, .0045, shape, ["torso", "leg_L", "leg_R"], budget)


def skirt(fit, *, offset, hem_drop, budget):
    shape, lo, hi = skirt_shape(fit, offset=offset, hem_drop=hem_drop)
    return solid(fit, lo, hi, .0045, shape, ["torso", "leg_L", "leg_R"], budget, band=FLARED)


# A flared hem stands farther from the legs than any body volume reaches, where
# the lattice holds no distance at all; such cloth is evaluated over its whole
# box instead of a band around the body, or the band would trim the flare.
FLARED = np.inf


def skirt_shape(fit, *, offset, hem_drop, waist=.07):
    b, j = fit.body, fit.j
    waist_z = j["hips"][2] + waist
    hem_z = j["shin_L"][2] - hem_drop
    t = b.torso_sections()
    hw, hb = b._half_width(j["hips"][2] - .02), np.interp(j["hips"][2], t[:, 0], t[:, 5])
    hf = b._front_depth(j["hips"][2])
    # The loft runs on past the hem, so the hem is cut through straight cloth
    # rather than through the rounded end of the shell.
    rows = np.array([[hem_z - .08, hw * 1.46, hf * 1.66, 0, .01, hb * 1.6],
                     [hem_z, hw * 1.42, hf * 1.6, 0, .01, hb * 1.55],
                     [j["shin_L"][2], hw * 1.32, hf * 1.42, 0, .01, hb * 1.4],
                     [j["thigh_L"][2] - .1, hw * 1.18, hf * 1.2, 0, .01, hb * 1.18],
                     [j["hips"][2] - .03, hw + offset + .006, hf + offset + .01, 0, .01, hb + offset + .008],
                     [waist_z + .02, b._half_width(waist_z) + offset, b._front_depth(waist_z) + offset, 0, .005,
                      np.interp(waist_z, t[:, 0], t[:, 5]) + offset]])
    shell = loft("@", rows, blend=.03)

    def shape(p, B, lab):
        G = smin(B - offset, shell.distance(p), .03)
        theta = np.arctan2(p[:, 0], -p[:, 1])
        depth = smooth_step((j["hips"][2] - p[:, 2]) / (j["hips"][2] - hem_z))
        G -= .006 * depth * np.sin(theta * 11 + 1.3) ** 2
        G = smax(G, p[:, 2] - waist_z, .008)
        G -= .0025 * np.exp(-((p[:, 2] - waist_z + .016) / .01) ** 4)
        G = smax(G, hem_z - p[:, 2], .008)
        return under_tops(G, p, B, j)

    lo, hi = bbox(fit, hem_z - .02, waist_z + .03, wide=.45, deep=.5)
    return shape, lo, hi


def skirt_weights(fit, j):
    """A skirt moves with the pelvis at the waist and partly with the legs
    lower down, so walking swings it rather than splitting it. The legs'
    share only grows toward the hem: cloth that followed a thigh more at
    mid-length than at the hem would swing out over its own lower half."""
    hips = INDEX["hips"]
    thigh_l, thigh_r = INDEX["thigh_L"], INDEX["thigh_R"]

    def falloff(points, acc):
        below = j["hips"][2] - points[:, 2]
        # The body's own weights hold only at the waistband.
        t = smooth_step((below + .03) / .12)
        # At the hem the cloth goes nearly wherever the knee goes, or a
        # striding shin cuts through it.
        k = .95 * smooth_step(below / .5)
        # A wide hand-over between the legs: a narrow one shears the front
        # panel into a flap when one knee comes forward.
        side = smooth_step((points[:, 0] + .1) / .2)
        mix = np.zeros_like(acc)
        mix[:, hips] = 1 - k
        mix[:, thigh_l] = k * side
        mix[:, thigh_r] = k * (1 - side)
        return acc * (1 - t[:, None]) + mix * t[:, None]
    return falloff


# Shoes ---------------------------------------------------------------------
def shoes(fit, *, collar, sole, toe_lift, budget, heel=0.0, offset=.006):
    b, j = fit.body, fit.j
    meshes = []
    for s, x in sides():
        feet = [p for p in fit.prims if p.bone in ("foot_" + s, "toe_" + s)]
        ankle, toe = j["foot_" + s], j["toe_" + s]
        fl = b.p["foot_length"]
        heel_pt = ankle + [0, fl * .16, 0]
        centre = (heel_pt + toe) / 2
        sole_box = box("@", [centre[0], centre[1] - .012, sole / 2 - .001],
                       [.05, fl * .5 + .025, sole / 2], .012, blend=.0)

        def upper(p, B, lab, feet=feet, sole_box=sole_box):
            q = p.copy()
            q[:, 2] = np.maximum(p[:, 2], sole + .006)
            F = np.full(len(p), 1.0)
            for pr in feet:
                F = smin(F, pr.distance(q), pr.blend)
            G = smin(B - offset, F - offset - .004, .02)
            # Toe box: rounded and a touch lifted.
            G = smin(G, ellipsoid("@", toe + [0, -.035, .002 + toe_lift], (.046, .05, .03)).distance(p), .03)
            G = smax(G, p[:, 2] - (ankle[2] + collar), .004)
            G -= .002 * np.exp(-((p[:, 2] - ankle[2] - collar + .008) / .006) ** 2)
            return smax(G, sole * .55 - p[:, 2], .002)

        lo = np.array([centre[0] - .09, centre[1] - fl * .7, -.005])
        hi = np.array([centre[0] + .09, centre[1] + fl * .6, ankle[2] + collar + .02])
        up = solid(fit, lo, hi, .0026, upper, ["foot_L", "foot_R", "leg_L", "leg_R"], budget // 2,
                   smooth=4)

        def sole_shape(p, B, lab, feet=feet):
            q = p.copy()
            q[:, 2] = sole + .012
            F = np.full(len(p), 1.0)
            for pr in feet:
                F = smin(F, pr.distance(q), pr.blend)
            G = F - offset - .009
            G = smax(G, -p[:, 2], .002)
            top = sole + np.where(p[:, 1] > ankle[1] - fl * .15, heel, 0)
            G = smax(G, p[:, 2] - top, .002)
            return G

        so = solid(fit, lo, hi, .0026, sole_shape, None, budget // 4, smooth=3)
        meshes.append((s, up, so))
    return meshes


# Hair ----------------------------------------------------------------------
def head_field_prims(body):
    return [p for p in body.head_prims() if not p.subtract]


def hair(fit, style, budget):
    b, j = fit.body, fit.j
    S = b.S
    hp = b.hp
    centre = hp(0, .015, .025)
    heads = head_field_prims(b)
    body_prims = fit.prims

    def hairline(p):
        """Positive where scalp is bare: forehead, temples, around the ears, nape."""
        d = (p - centre) / S
        az = np.arctan2(d[:, 0], -d[:, 1])           # 0 front, ±pi back
        front = .062 - .012 * np.cos(az * 2.2) ** 2
        level = np.interp(np.abs(az), [0, .55, 1.15, 1.6, 2.1, np.pi],
                          [.062, .055, .02, -.01, -.055, -.068])
        line = d[:, 2] + .025 - level
        # Clear the ears.
        e = np.full(len(p), -1.0)
        for x in (1, -1):
            de = d - np.array([x * .078, .016, -.008])
            e = np.maximum(e, .03 - np.linalg.norm(de * [1, 1.1, .85], axis=1))
        return np.maximum(-line, e) if style in ("crop", "side-part") else -line

    extras = []
    thick = {"crop": .007, "side-part": .011, "bob": .012, "long": .012, "ponytail": .006}[style]
    if style == "side-part":
        extras.append(ellipsoid("@", hp(-.012, -.035, .1), (.065, .06, .03), blend=.03))
        extras.append(ellipsoid("@", hp(.02, -.06, .085), (.05, .04, .024), blend=.025))
    if style == "bob":
        rows = np.array([[ -.07, .085, .095, 0, .012, .102],
                         [ -.035, .09, .095, 0, .012, .108],
                         [ .03, .088, .1, 0, .015, .112],
                         [ .1, .07, .08, 0, .015, .095],
                         [ .135, .02, .02, 0, .02, .03]])
        rows[:, [1, 2, 3, 4, 5]] *= S
        rows[:, 0] = b.eye_z + rows[:, 0] * S
        extras.append(loft("@", rows, blend=.02))
    if style == "long":
        top_z = b.eye_z + .04 * S
        bottom = j["chest"][2] - .02
        back = np.array([0, .1 * S, 0])
        for x in (-.05, 0, .05):
            extras.append(cone("@", hp(x, .05, .03), np.array([x * 1.6 * S, j["chest"][1] + .1 + abs(x) * .3,
                                                                  bottom]),
                               .05 * S, .035, blend=.04))
        for x in (1, -1):
            extras.append(cone("@", hp(x * .07, .01, .02), np.array([x * .1, j["chest"][1] + .07, bottom + .05]),
                               .03 * S, .022, blend=.04))
    if style == "ponytail":
        base = hp(0, .105, .035)
        extras.append(ellipsoid("@", base, (.022 * S, .02 * S, .02 * S), blend=.01))
        extras.append(cone("@", base + [0, .015, -.01], base + [0, .045, -.12], .02 * S, .012 * S, blend=.02))
        extras.append(cone("@", base + [0, .045, -.12], base + [0, .03, -.2], .012 * S, .004 * S, blend=.02))

    def shape(p, B, lab, H):
        d = (p - centre) / S
        az = np.arctan2(d[:, 0], -d[:, 1])
        pol = np.arctan2(np.hypot(d[:, 0], d[:, 1]), d[:, 2])
        top_bias = smooth_step((d[:, 2] + .02) / .12)
        line = hairline(p)
        # Thinning toward the hairline: a shell cut off at full thickness
        # leaves a ledge, at the nape most of all where long hair falls on.
        th = .0025 + (thick * (.8 + .2 * top_bias) - .0025) * smooth_step(-line / .025)
        # Strands: grooves running from the crown, broken by a slow wave, and
        # fading out at the crown where every groove meets.
        # ... and fading out towards the hairline, which a groove would
        # otherwise cut into a saw edge.
        groove = (.0011 * np.sin(az * 70 + np.sin(pol * 9) * 1.4) * smooth_step(pol / .5)
                  * smooth_step(-line / .012))
        G = H - th - groove
        G = smax(G, line, .005)
        for e in extras:
            E = e.distance(p)
            E -= .0012 * np.sin(az * 60 + p[:, 2] * 40)
            G = smin(G, E, e.blend)
        # Hair is never inside the body under it.
        G = smax(G, -(B - .0008), .003)
        G = smax(G, -(H - .0015), .002)
        return G

    lo = np.array([-.17, -.16, j["chest"][2] - .1 if style == "long" else b.eye_z - .14])
    hi = np.array([.17, .19, b.H + .03])
    step = .0016
    return solid(fit, lo, hi, step, shape, None, budget, smooth=3, body=body_prims, band=.16,
                 aux=[heads], agg=3)


def hair_weights(fit):
    j = fit.j
    head, chest, neck = INDEX["head"], INDEX["chest"], INDEX["neck"]

    def falloff(points, acc):
        out = np.zeros_like(acc)
        t = smooth_step((j["head"][2] - .02 - points[:, 2]) / .14)
        out[:, head] = 1 - t
        out[:, neck] = t * .4
        out[:, chest] = t * .6
        return out
    return falloff


# Accessories ---------------------------------------------------------------
def glasses(fit, budget):
    b = fit.body
    hp, S = b.hp, b.S
    prims = []
    for x in (1, -1):
        c = hp(x * .032, -.098, -.002)
        ring = []
        for k in range(24):
            a0, a1 = 2 * np.pi * k / 24, 2 * np.pi * (k + 1) / 24
            p0 = c + np.array([np.cos(a0) * .022 * S, 0, np.sin(a0) * .019 * S])
            p1 = c + np.array([np.cos(a1) * .022 * S, 0, np.sin(a1) * .019 * S])
            prims.append(cone("@", p0, p1, .0016 * S, .0016 * S, blend=.001))
        prims.append(cone("@", c + [x * .022 * S, .0, .004 * S], hp(x * .074, -.0, .012),
                          .0014 * S, .0014 * S, blend=.002))
        prims.append(cone("@", hp(x * .074, .0, .012), hp(x * .076, .03, -.01), .0013 * S, .0013 * S,
                          blend=.004))
    prims.append(cone("@", hp(.011, -.1, .006), hp(-.011, -.1, .006), .0014 * S, .0014 * S, blend=.002))
    lo = hp(-.1, -.12, -.04)
    hi = hp(.1, .05, .04)

    def shape(p, B, lab):
        G = np.full(len(p), 1.0)
        for pr in prims:
            G = smin(G, pr.distance(p), pr.blend)
        return G

    return solid(fit, lo, hi, .0007, shape, None, budget, smooth=2, body=[])


def earrings(fit, budget):
    b = fit.body
    prims = [ellipsoid("@", b.hp(x * .0805, .02, -.036), (.0032 * b.S,) * 3, blend=0) for x in (1, -1)]
    lo, hi = b.hp(-.1, -.02, -.06), b.hp(.1, .05, -.01)

    def shape(p, B, lab):
        return np.minimum(*[pr.distance(p) for pr in prims])

    return solid(fit, lo, hi, .0005, shape, None, budget, smooth=1, body=[])


def watch(fit, budget):
    j, b = fit.j, fit.body
    s = "L"
    el, wr = j["forearm_" + s], j["hand_" + s]
    u = unit(wr - el)
    c = wr - u * .035
    r = b.p["arm_radius"] * .58 + .004
    n, w = b.hand_frame[s][1], b.hand_frame[s][2]
    band = [cone("@", c - u * .009, c + u * .009, r, r, blend=0)]
    face = cone("@", c - n * (r + .002), c - n * (r - .004), .017, .017, blend=.001)
    lo, hi = c - .07, c + .07

    def shape(p, B, lab):
        G = band[0].distance(p)
        G = np.maximum(G, -(B - .0015))
        return np.minimum(G, face.distance(p) - .001)

    return solid(fit, lo, hi, .0006, shape, None, budget, smooth=1)


def brows(fit, budget):
    """Eyebrows: a thin layer on the brow ridge, thicker at the head of the
    brow and tapering to the tail."""
    b = fit.body
    hp, S = b.hp, b.S
    heads = head_field_prims(b)
    arcs = []
    weight = .7 + .5 * (1 - b.p["feminine"])
    depth = np.linspace(-.14, -.02, 481)
    for x in (1, -1):
        pts = []
        for t in np.linspace(0, 1, 9):
            # Each sample sits on the skin of the brow ridge, found by a ray
            # from the front, so the brow follows the face it is grown on.
            u, z = x * (.012 + .042 * t), .0185 + .007 * np.sin(np.pi * t ** .8)
            ray = np.array([hp(u, y, z) for y in depth])
            inside = np.nonzero(evaluate(heads, ray) < 0)[0]
            y = depth[inside[0]] if len(inside) else -.086
            pts.append(hp(u, y - .0008, z))
        for k in range(8):
            r0 = (.0036 - .0022 * k / 8) * S * weight
            r1 = (.0036 - .0022 * (k + 1) / 8) * S * weight
            arcs.append(cone("@", pts[k], pts[k + 1], r0, r1, blend=.002))

    def shape(p, B, lab, H):
        A = np.full(len(p), 1.0)
        for a in arcs:
            A = smin(A, a.distance(p), a.blend)
        return np.maximum(A, np.abs(H - .0004) - .0009)

    lo, hi = hp(-.075, -.11, -.01), hp(.075, -.05, .045)
    return solid(fit, lo, hi, .0005, shape, None, budget, smooth=2, body=heads, band=.02,
                 aux=[heads], keep_largest=False)


def beanie(fit, budget):
    b = fit.body
    hp, S = b.hp, b.S
    heads = head_field_prims(b)
    edge = plane(hp(0, -.08, .045), [0, -.4, -1])

    def shape(p, B, lab, H):
        d = (p - hp(0, .015, .02)) / S
        az = np.arctan2(d[:, 0], -d[:, 1])
        G = H - .02 * S - .0016 * np.sin(az * 48) ** 2
        G = smin(G, ellipsoid("@", hp(0, .025, .1), (.07 * S, .07 * S, .04 * S)).distance(p), .03)
        G = smax(G, edge(p), .003)
        G -= .004 * np.exp(-(edge(p) / .02 + .9) ** 2 * 4)
        return smax(G, -(H - .006), .003)

    lo, hi = hp(-.12, -.13, -.02), hp(.12, .14, .16)
    return solid(fit, lo, hi, .0016, shape, None, budget, smooth=3, body=heads, band=.05,
                 aux=[heads])


# ── colour ──────────────────────────────────────────────────────────────────
def stripes(mesh, fit, a, b, period=.026):
    j = fit.j
    v = mesh.vertices
    coord = v[:, 2].copy()
    for s, x in sides():
        arm = fit.limbs(v) == LIMB_IDS.index("arm_" + s)
        coord = np.where(arm, along_arm(fit, v, s) * 1.0 + 7, coord)
    t = smooth_step((np.sin(coord / period * np.pi) + .15) / .3)
    return np.asarray(a)[None] * (1 - t[:, None]) + np.asarray(b)[None] * t[:, None]


# ── catalogue ───────────────────────────────────────────────────────────────
PALETTE = {
    "tee_white": ("#f1efe9", .9, 0), "tee_black": ("#26262a", .92, 0),
    "stripe": ("#ffffff", .9, 0), "oxford": ("#bccbe0", .85, 0), "button": ("#f3f0e8", .4, 0),
    "denim": ("#3a4c72", .88, 0), "twill_sand": ("#c7b392", .88, 0),
    "skirt_charcoal": ("#3d3e44", .9, 0), "slip_sage": ("#8fa58a", .55, 0),
    "fleece_grey": ("#a9aaa9", .95, 0), "zip": ("#c9cbcf", .35, .8),
    "canvas_ochre": ("#9a6a33", .9, 0), "leather_white": ("#f2f1ec", .55, 0),
    "rubber_white": ("#e8e6e0", .8, 0), "leather_brown": ("#6b452b", .5, 0),
    "rubber_dark": ("#2a2522", .8, 0), "beanie_rust": ("#a5512f", .95, 0),
    "frame": ("#1d1b1b", .3, .1), "silver": ("#c8ccd1", .2, .95), "steel": ("#b9bdc2", .25, .9),
    "watch_face": ("#1c2a3a", .2, 0), "hair": ("#000000", .5, 0),
}


def table():
    return json.loads((HERE / "wardrobe.json").read_text())


def wardrobe(body, person, whole, js, ws, head, hj, hw, palette):
    """Every item of the shared catalogue, cut for this body."""
    palette.update(PALETTE)
    palette["hair"] = (person["hair_colour"], .48, 0)
    fit = Fitting(body, body.body_prims() + body.head_prims() + body.hand_prims("L")
                  + body.hand_prims("R"),
                  [(whole.vertices, js, ws), (head.vertices, hj, hw)], palette)
    j = body.j
    items = []

    def piece(name, mesh, material, falloff=None, colours=None):
        jo, we = fit.weights(mesh.vertices, falloff)
        return (name, np.asarray(mesh.vertices), np.asarray(mesh.vertex_normals),
                np.asarray(mesh.faces), material, jo, we, colours)

    hair_falloff = hair_weights(fit)
    for style in ("crop", "side-part", "bob", "long", "ponytail"):
        m = hair(fit, style, 14000 if style in ("long", "bob") else 10000)
        items.append(("hair/" + style, [piece("hair_" + style, m, "hair", hair_falloff)]))

    tee = dict(offset=.0045, sleeve=.13 * body.H / 1.8, hem=-.03, neck_extra=.012, rib=.0015,
               cuff=.0016, budget=11000)
    m = top(fit, **tee)
    items.append(("top/tee-white", [piece("tee_white", m, "tee_white")]))
    items.append(("top/tee-black", [piece("tee_black", m, "tee_black")]))
    long_sleeve = body.p["upperarm"] + body.p["forearm"] - .012
    m = top(fit, offset=.005, sleeve=long_sleeve, hem=-.04, neck_extra=.011, rib=.0015,
            cuff=.0022, budget=13000)
    items.append(("top/longsleeve-stripe",
                  [piece("longsleeve_stripe", m, "stripe",
                         colours=stripes(m, fit, [.93, .91, .86], [.16, .2, .32]))]))
    m = top(fit, offset=.0065, sleeve=long_sleeve - .004, hem=-.06, neck_extra=.006, rib=.0,
            cuff=.003, loose=.006, budget=13000)
    collar = shirt_collar(fit, 3000)
    items.append(("top/shirt-oxford", [piece("shirt_oxford", m, "oxford"),
                                       piece("shirt_collar", collar, "oxford"),
                                       piece("shirt_buttons", buttons(fit, .0072, 6, 1500), "button")]))

    m = trousers(fit, offset=.004, flare=.006, budget=12000)
    items.append(("bottom/jeans-indigo", [piece("jeans", m, "denim")]))
    m = trousers(fit, offset=.006, flare=.016, rise=.07, budget=12000, folds=.0015)
    items.append(("bottom/trousers-sand", [piece("trousers", m, "twill_sand")]))
    m = skirt(fit, offset=.004, hem_drop=.14, budget=11000)
    items.append(("bottom/skirt-midi", [piece("skirt", m, "skirt_charcoal", skirt_weights(fit, j))]))
    m = slip_dress(fit, budget=14000)
    items.append(("dress/slip-sage", [piece("slip_dress", m, "slip_sage", skirt_weights(fit, j))]))

    m = top(fit, offset=.016, sleeve=long_sleeve + .004, hem=-.065, neck_extra=.03, rib=.003,
            cuff=.004, loose=.01, folds=.0025, neckline_drop=-.03, budget=15000)
    items.append(("outerwear/hoodie-zip", [piece("hoodie", m, "fleece_grey"),
                                           piece("hood", hood(fit, 4000), "fleece_grey"),
                                           piece("zip", zipper(fit, .019, 1200), "zip")]))
    m = top(fit, offset=.017, sleeve=long_sleeve - .006, hem=-.09, neck_extra=.026, rib=.0,
            cuff=.003, loose=.011, folds=.0022, budget=15000)
    items.append(("outerwear/chore-jacket", [piece("chore_jacket", m, "canvas_ochre"),
                                             piece("jacket_collar", jacket_collar(fit, 3000), "canvas_ochre"),
                                             piece("jacket_buttons", buttons(fit, .0185, 5, 1500), "steel")]))

    parts = []
    for s, up, so in shoes(fit, collar=.035, sole=.026, toe_lift=.0, budget=9000):
        parts += [piece("sneaker_upper_" + s, up, "leather_white"), piece("sneaker_sole_" + s, so, "rubber_white")]
    items.append(("shoes/sneakers-white", parts))
    parts = []
    for s, up, so in shoes(fit, collar=.1, sole=.03, toe_lift=.002, heel=.008, budget=9000, offset=.008):
        parts += [piece("boot_upper_" + s, up, "leather_brown"), piece("boot_sole_" + s, so, "rubber_dark")]
    items.append(("shoes/boots-brown", parts))

    items.append(("headwear/beanie", [piece("beanie", beanie(fit, 5000), "beanie_rust", hair_falloff)]))
    items.append(("accessory/glasses-round", [rigid(fit, "glasses", glasses(fit, 3000), "frame", "head")]))
    items.append(("accessory/earrings-silver", [rigid(fit, "earrings", earrings(fit, 600), "silver", "head")]))
    w = watch(fit, 2400)
    items.append(("accessory/watch-steel", [rigid(fit, "watch", w, "steel", "forearm_L")]))

    brow = brows(fit, 2500)
    tab = table()
    tab["default_outfit"] = person["default_outfit"]
    ids = [i["id"] for i in tab["items"]]
    built = [i for i, _ in items]
    if sorted(ids) != sorted(built):
        raise ValueError("wardrobe table and built items differ: %s" % set(ids) ^ set(built))
    items.sort(key=lambda it: ids.index(it[0]))
    return tab, items, [piece("brows", brow, "brow", hair_falloff)]


def rigid(fit, name, mesh, material, bone):
    n = len(mesh.vertices)
    jo = np.zeros((n, 4), "<u2")
    jo[:, 0] = INDEX[bone]
    we = np.zeros((n, 4), "<f4")
    we[:, 0] = 1
    return (name, np.asarray(mesh.vertices), np.asarray(mesh.vertex_normals), np.asarray(mesh.faces),
            material, jo, we, None)


# Details -------------------------------------------------------------------
def front_line(fit, depth):
    """Points down the centre front of the trunk, `depth` off the skin."""
    b, j = fit.body, fit.j
    zs = np.linspace(j["neck"][2] - .05, j["hips"][2] - .02, 40)
    pts = np.array([[0, -b._front_depth(z) - depth, z] for z in zs])
    if b.p["bust"] > 0:
        z = b.H * .72
        pts[:, 1] = np.minimum(pts[:, 1], -b._front_depth(z) - depth - b.p["bust"] * .2)
    return pts


def buttons(fit, depth, count, budget):
    pts = front_line(fit, depth)
    picks = pts[np.linspace(3, len(pts) - 3, count).astype(int)]
    prims = [cone("@", p + [0, .0015, 0], p - [0, .0015, 0], .0055, .0055, blend=0) for p in picks]
    lo, hi = pts.min(0) - .02, pts.max(0) + .02

    def shape(p, B, lab):
        return np.min([pr.distance(p) for pr in prims], axis=0)

    return solid(fit, lo, hi, .0008, shape, None, budget, smooth=1, body=[])


def zipper(fit, depth, budget):
    pts = front_line(fit, depth)
    prims = [cone("@", a, b, .0028, .0028, blend=.002) for a, b in zip(pts[:-1], pts[1:])]
    pull = pts[2] + [0, -.004, -.01]
    prims.append(box("@", pull, (.004, .0015, .011), .001, blend=0))
    lo, hi = pts.min(0) - .03, pts.max(0) + .03

    def shape(p, B, lab):
        return np.min([pr.distance(p) for pr in prims], axis=0)

    return solid(fit, lo, hi, .0012, shape, None, budget, smooth=1, body=[])


def shirt_collar(fit, budget):
    b, j = fit.body, fit.j
    axis = unit(j["head"] - j["neck"])
    r = b.p["neck_radius"] + .011
    base = j["neck"] + [0, .0, -.02]

    def shape(p, B, lab):
        d = p - base
        h = d @ axis
        radial = np.linalg.norm(d - np.outer(h, axis), axis=1)
        band = np.maximum(np.abs(radial - r - .002) - .0025, np.abs(h - .012) - .018)
        # The two points of the collar fold down over the front.
        flap = np.full(len(p), 1.0)
        for x in (1, -1):
            e = ellipsoid("@", base + [x * .03, -r - .004, -.012], (.026, .006, .024),
                          basis=frame([x * .5, 0, 1]))
            flap = np.minimum(flap, e.distance(p))
        G = smin(band, flap, .003)
        # Open at the throat.
        G = np.maximum(G, -(np.abs(p[:, 0]) - .006) * (p[:, 1] < base[1] - r * .5))
        return G

    lo, hi = base - .12, base + .12
    return solid(fit, lo, hi, .001, shape, None, budget, smooth=2)


def jacket_collar(fit, budget):
    b, j = fit.body, fit.j
    axis = unit(j["head"] - j["neck"])
    r = b.p["neck_radius"] + .033
    base = j["neck"] + [0, .0, -.03]

    def shape(p, B, lab):
        d = p - base
        h = d @ axis
        radial = np.linalg.norm(d - np.outer(h, axis), axis=1)
        band = np.maximum(np.abs(radial - r) - .004, np.abs(h - .008) - .022)
        band = np.maximum(band, -(np.abs(p[:, 0]) - .012) * (p[:, 1] < base[1] - r * .4))
        return band

    lo, hi = base - .14, base + .14
    return solid(fit, lo, hi, .0012, shape, None, budget, smooth=2)


def hood(fit, budget):
    b, j = fit.body, fit.j
    c = j["neck"] + [0, .07, -.03]

    def shape(p, B, lab):
        e = ellipsoid("@", c, (.13, .05, .07), basis=frame([0, .5, 1]))
        G = e.distance(p)
        G = smax(G, -(B - .03), .01)
        return G - .002 * np.sin(p[:, 0] * 80) ** 2

    return solid(fit, c - .2, c + .2, .0025, shape, None, budget, smooth=3)


def slip_dress(fit, budget):
    """A bias-cut slip: the skirt's fall below the hips, fitted above them,
    cut straight across the bust and held by two thin straps."""
    b, j = fit.body, fit.j
    bust_z = b.H * .74
    lower, lo1, hi1 = skirt_shape(fit, offset=.004, hem_drop=.1, waist=.0)
    t = b.torso_sections().copy()
    off = .0045
    t[:, 1:3] += off
    t[:, 5] += off
    top_cut = bust_z + .025
    straps = []
    for s, x in sides():
        front = np.array([x * .07, -b._front_depth(top_cut) - .004, top_cut])
        back = np.array([x * .075, np.interp(top_cut, t[:, 0], t[:, 5]) + .004 + t[0, 4], top_cut])
        over = j["neck"] + [x * .062, .008, -.04]
        straps += [cone("@", front, over, .0032, .0032, blend=.002),
                   cone("@", over, back, .0032, .0032, blend=.002)]
    upper = loft("@", t[(t[:, 0] > j["hips"][2] - .08)], blend=.03)
    bust = None
    if b.p["bust"] > 0:
        z = b.H * .72
        front = b._front_depth(z)
        bust = cone("@", [.078, -front + .005, z], [-.078, -front + .005, z],
                    b.p["bust"] * .7 + off, b.p["bust"] * .7 + off)

    def shape(p, B, lab):
        G = smin(B - off, upper.distance(p), .03)
        if bust is not None:
            G = smin(G, bust.distance(p), .05)
        G = smax(G, p[:, 2] - top_cut, .008)
        G = smax(G, j["hips"][2] - .01 - p[:, 2], .02)
        G = np.minimum(G, lower(p, B, lab))
        for s2 in straps:
            G = smin(G, s2.distance(p), .002)
        return G

    lo = np.minimum(lo1, bbox(fit, j["hips"][2] - .04, j["neck"][2] + .03)[0])
    hi = np.maximum(hi1, np.array([.45, .3, j["neck"][2] + .03]))
    return solid(fit, lo, hi, .0045, shape, ["torso", "leg_L", "leg_R"], budget, band=FLARED)
