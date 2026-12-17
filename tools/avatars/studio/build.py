# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""Build one person: body, face, eyes, hair and the wardrobe made for them.

Run: python build.py PERSON --output DIRECTORY
Dependencies: numpy, scipy, trimesh, scikit-image, fast-simplification.
"""
import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import numpy as np
import trimesh

from anatomy import Body
from export import export
from figure import REGIONS, regions, skin
from figure import sculpt
from sdf import smooth_step
import wardrobe as wear


def palette_of(person):
    skin_tone = person["skin"]
    return {"skin": (skin_tone, .55, 0), "sclera": ("#eeeae4", .25, 0),
            "iris": (person["iris"], .3, 0), "pupil": ("#0c0f10", .15, 0),
            "brow": (person["hair_colour"], .8, 0)}


def eye(centre, radius, iris_angle=.48, pupil_angle=.2):
    """A forward-looking eyeball: sclera, an iris cap and a pupil cap."""
    ball = trimesh.creation.icosphere(subdivisions=3, radius=radius)
    caps = []
    for angle, lift, name in ((iris_angle, 1.004, "iris"), (pupil_angle, 1.007, "pupil")):
        sph = trimesh.creation.uv_sphere(radius=radius * lift, count=[48, 48])
        # uv_sphere's pole is +Z; the eye looks along -Y.
        sph.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
        d = sph.vertices / np.linalg.norm(sph.vertices, axis=1, keepdims=True)
        keep = np.all(d[sph.faces][:, :, 1] < -np.cos(angle), axis=1)
        cap = sph.submesh([np.nonzero(keep)[0]], append=True)
        caps.append((name, cap))
    out = [("sclera", ball)] + caps
    for _, m in out:
        m.vertices += centre
    return out


def part(name, mesh, material, joints, weights, colours=None, normals=None):
    return (name, np.asarray(mesh.vertices), np.asarray(mesh.vertex_normals if normals is None else normals),
            np.asarray(mesh.faces), material, joints, weights, colours)


def build(key, out, version):
    people = json.loads((HERE / "people.json").read_text())["people"]
    person = people[key]
    body = Body(person)
    import time
    t0 = time.time()
    pieces, prims = sculpt(body)
    print('sculpt %.1fs' % (time.time() - t0), flush=True)
    palette = palette_of(person)
    groups = {}

    # Bare body regions.
    whole = pieces["body"]
    js, ws = skin(whole, prims, body)
    region = regions(whole, js, ws, body)
    for r in REGIONS:
        mask = np.nonzero(region == r)[0]
        if not len(mask):
            raise ValueError("empty region " + r)
        used = np.unique(whole.faces[mask])
        remap = -np.ones(len(whole.vertices), int)
        remap[used] = np.arange(len(used))
        groups["body:" + r] = [("body_" + r, whole.vertices[used], whole.vertex_normals[used],
                                remap[whole.faces[mask]], "skin", js[used], ws[used], None)]

    # Head, with the lips and cheeks warmed by vertex colour.
    head = pieces["head"]
    hj, hw = skin(head, prims, body, sigma=.006)
    lips = [p for p in prims if p.bone in ("head", "jaw") and p.kind == "ellipsoid"
            and p.r[1] < .01 * body.p["head_height"] / .235 and p.r[0] > .015
            * body.p["head_height"] / .235 and not p.subtract]
    near = np.min([p.distance(head.vertices) for p in lips], axis=0)
    lip = 1 - smooth_step((near + .0006) / .0022)
    tone = np.array(person["lip_tint"])
    colours = np.ones((len(head.vertices), 3)) * (1 - lip[:, None]) + tone * lip[:, None]
    groups["body:head"] = [part("head", head, "skin", hj, hw, colours)]
    for s in ("L", "R"):
        c = body.j["eye_" + s]
        r = .0123 * body.S
        bone = body.skeleton()
        from anatomy import INDEX
        for name, m in eye(c, r):
            n = len(m.vertices)
            jo = np.zeros((n, 4), "<u2")
            jo[:, 0] = INDEX["eye_" + s]
            we = np.zeros((n, 4), "<f4")
            we[:, 0] = 1
            groups["body:head"].append(part("eye_%s_%s" % (name, s), m, name, jo, we))

    hands = pieces["hands"]
    aj, aw = skin(hands, prims, body, sigma=.004, diffuse=4)
    groups["body:hands"] = [part("hands", hands, "skin", aj, aw)]

    table, items, brows = wear.wardrobe(body, person, whole, js, ws, head, hj, hw, palette)
    groups["body:head"] += brows
    order = ["body:" + r for r in table["always_visible"] + table["body_regions"]]
    out_groups = [(g, "body-region", g.split(":", 1)[1], groups[g]) for g in order]
    for item_id, parts in items:
        out_groups.append(("wear:" + item_id, "wardrobe-item", item_id, parts))
    return export(out_groups, palette, body, out, person["model_id"], version, table)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("person")
    parser.add_argument("--output", required=True)
    parser.add_argument("--version", required=True)
    args = parser.parse_args()
    out = Path(args.output).resolve()
    out.mkdir(parents=True, exist_ok=True)
    build(args.person, out, args.version)
