# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""From volumes to a skinned, region-cut body.

The head and hands are meshed on finer lattices than the body, because a lip
or a knuckle needs millimetres and a thigh does not. Pieces meet inside a
neckline and a cuff and overlap by a centimetre or more; each piece sinks
under the other toward its own cut edge, so what shows is one surface passing
under another, and no seam can open when the joints bend.
"""
import numpy as np
import trimesh
from scipy.sparse import coo_matrix, diags

from anatomy import INDEX, TOPOLOGY
from sdf import Grid, finish, smooth_step, unit

REGIONS = ("torso", "upper_arms", "lower_arms", "hips", "upper_legs", "lower_legs", "feet")


def _grid(prims, lo, hi, step):
    g = Grid(lo, hi, step)
    for p in prims:
        lo_p, hi_p = p.bounds()
        if np.all(hi_p > lo) and np.all(lo_p < hi):
            g.add(p)
    return g


def _sink(mesh, amount):
    """Pull each vertex `amount` inward along the closed surface's normals.
    Done before a cut: an open edge's normals lean, and folding along them
    flips the faces it was meant to hide."""
    mesh.vertices = mesh.vertices - mesh.vertex_normals * np.asarray(amount)[:, None]


def _keep(mesh, origin, normal, tuck=0.0, depth=0.0, within=None):
    """The part of `mesh` on the side `normal` points to. A tuck pulls the
    last `depth` metres inward so an overlapping edge hides under its
    neighbour instead of fighting it."""
    if tuck:
        s = (mesh.vertices - origin) @ normal
        _sink(mesh, tuck * np.clip(1 - s / depth, 0, 1))
    centre = mesh.triangles_center
    keep = (centre - origin) @ normal > 0
    if within is not None:
        keep |= ~within(centre)
    return mesh.submesh([np.nonzero(keep)[0]], append=True)


def _largest(mesh):
    parts = mesh.split(only_watertight=False)
    return max(parts, key=lambda m: len(m.faces)) if len(parts) > 1 else mesh


def sculpt(body, step=.0035, head_step=.0011, hand_step=.0009, budget=None):
    """Every piece is reduced while still closed and cut afterwards, so a
    decimator never gets to shrink an open edge away from its neighbour."""
    budget = budget or {"body": 56000, "head": 40000, "hand": 8000}
    every = body.body_prims() + body.head_prims() + body.hand_prims("L") + body.hand_prims("R")
    lo = np.min([p.bounds()[0] for p in every], axis=0) - .01
    hi = np.max([p.bounds()[1] for p in every], axis=0) + .01
    whole = finish(_grid(every, lo, hi, step).mesh(), int(budget["body"] * 1.12), smooth=14)

    j = body.j
    # Neckline cut: low in front, higher behind, under every collar made.
    neck_o = j["neck"] + [0, .0, -.004]
    neck_n = unit([0, -.36, 1])
    axis = unit(j["head"] - j["neck"])
    reach = body.p["neck_radius"] + .035

    lap, tuck = .016, .0016

    def beyond(c, margin=0.0):
        """How far a point lies past the neck's reach toward the shoulders:
        the head piece's side margin. Above the jaw nothing is beyond."""
        d = c - j["neck"]
        radial = np.linalg.norm(d - np.outer(d @ axis, axis), axis=1)
        return np.where(c[:, 2] < neck_o[2] + .05, radial - reach - margin, -np.inf)

    def shoulders(c):
        return beyond(c) > 0

    pieces = {}
    head_lo = np.array([-.14, -.17, neck_o[2] - .1])
    head_hi = np.array([.14, .17, body.H + .01])
    head_prims = [p for p in every if p.bounds()[1][2] > head_lo[2]]
    head = finish(_grid(head_prims, head_lo, head_hi, head_step).mesh(),
                  int(budget["head"] * 1.25), smooth=12, agg=2)
    # The head overlaps the body by `lap` past both of its edges, the
    # neckline below and the shoulders aside, and that margin is pulled in
    # under the coarser body so neither edge can show a slit between them.
    origin = neck_o - neck_n * lap
    v = head.vertices
    inside = np.minimum((v - origin) @ neck_n, lap - beyond(v))
    _sink(head, tuck * np.clip(1 - inside / lap, 0, 1))
    centre = head.triangles_center
    keep = ((centre - origin) @ neck_n > 0) & (beyond(centre, lap) < 0)
    pieces["head"] = head.submesh([np.nonzero(keep)[0]], append=True)

    # The body's own cut edges sink a little too: where the pieces overlap,
    # each ragged edge then lies under the other's surface, and what shows is
    # one smooth surface crossing another instead of two edges fighting.
    wrists = []
    for s in ("L", "R"):
        u = body.hand_frame[s][0]
        wrists.append((s, j["hand_" + s] - u * .025, u))
    v = whole.vertices
    edge = np.maximum((neck_o - v) @ neck_n, beyond(v))
    for _, o, u in wrists:
        edge = np.minimum(edge, np.where(np.linalg.norm(v - o, axis=1) < .16, (o - v) @ u, np.inf))
    # Deep enough that a coarse chord across the hollow where neck meets
    # chest stays under the head's fine surface.
    _sink(whole, .003 * np.clip(1 - edge / .012, 0, 1))
    body_mesh = _keep(whole, neck_o, -neck_n, within=lambda c: ~shoulders(c))

    hands = []
    for s, o, u in wrists:
        prims = body.hand_prims(s)
        lo_h = np.min([p.bounds()[0] for p in prims], axis=0) - .004
        hi_h = np.max([p.bounds()[1] for p in prims], axis=0) + .004
        near = [p for p in every if np.all(p.bounds()[1] > lo_h) and np.all(p.bounds()[0] < hi_h)]
        h = finish(_grid(near, lo_h, hi_h, hand_step).mesh(), int(budget["hand"] * 1.3), smooth=8, agg=2)
        hands.append(_keep(h, o - u * .014, u, tuck=.0012, depth=.014))
        body_mesh = _keep(body_mesh, o, -u,
                          within=lambda c, o=o: np.linalg.norm(c - o, axis=1) < .16)
    pieces["hands"] = trimesh.util.concatenate(hands)
    pieces["body"] = body_mesh
    return pieces, every


