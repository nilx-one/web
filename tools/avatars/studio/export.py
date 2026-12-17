# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""One glTF per person: one skeleton, one skin, a mesh node per region and
per wearable, so dressing is visibility on an already-loaded body."""
import hashlib
import json
from collections import defaultdict

import numpy as np

from anatomy import TOPOLOGY
from motion import CLIPS, Y_UP, clips
from glb import Glb

RIG_VERSION = "study-rig-2"


def linear(c):
    """glTF colour factors are linear; the palette is written in sRGB."""
    return round(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4, 5)


def export(groups, palette, body, out, model_id, version, wardrobe, extras=None):
    """`groups` is a list of (node, kind, semantic id, parts); a part is
    (name, vertices, normals, faces, material, joints, weights, colours)."""
    glb = Glb()
    glb.doc["asset"]["generator"] = "nilx-one avatar studio " + version
    skeleton = body.skeleton()
    positions = skeleton @ Y_UP.T
    nodes = []
    for i, (name, parent) in enumerate(TOPOLOGY):
        node = {"name": name,
                "translation": (positions[i] - (positions[parent] if parent >= 0 else 0)).tolist()}
        children = [k for k, (_, p) in enumerate(TOPOLOGY) if p == i]
        if children:
            node["children"] = children
        nodes.append(node)
    rest = np.array([n["translation"] for n in nodes])
    inverse = np.tile(np.eye(4), (len(nodes), 1, 1))
    inverse[:, :3, 3] = -positions
    ibm = glb.accessor(inverse.transpose(0, 2, 1).reshape(-1, 16).astype("<f4"), "MAT4")

    materials, material_index = [], {}

    def material_for(name):
        if name not in material_index:
            colour, roughness, metallic = palette[name][:3]
            materials.append({"name": name, "doubleSided": False, "pbrMetallicRoughness": {
                "baseColorFactor": [linear(int(colour[i:i + 2], 16) / 255) for i in (1, 3, 5)] + [1],
                "roughnessFactor": roughness, "metallicFactor": metallic}})
            material_index[name] = len(materials) - 1
        return material_index[name]

    meshes, node_records, records, every = [], [], [], []
    shared = {}

    def accessor(data, kind, component=5126, bounds=False):
        """The same bytes are written once: two items cut from one pattern
        in different cloth share their geometry."""
        key = (hashlib.sha256(np.ascontiguousarray(data).tobytes()).hexdigest(), kind, component)
        if key not in shared:
            shared[key] = glb.accessor(data, kind, component, bounds)
        return shared[key]
    for group, kind, semantic, parts in groups:
        if not parts:
            raise ValueError("empty avatar node: " + group)
        by_material = defaultdict(list)
        for part in parts:
            by_material[part[4]].append(part)
        primitives = []
        for material in sorted(by_material, key=lambda m: list(palette).index(m)):
            entries = by_material[material]
            vs, ns, fs, js, ws, cs = [], [], [], [], [], []
            offset = 0
            for name, v, n, f, _, jo, we, co in entries:
                vs.append(v @ Y_UP.T)
                ns.append(n @ Y_UP.T)
                fs.append(f + offset)
                js.append(jo)
                ws.append(we)
                cs.append(co)
                records.append({"name": name, "node": group, "material": material,
                                "primitive": len(primitives), "vertex_offset": offset,
                                "vertex_count": len(v), "triangles": len(f)})
                offset += len(v)
                every.append((len(v), len(f)))
            attributes = {
                "POSITION": accessor(np.vstack(vs).astype("<f4"), "VEC3", bounds=True),
                "NORMAL": accessor(np.vstack(ns).astype("<f4"), "VEC3"),
                "JOINTS_0": accessor(np.vstack(js).astype("<u2"), "VEC4", 5123),
                "WEIGHTS_0": accessor(np.vstack(ws).astype("<f4"), "VEC4")}
            if any(c is not None for c in cs):
                cs = [np.ones((len(v), 3)) if c is None else c
                      for c, (_, v, *_r) in zip(cs, entries)]
                rgb = np.vstack(cs)
                rgb = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
                attributes["COLOR_0"] = glb.accessor(rgb.astype("<f4"), "VEC3")
            primitives.append({"attributes": attributes,
                               "indices": accessor(np.vstack(fs).reshape(-1).astype("<u4"), "SCALAR", 5125),
                               "material": material_for(material)})
        meshes.append({"name": group, "primitives": primitives})
        node_records.append({"name": group, "kind": kind, "id": semantic,
                             "primitives": len(primitives),
                             "vertices": sum(len(p[1]) for p in parts),
                             "triangles": sum(len(p[3]) for p in parts)})
    for mesh in meshes:
        for primitive in mesh["primitives"]:
            for accessor in primitive["attributes"].values():
                glb.doc["bufferViews"][glb.doc["accessors"][accessor]["bufferView"]]["target"] = 34962
            glb.doc["bufferViews"][glb.doc["accessors"][primitive["indices"]]["bufferView"]]["target"] = 34963
    mesh_nodes = list(range(len(nodes), len(nodes) + len(meshes)))
    for index, mesh in enumerate(meshes):
        nodes.append({"name": mesh["name"], "mesh": index, "skin": 0})
    glb.doc.update(nodes=nodes,
                   skins=[{"name": RIG_VERSION, "joints": list(range(len(TOPOLOGY))),
                           "skeleton": 0, "inverseBindMatrices": ibm}],
                   meshes=meshes, materials=materials, animations=clips(glb, body, rest),
                   scenes=[{"nodes": [0] + mesh_nodes}], scene=0)
    path = out / (model_id + ".glb")
    glb.write(path)
    manifest = {"model_id": model_id, "version": version, "authoring_up": "Z", "export_up": "Y",
                "modular": True,
                "skeleton": {"bones": [b for b, _ in TOPOLOGY], "parents": [p for _, p in TOPOLOGY],
                             "rest_translations": rest.tolist()},
                "skin": {"influences_per_vertex": 4,
                         "primitive_count": sum(len(m["primitives"]) for m in meshes)},
                "nodes": node_records, "parts": records,
                "palette": {k: list(v[:3]) for k, v in palette.items()},
                "rig_version": RIG_VERSION,
                "slots": wardrobe["slots"], "body_regions": wardrobe["body_regions"],
                "always_visible": wardrobe["always_visible"],
                "default_outfit": wardrobe["default_outfit"], "wardrobe": wardrobe["items"],
                "mesh_count": len(every), "vertices": sum(v for v, _ in every),
                "triangles": sum(f for _, f in every),
                "size_bytes": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "clips": [name for name, _, _ in CLIPS],
                "design": "Artistic study built from one parametric construction; "
                          "not biometric or presence evidence. In-place animation; no IK."}
    if extras:
        manifest.update(extras)
    (out / (model_id + ".manifest.json")).write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({k: manifest[k] for k in ("model_id", "vertices", "triangles",
                                                 "size_bytes", "sha256")}))
    return manifest
