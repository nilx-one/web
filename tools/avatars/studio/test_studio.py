# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""Independent checks of the published studies, read back from the GLBs.

Run: python tools/avatars/studio/test_studio.py [--assets DIRECTORY]
Nothing here imports the build: the assets are read as a client reads them,
so a check passes because the bytes are right, not because the code agrees
with itself.
"""
import hashlib
import json
import struct
import sys
import unittest
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
VERSION = "0.7.0"
ASSETS = ROOT / "deploy/web/avatars" / VERSION
if "--assets" in sys.argv:
    _at = sys.argv.index("--assets")
    ASSETS = Path(sys.argv[_at + 1]).resolve()
    del sys.argv[_at:_at + 2]
GAIT = ROOT / "packages/product-app/src/features/map/avatar-gait.json"
PEOPLE = json.loads((HERE / "people.json").read_text())["people"]
WARDROBE = json.loads((HERE / "wardrobe.json").read_text())
STUDIES = [person + "-study" for person in PEOPLE]
CLIPS = {"idle", "walk", "turn_in_place", "wake", "quiesce"}
LOOPS = {"idle", "walk"}
FINGERS = ("thumb", "index", "middle", "ring", "pinky")


def read_glb(path):
    raw = path.read_bytes()
    magic, version, length, json_length, kind = struct.unpack_from("<5I", raw)
    assert (magic, version, length, kind) == (0x46546C67, 2, len(raw), 0x4E4F534A)
    doc = json.loads(raw[20:20 + json_length])
    binary = raw[28 + json_length:]

    def accessor(index):
        a = doc["accessors"][index]
        view = doc["bufferViews"][a["bufferView"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        dtype = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[a["componentType"]]
        return np.frombuffer(binary, dtype=dtype, count=a["count"] * width,
                             offset=view.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, width)
    return doc, accessor


def rotation(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def skeleton(doc):
    """Bone count, parents and rest offsets, read from the skin's joints."""
    joints = doc["skins"][0]["joints"]
    parents = [-1] * len(joints)
    for i in joints:
        for child in doc["nodes"][i].get("children", []):
            parents[child] = i
    offsets = np.array([doc["nodes"][i]["translation"] for i in joints])
    return joints, parents, offsets


def pose(doc, parents, offsets, rotations, translations):
    """Where every joint stands under the given local rotations and offsets."""
    position, orientation = [], []
    for i, parent in enumerate(parents):
        local = rotations.get(i, np.eye(3))
        offset = translations.get(i, offsets[i])
        if parent < 0:
            position.append(offset)
            orientation.append(local)
        else:
            position.append(position[parent] + orientation[parent] @ offset)
            orientation.append(orientation[parent] @ local)
    return np.array(position)


def tracks(doc, read, clip):
    animation = next(a for a in doc["animations"] if a["name"] == clip)
    times = read(animation["samplers"][0]["input"]).reshape(-1)
    rotations, translations = {}, {}
    for channel in animation["channels"]:
        values = read(animation["samplers"][channel["sampler"]]["output"])
        target = channel["target"]
        (rotations if target["path"] == "rotation" else translations)[target["node"]] = values
    return times, rotations, translations


def measure_gait(doc, read):
    """A study's legs as its walk clip moves them: leg, step, and footfalls.

    The step is how far one foot sweeps fore and aft under the hips over a
    cycle. A foot lands where it reaches furthest forward; studies face +Z.
    """
    names = [node["name"] for node in doc["nodes"]]
    _, parents, offsets = skeleton(doc)
    ground = min(read(p["attributes"]["POSITION"])[:, 1].min()
                 for mesh in doc["meshes"] if mesh["name"].startswith("body:")
                 for p in mesh["primitives"])
    rest = pose(doc, parents, offsets, {}, {})
    times, rotations, translations = tracks(doc, read, "walk")
    hips, reach = names.index("hips"), {"L": [], "R": []}
    for k in range(len(times)):
        joints = pose(doc, parents, offsets,
                      {n: rotation(q[k]) for n, q in rotations.items()},
                      {n: t[k] for n, t in translations.items()})
        for side in reach:
            reach[side].append(joints[names.index("foot_" + side)][2] - joints[hips][2])
    phases = sorted(float(times[int(np.argmax(reach[side]))] / times[-1]) for side in reach)
    step = max(np.ptp(reach[side]) for side in reach)
    return {"legMeters": float(rest[names.index("thigh_L")][1] - ground),
            "stepMeters": float(step)}, phases