# ── skinning ────────────────────────────────────────────────────────────────
def _virtual(name, points, body):
    """Bones a single volume spans: the trunk from pelvis to chest."""
    j = body.j
    z = points[:, 2]
    w = np.zeros((len(points), len(TOPOLOGY)))
    a = smooth_step((z - (j["spine"][2] - .05)) / .1)
    b = smooth_step((z - (j["chest"][2] - .05)) / .1)
    w[:, INDEX["hips"]] = 1 - a
    w[:, INDEX["spine"]] = a - b
    w[:, INDEX["chest"]] = b
    return w


def skin(mesh, prims, body, sigma=.012, diffuse=8):
    """Weights from the same volumes that made the surface: whatever shaped a
    point most moves it most. A few rounds of surface diffusion then soften
    every joint into a bend instead of a hinge."""
    v = mesh.vertices
    n = len(v)
    acc = np.zeros((n, len(TOPOLOGY)))
    dist = []
    usable = [p for p in prims if p.skin and not p.subtract]
    for p in usable:
        dist.append(p.distance(v))
    dist = np.array(dist)
    dmin = dist.min(axis=0)
    for p, d in zip(usable, dist):
        s = np.clip(p.blend * .6, .003, sigma)
        infl = np.exp(-np.maximum(d - dmin, 0) / s)
        if p.bone.startswith("@"):
            acc += infl[:, None] * _virtual(p.bone, v, body)
        else:
            acc[:, INDEX[p.bone]] += infl
    acc /= acc.sum(axis=1, keepdims=True)
    if diffuse:
        e = mesh.edges_unique
        a = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])),
                       shape=(n, n)).tocsr()
        deg = np.asarray(a.sum(axis=1)).ravel()
        m = diags(1 / np.maximum(deg, 1)) @ a
        for _ in range(diffuse):
            acc = .5 * acc + .5 * (m @ acc)
    return top4(acc)


