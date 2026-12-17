# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""One parametric human, three people.

Every character is the same construction read with different proportions, so
detail, topology, rig and wardrobe fit are equal across them by construction
rather than by care. Proportions are artistic choices, not measurements of
anybody. Units are metres, Z up, facing -Y; +X is the character's own left.
"""
import numpy as np

from sdf import cone, ellipsoid, box, frame, rotation, unit, loft

FINGERS = ("thumb", "index", "middle", "ring", "pinky")

# Parent first. Names the runtime already relies on (hips, spine, chest, head,
# and the arm and leg chains) keep their meaning from the first study rig.
def topology():
    bones = [("root", None), ("hips", "root"), ("spine", "hips"), ("chest", "spine"),
             ("neck", "chest"), ("head", "neck"), ("jaw", "head"),
             ("eye_L", "head"), ("eye_R", "head")]
    for s in ("L", "R"):
        bones += [("shoulder_" + s, "chest"), ("upperarm_" + s, "shoulder_" + s),
                  ("forearm_" + s, "upperarm_" + s), ("hand_" + s, "forearm_" + s)]
        for f in FINGERS:
            parent = "hand_" + s
            for k in (1, 2, 3):
                name = "%s_%02d_%s" % (f, k, s)
                bones.append((name, parent))
                parent = name
    for s in ("L", "R"):
        bones += [("thigh_" + s, "hips"), ("shin_" + s, "thigh_" + s),
                  ("foot_" + s, "shin_" + s), ("toe_" + s, "foot_" + s)]
    names = [b for b, _ in bones]
    return [(b, -1 if p is None else names.index(p)) for b, p in bones]


TOPOLOGY = topology()
INDEX = {name: i for i, (name, _) in enumerate(TOPOLOGY)}


class Body:
    """Joint placement, tip points and every volume of one person at rest."""

    def __init__(self, p):
        self.p = p
        H = p["height"]
        self.H = H
        hh = p["head_height"]
        crown = H
        self.eye_z = crown - hh * .5
        j = {}
        j["root"] = np.zeros(3)
        j["hips"] = np.array([0, .004, .545 * H])
        j["spine"] = np.array([0, .016, .615 * H])
        j["chest"] = np.array([0, .018, .705 * H])
        j["neck"] = np.array([0, .028, crown - hh - p["neck_length"] * .85])
        j["head"] = np.array([0, .018, self.eye_z - hh * .2])
        j["jaw"] = np.array([0, -.002, self.eye_z - hh * .16])
        for s, x in (("L", 1), ("R", -1)):
            j["eye_" + s] = np.array([x * hh * .135, -hh * .29, self.eye_z])
        sh_z = j["neck"][2] - .02
        self.arm_dir = {}
        for s, x in (("L", 1), ("R", -1)):
            j["shoulder_" + s] = np.array([x * .022, .01, sh_z - .01])
            upper = np.array([x * p["shoulder"], .022, sh_z - .018])
            j["upperarm_" + s] = upper
            a = np.radians(p["arm_angle"])
            # Arms hang out and a little forward; elbows soft, palms in.
            d = unit([x * np.sin(a), -.06, -np.cos(a)])
            e = upper + d * p["upperarm"]
            d2 = unit(d + [0, -.07, 0])
            w = e + d2 * p["forearm"]
            j["forearm_" + s], j["hand_" + s] = e, w
            self.arm_dir[s] = d2
        for s, x in (("L", 1), ("R", -1)):
            hip = np.array([x * p["hip_joint"], .004, .505 * H])
            knee = np.array([x * p["hip_joint"] * .96, -.006, .285 * H])
            ankle = np.array([x * p["hip_joint"] * .93, .012, .046 * H])
            j["thigh_" + s], j["shin_" + s], j["foot_" + s] = hip, knee, ankle
            fl = p["foot_length"]
            j["toe_" + s] = np.array([ankle[0] * 1.06, ankle[1] - fl * .57, .018])
            self.foot_tip = fl
        self.j = j
        self._hands()

    # ── hands ────────────────────────────────────────────────────────────────
    def _hands(self):
        """Finger joints. The hand frame: u along the hand, n out of the
        palm (towards the thigh), w towards the thumb (forward)."""
        p, j = self.p, self.j
        L = p["hand"]
        self.hand_frame = {}
        for s, x in (("L", 1), ("R", -1)):
            u = self.arm_dir[s]
            n = unit(np.cross(u, [0, 1, 0]) * -x)          # palm faces the body
            w = unit(np.cross(n, u)) * (1 if x > 0 else -1)
            if w[1] > 0:
                w = -w
            self.hand_frame[s] = (u, n, w)
            wrist = j["hand_" + s]
            palm = L * .50
            # Knuckle line arcs: index and pinky sit a little short of middle.
            spec = {"index": (.34, .96, .40), "middle": (.12, 1.0, .44),
                    "ring": (-.11, .97, .42), "pinky": (-.33, .88, .34)}
            for f, (across, reach, length) in spec.items():
                base = wrist + u * palm * reach + w * across * p["palm_width"] * 1.0 \
                    - n * .004
                spread = across * .10
                d = unit(u + w * spread)
                seg = np.array([.46, .30, .24]) * L * length
                pt = base
                for k in (1, 2, 3):
                    j["%s_%02d_%s" % (f, k, s)] = pt.copy()
                    # Relaxed: every joint carries a little curl towards the palm.
                    d = unit(d + n * .16)
                    pt = pt + d * seg[k - 1]
                j["%s_tip_%s" % (f, s)] = pt
            # Thumb: from the base of the palm, forward and towards the palm.
            base = wrist + u * L * .10 + w * p["palm_width"] * .32 + n * .006
            d = unit(u * .55 + w * .62 + n * .30)
            seg = np.array([.24, .20, .17]) * L
            pt = base
            for k in (1, 2, 3):
                j["thumb_%02d_%s" % (k, s)] = pt.copy()
                d = unit(d + n * .14 + u * .10)
                pt = pt + d * seg[k - 1]
            j["thumb_tip_" + s] = pt

    def skeleton(self):
        return np.array([self.j[name] for name, _ in TOPOLOGY])

    # ── the body below the neck ──────────────────────────────────────────────
    def body_prims(self):
        p, j, H = self.p, self.j, self.H
        f = p["feminine"]          # 0 … 1, a soft continuum, never a switch
        m = p["muscle"]            # 0 … 1
        out = []
        hips, spine, chest, neck = j["hips"], j["spine"], j["chest"], j["neck"]
        torso = loft("@torso", self.torso_sections(), blend=.03)
        out.append(torso)
        depth = np.linspace(-.3, .05, 701)

        def surface(x, z):
            """The torso's own front at (x, z), found by a ray from the front:
            what lies on the chest sits on the chest that was sculpted."""
            ray = np.column_stack([np.full_like(depth, x), depth, np.full_like(depth, z)])
            inside = np.nonzero(torso.distance(ray) < 0)[0]
            return depth[inside[0]] if len(inside) else -self._front_depth(z)
        # Seat: the gluteal mass sits behind and a little below the hip joints.
        for x in (1, -1):
            out.append(ellipsoid("hips", hips + [x * .062, .062 + .01 * f, -.06],
                                 (.068 + .006 * f, .05 + .008 * f, .085), blend=.05))
        # Upper back and shoulder girdle.
        for s, x in (("L", 1), ("R", -1)):
            arm = j["upperarm_" + s]
            out.append(ellipsoid("chest", chest + [x * .065, .075, .07], (.065, .03, .09),
                                 blend=.04))                                     # scapula
            out.append(cone("shoulder_" + s, neck + [x * .025, .02, .0], arm + [-x * .025, .02, .025],
                            .036 + .014 * m, .028, blend=.035))               # trapezius
            out.append(cone("shoulder_" + s, neck + [x * .018, -.035, -.032], arm + [-x * .012, -.016, .012],
                            .011, .0125, blend=.02))                            # clavicle
        # Pectorals and breasts.
        lift = self.H * (.735 - .015 * f)
        for x in (1, -1):
            # A pectoral is a low plate on the rib cage: it stands 4-8 mm proud
            # of the torso, and its blend is tight enough that two meeting at
            # the sternum do not swell into a ridge.
            pec_y = surface(x * .07, lift + .02)
            out.append(ellipsoid("chest", np.array([x * .072, pec_y + .02 - .004 * m, lift + .02]),
                                 (.066, .022, .05), blend=.04))
            if p["bust"] > 0:
                b = p["bust"]
                c = np.array([x * .078, surface(x * .078, lift - .01) + b * .25, lift - .01])
                out.append(ellipsoid("chest", c, (b * .95, b * .8, b * .88),
                                     basis=frame([x * .3, -.25, 1]), blend=.04))
        # Neck: muscles run from behind the ear down to the clavicle notch.
        nb = neck + [0, .004, -.02]
        nt = j["head"] + [0, .004, .0]
        out.append(cone("neck", nb, nt, p["neck_radius"] * 1.08, p["neck_radius"], blend=.03))
        for x in (1, -1):
            out.append(cone("neck", j["head"] + [x * .042, .012, .0],
                            neck + [x * .02, -.035, -.04], .014, .012, blend=.03))
        if f < .5:
            out.append(ellipsoid("neck", neck + [0, -.034, .045], (.009, .008, .011),
                                 blend=.012))  # thyroid cartilage
        # Arms.
        for s, x in (("L", 1), ("R", -1)):
            sh, el, wr = j["upperarm_" + s], j["forearm_" + s], j["hand_" + s]
            ua, fa = unit(el - sh), unit(wr - el)
            r = p["arm_radius"]
            # Deltoid caps the shoulder.
            out.append(ellipsoid("upperarm_" + s, sh + ua * .03 + [x * .012, 0, .0],
                                 (.052 + .014 * m, .056 + .01 * m, .065),
                                 basis=frame(ua), blend=.035))
            out.append(cone("upperarm_" + s, sh + ua * .02, el, r * 1.05, r * .78, blend=.03))
            out.append(ellipsoid("upperarm_" + s, sh + ua * p["upperarm"] * .5 + [0, -.012, 0],
                                 (r * .82, r * (.88 + .25 * m), p["upperarm"] * .34),
                                 basis=frame(ua), blend=.03))   # biceps
            out.append(ellipsoid("upperarm_" + s, sh + ua * p["upperarm"] * .45 + [0, .014, 0],
                                 (r * .85, r * (.82 + .2 * m), p["upperarm"] * .36),
                                 basis=frame(ua), blend=.03))   # triceps
            out.append(cone("forearm_" + s, el, wr, r * .80, r * .52, blend=.03))
            out.append(ellipsoid("forearm_" + s, el + fa * p["forearm"] * .28,
                                 (r * .88, r * (.75 + .15 * m), p["forearm"] * .32),
                                 basis=frame(fa), blend=.035))
            # Armpit: a soft web so the arm leaves the chest, not the void.
            out.append(cone("chest", np.array([x * self._half_width(chest[2] + .07) * .72, .015, chest[2] + .07]),
                            sh + ua * .06 + [-x * .01, .004, -.02], .05, .035, blend=.04))
        # Legs.
        for s, x in (("L", 1), ("R", -1)):
            hip, knee, ankle = j["thigh_" + s], j["shin_" + s], j["foot_" + s]
            th, sh_ = unit(knee - hip), unit(ankle - knee)
            r = p["thigh_radius"]
            out.append(cone("thigh_" + s, hip + th * .06 + [x * .004, .006, 0], knee, r * .92, r * .55, blend=.05))
            out.append(ellipsoid("thigh_" + s, hip + th * .2 + [x * .008, -.016, 0],
                                 (r * .82, r * (.8 + .15 * m), .16), basis=frame(th),
                                 blend=.05))    # quadriceps
            out.append(ellipsoid("thigh_" + s, hip + th * .13 + [-x * .028, .006, 0],
                                 (r * .62, r * .7, .12), basis=frame(th), blend=.05))  # adductors
            out.append(ellipsoid("shin_" + s, knee + [0, -.012, .0], (.045, .042, .05),
                                 blend=.035))   # knee
            out.append(cone("shin_" + s, knee, ankle, r * .52, r * .3, blend=.035))
            out.append(ellipsoid("shin_" + s, knee + sh_ * .12 + [0, .03, 0],
                                 (r * .58, r * (.55 + .12 * m), .12), basis=frame(sh_),
                                 blend=.04))   # calf
            out += self.foot_prims(s)
        return out

    MASC = [(.845, .135, .075, .010, .085), (.90, .168, .085, .010, .105),
            (.96, .170, .090, .010, .100), (1.03, .152, .100, .000, .085),
            (1.10, .145, .100, .000, .085), (1.18, .152, .105, .005, .090),
            (1.26, .163, .115, .010, .100), (1.33, .170, .120, .012, .105),
            (1.40, .170, .110, .015, .110), (1.45, .160, .085, .020, .100),
            (1.49, .120, .055, .025, .070), (1.52, .065, .050, .030, .055)]
    FEM = [(.80, .128, .070, .010, .085), (.86, .160, .082, .010, .108),
           (.92, .156, .082, .010, .098), (.98, .140, .085, .000, .080),
           (1.04, .118, .080, .000, .075), (1.11, .125, .085, .005, .080),
           (1.18, .135, .090, .010, .090), (1.25, .140, .095, .012, .095),
           (1.31, .140, .090, .015, .095), (1.36, .132, .072, .018, .088),
           (1.395, .100, .050, .022, .062), (1.425, .055, .045, .028, .050)]

    def torso_sections(self):
        """The trunk from crotch to neck base, read from two reference
        profiles and blended by the person's own continuum."""
        p, H, f = self.p, self.H, self.p["feminine"]
        m = np.array(self.MASC)
        w = np.array(self.FEM)
        z = (m[:, 0] / 1.80 * (1 - f) + w[:, 0] / 1.70 * f) * H
        k = H / (1.80 * (1 - f) + 1.70 * f)
        v = (m[:, 1:] * (1 - f) + w[:, 1:] * f) * k
        hw = v[:, 0] * np.interp(np.arange(len(z)), [0, 3, 6, 11],
                                 [p["hip_breadth"], p["hip_breadth"], p["torso_breadth"], p["torso_breadth"]])
        rows = np.column_stack([z, hw, v[:, 1], np.zeros(len(z)), v[:, 2], v[:, 3]])
        return rows

    def _half_width(self, z):
        t = self.torso_sections()
        return np.interp(z, t[:, 0], t[:, 1])

    def _front_depth(self, z):
        t = self.torso_sections()
        return np.interp(z, t[:, 0], t[:, 2]) - np.interp(z, t[:, 0], t[:, 4])

    def foot_prims(self, s):
        j, p = self.j, self.p
        ankle, toe = j["foot_" + s], j["toe_" + s]
        x = 1 if s == "L" else -1
        fl = p["foot_length"]
        heel = ankle + [0, fl * .16, -ankle[2] + .032]
        out = [ellipsoid("foot_" + s, ankle + [0, .0, -.004], (.032, .034, .036), blend=.03),
               ellipsoid("foot_" + s, heel, (.03, .034, .032), blend=.03),
               cone("foot_" + s, heel + [0, -.02, .006], toe + [0, .02, .006], .031, .034, blend=.03),
               cone("foot_" + s, ankle + [0, -.01, -.01], toe + [0, .03, .0], .03, .022, blend=.03),
               ellipsoid("toe_" + s, toe + [-x * .002, -.012, -.004], (.043, .03, .018),
                         basis=frame([0, -1, 0]), blend=.02)]
        for k, dx in enumerate((.026, .010, -.004, -.016, -.026)):
            r = .0115 if k == 0 else .0088 - k * .0005
            reach = (.040, .036, .032, .028, .023)[k]
            out.append(cone("toe_" + s, toe + [x * dx, -.012, -.002],
                            toe + [x * dx * 1.04, -reach - .012, -.007], r, r * .92, blend=.008))
        return out

    # ── hands ────────────────────────────────────────────────────────────────
    def hand_prims(self, s):
        p, j = self.p, self.j
        u, n, w = self.hand_frame[s]
        wr = j["hand_" + s]
        L = p["hand"]
        basis = np.array([w, n, u])
        out = [box("hand_" + s, wr + u * L * .25 - n * .002, (p["palm_width"] * .5, .013, L * .23),
                   .011, basis=basis, blend=.012),
               ellipsoid("hand_" + s, wr + u * L * .16 + w * p["palm_width"] * .22 + n * .009,
                         (.016, .012, .03), basis=basis, blend=.012),           # thenar
               ellipsoid("hand_" + s, wr + u * L * .22 - w * p["palm_width"] * .3 + n * .006,
                         (.012, .01, .034), basis=basis, blend=.012),           # hypothenar
               cone("forearm_" + s, wr - u * .045, wr + u * .012, p["arm_radius"] * .54,
                    .024, blend=.02)]
        for f in FINGERS:
            pts = [j["%s_%02d_%s" % (f, k, s)] for k in (1, 2, 3)] + [j["%s_tip_%s" % (f, s)]]
            r0 = p["finger"] * (1.25 if f == "thumb" else 1.0 if f != "pinky" else .85)
            for k in range(3):
                bone = "%s_%02d_%s" % (f, k + 1, s)
                out.append(cone(bone, pts[k], pts[k + 1], r0 * (1 - .09 * k),
                                r0 * (1 - .09 * (k + 1)), blend=.004))
            # A flattened pad keeps the tip from reading as a sausage.
            out.append(ellipsoid("%s_03_%s" % (f, s), pts[3] - unit(pts[3] - pts[2]) * r0 * .9 + n * r0 * .15,
                                 (r0 * .78, r0 * .7, r0 * 1.1), basis=frame(pts[3] - pts[2]),
                                 blend=.003))
        return out

    # ── the head ─────────────────────────────────────────────────────────────
    def head_prims(self):
        """Built in head units: hh is crown to chin; the origin sits between
        the ears at eye height, then everything is placed on the body."""
        p = self.p
        hh = p["head_height"]
        f, jaw_w, brow = p["feminine"], p["jaw"], p["brow"]
        o = np.array([0, 0, self.eye_z])
        S = hh / .235

        def P(x, y, z):
            return o + np.array([x, y, z]) * S

        def R(*r):
            return tuple(np.array(r) * S)

        out = [
            # Cranium.
            ellipsoid("head", P(0, .016, .026), R(.071 - .002 * f, .096, .087), blend=.03),
            ellipsoid("head", P(0, .03, .0), R(.07, .08, .07), blend=.03),
            # Forehead.
            ellipsoid("head", P(0, -.055, .04), R(.06, .035, .05), blend=.03),
            # Midface and jaw mass.
            ellipsoid("head", P(0, -.025, -.03), R(.056 - .004 * f, .07, .068), blend=.03),
            ellipsoid("jaw", P(0, -.06, -.098), R(.024 + .006 * jaw_w, .022, .02 + .003 * jaw_w),
                      blend=.025),                                       # chin
            ellipsoid("jaw", P(0, -.045, -.085), R(.04, .035, .028), blend=.03),
        ]
        for x in (1, -1):
            out += [
                cone("jaw", P(x * .052, .022, -.04), P(x * (.026 + .008 * jaw_w), -.055, -.094),
                     (.013 + .005 * jaw_w) * S, .013 * S, blend=.025 * S),     # mandible
                ellipsoid("head", P(x * .048, -.058, -.015), R(.02, .018, .015 - .002 * f),
                          blend=.02 * S),                                         # cheekbone
                ellipsoid("head", P(x * .03, -.078, .018), R(.024, .012, .006 + .004 * brow),
                          blend=.014 * S),                                        # brow ridge
                ellipsoid("head", P(x * .04, -.055, -.05), R(.019, .018, .023), blend=.025 * S),
                # Socket, lids and the opening between them. The lids are a
                # shell 0.8 mm proud of the eyeball; the opening is a shallow
                # almond cut through that shell only, so the eye fills it.
                ellipsoid("head", P(x * .032, -.083, .004), R(.017, .012, .011),
                          blend=.007 * S, subtract=True, skin=False),
                ellipsoid("head", P(x * .032, -.0676, .0005), R(.0135, .0135, .0135), blend=.005 * S,
                          skin=False),
                # The upper lid rests over the top of the iris, as an eye at
                # rest does; an opening the iris fits inside reads as a stare.
                ellipsoid("head", P(x * .0322, -.0818, -.0014), R(.0122, .0062, .0041 + .0006 * f),
                          basis=rotation([0, 1, 0], x * .1),
                          blend=.0012 * S, subtract=True, skin=False),
                ellipsoid("head", P(x * .032, -.0768, .0112), R(.012, .004, .0012),
                          blend=.004 * S, subtract=True, skin=False),        # lid crease
                # Ear: a rim, a lobe, the bowl taken out.
                ellipsoid("head", P(x * .074, .016, -.01), R(.009, .019, .03), blend=.004 * S),
                ellipsoid("head", P(x * .078, .018, -.033), R(.006, .010, .009), blend=.004 * S),
                ellipsoid("head", P(x * .083, .014, -.006), R(.004, .012, .018), blend=.003 * S,
                          subtract=True, skin=False),
            ]
        # Nose.
        nl = p["nose"]
        out += [cone("head", P(0, -.084, .012), P(0, -.104 - .006 * nl, -.027), .0068 * S, .0088 * S,
                     blend=.01 * S),
                ellipsoid("head", P(0, -.103 - .006 * nl, -.031), R(.0105, .0105, .0105), blend=.007 * S),
                ellipsoid("head", P(0, -.095, -.041), R(.005, .008, .004), blend=.006 * S)]
        for x in (1, -1):
            out += [ellipsoid("head", P(x * .0115, -.09, -.036), R(.0085, .0075, .0075),
                              blend=.007 * S),
                    ellipsoid("head", P(x * .0072, -.097, -.0448), R(.0026, .0035, .0016),
                              blend=.003 * S, subtract=True, skin=False)]
        # Mouth.
        lip = p["lips"]
        out += [ellipsoid("head", P(0, -.068, -.062), R(.031, .026, .028), blend=.02 * S),
                ellipsoid("head", P(.0065, -.0918, -.0574), R(.0155, .0075, .0048 + .0012 * lip),
                          blend=.005 * S),
                ellipsoid("head", P(-.0065, -.0918, -.0574), R(.0155, .0075, .0048 + .0012 * lip),
                          blend=.005 * S),
                ellipsoid("jaw", P(0, -.0892, -.0688), R(.0185, .0086, .0062 + .0016 * lip),
                          blend=.006 * S),
                box("jaw", P(0, -.097, -.0628), R(.018, .005, .0007), .0006 * S,
                    blend=.0026 * S, subtract=True, skin=False),
                ellipsoid("jaw", P(0, -.083, -.08), R(.016, .006, .005), blend=.008 * S,
                          subtract=True, skin=False)]  # mentolabial sulcus
        for x in (1, -1):
            out.append(ellipsoid("head", P(x * .0215, -.086, -.0625), R(.0038, .005, .0034),
                                 blend=.004 * S, subtract=True, skin=False))  # mouth corners
        return out

    @property
    def S(self):
        return self.p["head_height"] / .235

    def hp(self, x, y, z):
        """A point in head units: origin between the ears at eye height."""
        return np.array([0, 0, self.eye_z]) + np.array([x, y, z]) * self.S

    def eye_centres(self):
        return {s: self.j["eye_" + s] for s in ("L", "R")}