def available():
    return all((ASSETS / (study + ".glb")).exists() for study in STUDIES)


@unittest.skipUnless(available(), "studies are not built: run tools/avatars/build.sh")
class StudyAssetTests(unittest.TestCase):
    def load(self, study):
        path = ASSETS / (study + ".glb")
        manifest = json.loads(path.with_suffix(".manifest.json").read_text())
        return path, manifest, *read_glb(path)

    def test_every_study_shares_one_full_skeleton(self):
        reference = None
        for study in STUDIES:
            with self.subTest(study=study):
                _, manifest, doc, _ = self.load(study)
                joints, parents, _ = skeleton(doc)
                names = [doc["nodes"][i]["name"] for i in joints]
                self.assertEqual(names, manifest["skeleton"]["bones"])
                self.assertEqual(parents, manifest["skeleton"]["parents"])
                self.assertEqual(joints, list(range(len(joints))))
                # Hands with every finger, a jaw and eyes: a body that can be
                # seen up close in motion, not a mannequin with mittens.
                for side in "LR":
                    for finger in FINGERS:
                        for k in (1, 2, 3):
                            self.assertIn(f"{finger}_0{k}_{side}", names)
                    self.assertIn("eye_" + side, names)
                self.assertIn("jaw", names)
                if reference is None:
                    reference = (names, parents)
                self.assertEqual((names, parents), reference)

    def test_bind_pose_cancels_and_every_vertex_is_skinned(self):
        for study in STUDIES:
            with self.subTest(study=study):
                path, manifest, doc, read = self.load(study)
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), manifest["sha256"])
                joints, parents, offsets = skeleton(doc)
                world = []
                for i, parent in enumerate(parents):
                    m = np.eye(4)
                    m[:3, 3] = offsets[i]
                    world.append(world[parent] @ m if parent >= 0 else m)
                inverse = read(doc["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
                skin = np.array(world) @ inverse
                np.testing.assert_allclose(skin, np.tile(np.eye(4), (len(joints), 1, 1)), atol=2e-6)
                vertices = triangles = 0
                for node in doc["nodes"][len(joints):]:
                    self.assertEqual(node["skin"], 0, node["name"])
                for mesh in doc["meshes"]:
                    for p in mesh["primitives"]:
                        attrs = p["attributes"]
                        pos, weights, bones = (read(attrs[k]) for k in ("POSITION", "WEIGHTS_0", "JOINTS_0"))
                        self.assertTrue(np.isfinite(pos).all() and np.isfinite(weights).all())
                        self.assertTrue((weights >= 0).all() and (bones < len(joints)).all())
                        np.testing.assert_allclose(weights.sum(axis=1), 1, atol=1e-5)
                        indices = read(p["indices"])
                        self.assertLess(int(indices.max()), len(pos))
                        vertices += len(pos)
                        triangles += len(indices) // 3
                self.assertEqual(vertices, manifest["vertices"])
                self.assertEqual(triangles, manifest["triangles"])

    def test_studies_are_drawn_at_one_level_of_detail(self):
        # Three people at one level of detail: none of them is the sketch.
        counts = {}
        for study in STUDIES:
            _, manifest, _, _ = self.load(study)
            counts[study] = manifest["triangles"]
            self.assertLess(manifest["size_bytes"], 16 * 2 ** 20, study)
        self.assertLess(max(counts.values()) / min(counts.values()), 1.35, counts)

    def test_clips_are_complete_well_formed_and_loop_where_they_loop(self):
        for study in STUDIES:
            with self.subTest(study=study):
                _, _, doc, read = self.load(study)
                self.assertEqual({a["name"] for a in doc["animations"]}, CLIPS)
                for a in doc["animations"]:
                    for channel in a["channels"]:
                        path = channel["target"]["path"]
                        self.assertIn(path, ("rotation", "translation"))
                        sampler = a["samplers"][channel["sampler"]]
                        self.assertTrue((np.diff(read(sampler["input"])[:, 0]) > 0).all())
                        values = read(sampler["output"])
                        if path == "rotation":
                            np.testing.assert_allclose(np.linalg.norm(values, axis=1), 1, atol=1e-5)
                        if a["name"] in LOOPS:
                            np.testing.assert_allclose(values[0], values[-1], atol=1e-5)

    def test_every_study_moves_the_same_way(self):
        # A person choosing a body changes the body, never how it moves: every
        # study carries the same channels, keyed at the same times. Rotations
        # are authored against each body's own bind pose, so an arm lowered
        # from a wider A-pose turns further to hang the same way; the spine,
        # head and legs, which every bind pose holds alike, turn identically.
        reference = None
        for study in STUDIES:
            _, _, doc, read = self.load(study)
            names = [node["name"] for node in doc["nodes"]]
            layout, motion = {}, {}
            for a in doc["animations"]:
                for channel in a["channels"]:
                    sampler = a["samplers"][channel["sampler"]]
                    key = (a["name"], names[channel["target"]["node"]], channel["target"]["path"])
                    layout[key] = read(sampler["input"]).reshape(-1)
                    if key[2] == "rotation" and key[1] in ("hips", "spine", "chest", "neck", "head"):
                        motion[key] = read(sampler["output"])
            if reference is None:
                reference = layout, motion
                continue
            self.assertEqual(layout.keys(), reference[0].keys(), study)
            for key, times in layout.items():
                np.testing.assert_allclose(times, reference[0][key], atol=1e-6, err_msg=str(key))
            for key, values in motion.items():
                np.testing.assert_allclose(values, reference[1][key], atol=1e-5, err_msg=str(key))

    def test_client_walks_each_study_on_its_own_measured_legs(self):
        # The client paces every stride from these numbers; a rebuilt body
        # whose legs moved must move them too.
        gait = json.loads(GAIT.read_text())
        self.assertEqual(sorted(gait["studies"]), sorted(STUDIES))
        for study in STUDIES:
            with self.subTest(study=study):
                _, _, doc, read = self.load(study)
                measured, footfalls = measure_gait(doc, read)
                for key, value in measured.items():
                    self.assertAlmostEqual(gait["studies"][study][key], value, delta=1.5e-3, msg=key)
                np.testing.assert_allclose(footfalls, gait["footfallPhases"], atol=1e-3)

    def test_every_study_publishes_the_whole_wardrobe(self):
        # Identity and wardrobe are one skeleton in one asset: an outfit change
        # is a visibility change, never a second character being fetched.
        expected = ["body:" + r for r in WARDROBE["always_visible"] + WARDROBE["body_regions"]]
        expected += ["wear:" + item["id"] for item in WARDROBE["items"]]
        for study in STUDIES:
            with self.subTest(study=study):
                _, manifest, doc, _ = self.load(study)
                joints, _, _ = skeleton(doc)
                names = [node["name"] for node in doc["nodes"][len(joints):]]
                self.assertEqual(names, expected)
                self.assertEqual([n["name"] for n in manifest["nodes"]], expected)
                for node in manifest["nodes"]:
                    self.assertGreater(node["triangles"], 0, node["name"])
                self.assertTrue(manifest["modular"])
                self.assertEqual(manifest["rig_version"], WARDROBE["rig_version"])
                self.assertEqual(manifest["wardrobe"], WARDROBE["items"])
                self.assertEqual(manifest["default_outfit"], PEOPLE[study[:-6]]["default_outfit"])

    def test_wardrobe_table_is_consistent(self):
        published = set(WARDROBE["body_regions"])
        offered = {item["id"]: item for item in WARDROBE["items"]}
        slots = {entry["slot"] for entry in WARDROBE["slots"]}
        for item in WARDROBE["items"]:
            self.assertLessEqual(set(item["hides"]), published, item["id"])
            self.assertIn(item["slot"], slots, item["id"])
        # Nothing a person can put on may hide the head or hands.
        self.assertEqual(set(WARDROBE["always_visible"]) & published, set())
        for person in PEOPLE.values():
            for worn in person["default_outfit"].values():
                for item_id in ([worn] if isinstance(worn, str) else worn):
                    self.assertIn(item_id, offered)


def write_gait():
    """Measure every built study and record its legs for the client."""
    studies, phases = {}, None
    for study in STUDIES:
        measured, footfalls = measure_gait(*read_glb(ASSETS / (study + ".glb")))
        studies[study] = {key: round(value, 3) for key, value in measured.items()}
        phases = phases or [round(p, 4) for p in footfalls]
    GAIT.write_text(json.dumps({"version": 1, "footfallPhases": phases, "studies": studies},
                               indent=2) + "\n")
    print("wrote", GAIT)


if __name__ == "__main__":
    if "--write-gait" in sys.argv:
        write_gait()
    else:
        unittest.main()