def top4(acc):
    joints = np.argsort(-acc, axis=1, kind="stable")[:, :4]
    values = np.take_along_axis(acc, joints, axis=1)
    values[values < .01] = 0
    joints[values == 0] = 0
    values /= values.sum(axis=1, keepdims=True)
    return joints.astype("<u2"), values.astype("<f4")


def transfer(points, source, joints, weights, k=6, falloff=None):
    """Weights for cloth or hair from the skin beneath it."""
    from scipy.spatial import cKDTree
    d, idx = cKDTree(source).query(points, k=k)
    inv = 1 / np.maximum(d, 1e-5) ** 2
    acc = np.zeros((len(points), len(TOPOLOGY)))
    for c in range(k):
        for q in range(4):
            np.add.at(acc, (np.arange(len(points)), joints[idx[:, c], q]),
                      inv[:, c] * weights[idx[:, c], q])
    if falloff is not None:
        acc = falloff(points, acc)
    acc /= acc.sum(axis=1, keepdims=True)
    return top4(acc)


def dense(joints, weights):
    acc = np.zeros((len(joints), len(TOPOLOGY)))
    for q in range(4):
        np.add.at(acc, (np.arange(len(joints)), joints[:, q]), weights[:, q])
    return acc


# ── regions ─────────────────────────────────────────────────────────────────
ARM = {"upperarm", "forearm", "shoulder"}
LEG = {"thigh", "shin", "foot", "toe"}


def regions(mesh, joints, weights, body):
    """Which wardrobe region each face of the bare body belongs to."""
    j = body.j
    v = mesh.vertices
    acc = dense(joints, weights)
    names = [b for b, _ in TOPOLOGY]
    arm_w = acc[:, [i for i, b in enumerate(names) if b.split("_")[0] in ("upperarm", "forearm")]].sum(1)
    leg_w = acc[:, [i for i, b in enumerate(names) if b.split("_")[0] in LEG]].sum(1)
    out = np.empty(len(v), dtype=object)
    out[:] = "torso"
    hip_top = j["hips"][2] + .045
    out[v[:, 2] < hip_top] = "hips"
    for s in ("L", "R"):
        side = np.sign(v[:, 0]) == (1 if s == "L" else -1)
        sh, el = j["upperarm_" + s], j["forearm_" + s]
        ua = unit(el - sh)
        t = (v - sh) @ ua
        arm = side & (arm_w > .5)
        out[arm & (t > .05)] = "upper_arms"
        out[arm & (t > np.linalg.norm(el - sh) + .01)] = "lower_arms"
        hip, knee, ankle = j["thigh_" + s], j["shin_" + s], j["foot_" + s]
        th = unit(knee - hip)
        leg = side & (leg_w > .5)
        tl = (v - hip) @ th
        out[leg & (tl > .085)] = "upper_legs"
        out[leg & (v[:, 2] < knee[2] - .02)] = "lower_legs"
        out[leg & (v[:, 2] < ankle[2] + .045)] = "feet"
    face_region = out[mesh.faces]
    pick = np.empty(len(mesh.faces), dtype=object)
    for i, r in enumerate(face_region):
        vals, counts = np.unique(r, return_counts=True)
        pick[i] = vals[np.argmax(counts)]
    return pick


def split(mesh, mask):
    """A face subset of a mesh, keeping the parent's vertex normals."""
    faces = mesh.faces[mask]
    used, inverse = np.unique(faces, return_inverse=True)
    return used, inverse.reshape(-1, 3)
