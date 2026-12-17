# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""Clips for the full rig, authored as a person moves rather than as a wave.

Bones carry no rest rotation, so every local axis is the glTF world axis:
+X is the character's left, +Y up, +Z forward. A body is bound in a relaxed
A-pose; every clip, the idle included, first lets the arms down and the hands
close a little, because no clip ever shows the bind pose to anybody.

Walk phase follows the published gait contract: the right heel strikes at
0.25 of the loop and the left at 0.75. Everything is in place: travel is the
world's job, not the clip's.
"""
import numpy as np

from anatomy import FINGERS, INDEX, TOPOLOGY

Y_UP = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=float)
FPS = 30
CLIPS = [("idle", 4.0, True), ("walk", 1.2, True), ("turn_in_place", 1.6, False),
         ("wake", 1.5, False), ("quiesce", 1.5, False)]


def q_axis(axis, angle):
    axis = np.asarray(axis, float)
    axis = axis / np.linalg.norm(axis)
    angle = np.asarray(angle, float)
    out = np.zeros(angle.shape + (4,))
    out[..., :3] = axis * np.sin(angle / 2)[..., None]
    out[..., 3] = np.cos(angle / 2)
    return out


def q_mul(a, b):
    x1, y1, z1, w1 = np.moveaxis(a, -1, 0)
    x2, y2, z2, w2 = np.moveaxis(b, -1, 0)
    return np.stack([w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
                     w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
                     w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
                     w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2], axis=-1)


def bump(phase, centre, width):
    """A smooth periodic bump on a unit loop."""
    d = (phase - centre + .5) % 1 - .5
    return np.exp(-(d / width) ** 2)


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


class Pose:
    """Per-bone rotation tracks, composed in the order they are added."""

    def __init__(self, body, n):
        self.n = n
        self.rot = {}
        self.move = {}
        g = body.skeleton() @ Y_UP.T
        self.g = {name: g[i] for i, (name, _) in enumerate(TOPOLOGY)}
        self.body = body

    def turn(self, bone, axis, angle):
        angle = np.broadcast_to(np.asarray(angle, float), (self.n,))
        q = q_axis(axis, angle)
        self.rot[bone] = q if bone not in self.rot else q_mul(self.rot[bone], q)

    def shift(self, bone, offset):
        offset = np.broadcast_to(np.asarray(offset, float), (self.n, 3))
        self.move[bone] = self.move.get(bone, 0) + offset

    def direction(self, a, b):
        d = self.g[b] - self.g[a]
        return d / np.linalg.norm(d)


def rest_pose(pose, curl=1.0, phase=None):
    """Arms down from the A-pose, elbows and fingers softly bent."""
    b = pose.body
    fwd = np.array([0, 0, 1.0])
    for s, x in (("L", 1), ("R", -1)):
        a = np.radians(b.p["arm_angle"] - 7)
        pose.turn("upperarm_" + s, [0, 0, 1], -x * a)
        f = pose.direction("forearm_" + s, "hand_" + s)
        pose.turn("forearm_" + s, np.cross(f, fwd), np.radians(9))
        u, n, w = (v @ Y_UP.T for v in b.hand_frame[s])
        pose.turn("hand_" + s, np.cross(u, n), np.radians(4))
        for k, finger in enumerate(FINGERS):
            for j in (1, 2, 3):
                bone = "%s_%02d_%s" % (finger, j, s)
                child = "%s_%02d_%s" % (finger, j + 1, s) if j < 3 else None
                d = pose.direction(bone, child) if child else pose.direction(
                    "%s_%02d_%s" % (finger, 2, s), bone)
                base = (12 + 5 * k) if finger != "thumb" else 6
                pose.turn(bone, np.cross(d, n), np.radians(base * curl * (1.15 if j == 1 else 1)))


def idle(pose, t, duration):
    ph = t / duration
    breath = np.sin(2 * np.pi * ph)
    sway = np.sin(2 * np.pi * ph + .6)
    rest_pose(pose, curl=1.0 + .06 * np.sin(2 * np.pi * ph * 2))
    pose.turn("chest", [1, 0, 0], np.radians(-.9 * breath))
    pose.turn("spine", [1, 0, 0], np.radians(.4 * breath))
    pose.turn("hips", [0, 0, 1], np.radians(1.1 * sway))
    pose.turn("spine", [0, 0, 1], np.radians(-.7 * sway))
    pose.turn("chest", [0, 0, 1], np.radians(-.5 * sway))
    for s, x in (("L", 1), ("R", -1)):
        pose.turn("thigh_" + s, [0, 0, 1], np.radians(-1.1 * sway))
        pose.turn("foot_" + s, [0, 0, 1], np.radians(1.1 * sway))
        pose.turn("upperarm_" + s, [0, 0, 1], np.radians(.6 * x * breath))
    pose.turn("head", [0, 1, 0], np.radians(3.5 * np.sin(2 * np.pi * ph + 1.3)))
    pose.turn("head", [1, 0, 0], np.radians(1.2 * np.sin(4 * np.pi * ph)))
    pose.turn("neck", [1, 0, 0], np.radians(1.5))


def walk(pose, t, duration):
    ph = t / duration
    rest_pose(pose, curl=.9)
    deg = np.radians
    for s, x, strike in (("R", -1, .25), ("L", 1, .75)):
        p = (ph - strike) % 1          # 0 at this side's heel strike
        flex = 6 + 21 * np.cos(2 * np.pi * p) - 4 * bump(p, .62, .08)
        knee = 14 * bump(p, .1, .07) + 62 * bump(p, .73, .11) + 4
        ankle = -9 * bump(p, .06, .05) + 9 * bump(p, .42, .14) - 18 * bump(p, .6, .06) \
            + 4 * bump(p, .82, .1)
        toe = 26 * bump(p, .58, .07)
        pose.turn("thigh_" + s, [1, 0, 0], -deg(flex))
        pose.turn("shin_" + s, [1, 0, 0], deg(knee))
        pose.turn("foot_" + s, [1, 0, 0], -deg(ankle))
        pose.turn("toe_" + s, [1, 0, 0], -deg(toe))
        # Arms swing against the leg of their own side, elbows trail.
        swing = -14 * np.cos(2 * np.pi * p)
        pose.turn("upperarm_" + s, [1, 0, 0], -deg(swing))
        f = pose.direction("forearm_" + s, "hand_" + s)
        pose.turn("forearm_" + s, np.cross(f, [0, 0, 1]), deg(8 + 7 * (1 + np.cos(2 * np.pi * (p + .5))) / 2))
    # The pelvis leads the swinging leg, drops on the unloaded side, and the
    # trunk answers each so the head travels level.
    yaw = -5 * np.sin(2 * np.pi * (ph - .25) + np.pi / 2)
    drop = 2.5 * np.sin(4 * np.pi * (ph - .25) - .6)
    pose.turn("hips", [0, 1, 0], deg(yaw))
    pose.turn("hips", [0, 0, 1], deg(drop) * np.sign(np.sin(2 * np.pi * (ph - .25))))
    pose.turn("spine", [0, 1, 0], -deg(yaw * .6))
    pose.turn("chest", [0, 1, 0], -deg(yaw * .9))
    pose.turn("spine", [1, 0, 0], deg(3))
    pose.turn("neck", [1, 0, 0], -deg(2))
    pose.turn("head", [0, 1, 0], deg(yaw * .5))
    # Lowest just after each strike, highest in mid-stance.
    bob = -.018 * np.cos(4 * np.pi * (ph - .25) - .5) - .006
    pose.shift("hips", np.stack([np.zeros_like(ph), bob, np.zeros_like(ph)], axis=-1))


def turn_in_place(pose, t, duration):
    ph = t / duration
    rest_pose(pose)
    deg = np.radians
    lead = ease(ph / .45) * (1 - ease((ph - .55) / .45))
    pose.turn("head", [0, 1, 0], deg(24) * lead)
    pose.turn("chest", [0, 1, 0], deg(10) * lead)
    pose.turn("hips", [0, 1, 0], deg(14) * np.sin(np.pi * ph) ** 2)
    for s, centre in (("L", .3), ("R", .62)):
        lift = bump(ph, centre, .1)
        pose.turn("thigh_" + s, [1, 0, 0], -deg(22) * lift)
        pose.turn("shin_" + s, [1, 0, 0], deg(38) * lift)
        pose.turn("foot_" + s, [1, 0, 0], deg(8) * lift)


def wake(pose, t, duration):
    ph = t / duration
    rest_pose(pose, curl=1.0 + .4 * (1 - ease(ph / .6)))
    deg = np.radians
    rise = np.sin(np.pi * ph) ** 2
    pose.turn("head", [1, 0, 0], -deg(9) * rise)
    pose.turn("chest", [1, 0, 0], -deg(4) * rise)
    for s, x in (("L", 1), ("R", -1)):
        pose.turn("upperarm_" + s, [0, 0, 1], -x * deg(5) * rise)
    pose.shift("hips", np.stack([np.zeros_like(ph), .008 * rise, np.zeros_like(ph)], axis=-1))


def quiesce(pose, t, duration):
    ph = t / duration
    rest_pose(pose, curl=1.0 + .25 * np.sin(np.pi * ph) ** 2)
    deg = np.radians
    settle = np.sin(np.pi * ph) ** 2
    pose.turn("head", [1, 0, 0], deg(9) * settle)
    pose.turn("chest", [1, 0, 0], deg(3) * settle)
    f = pose.direction("forearm_L", "hand_L")
    pose.turn("forearm_L", np.cross(f, [0, 0, 1]), deg(10) * settle)
    pose.turn("jaw", [1, 0, 0], deg(2) * settle)


AUTHORS = {"idle": idle, "walk": walk, "turn_in_place": turn_in_place, "wake": wake,
           "quiesce": quiesce}


def clips(glb, body, rest_translation):
    """glTF animations for every clip, sampled at a fixed rate."""
    out = []
    for name, duration, loop in CLIPS:
        n = int(round(duration * FPS)) + 1
        t = np.linspace(0, duration, n)
        pose = Pose(body, n)
        AUTHORS[name](pose, t, duration)
        animation = {"name": name, "channels": [], "samplers": [],
                     "extras": {"loop": loop, "inPlace": True}}
        time_accessor = glb.accessor(t.astype("<f4"), "SCALAR", bounds=True)
        for bone in sorted(pose.rot, key=lambda b: INDEX[b]):
            q = pose.rot[bone]
            q = q / np.linalg.norm(q, axis=-1, keepdims=True)
            # Keep one hemisphere so interpolation never takes the long way.
            for i in range(1, n):
                if np.dot(q[i], q[i - 1]) < 0:
                    q[i] = -q[i]
            if loop:
                q[-1] = q[0] if np.dot(q[0], q[-1]) >= 0 else -q[0]
            animation["channels"].append({"sampler": len(animation["samplers"]),
                                          "target": {"node": INDEX[bone], "path": "rotation"}})
            animation["samplers"].append({"input": time_accessor,
                                          "output": glb.accessor(q.astype("<f4"), "VEC4"),
                                          "interpolation": "LINEAR"})
        for bone in sorted(pose.move, key=lambda b: INDEX[b]):
            v = rest_translation[INDEX[bone]] + pose.move[bone]
            if loop:
                v[-1] = v[0]
            animation["channels"].append({"sampler": len(animation["samplers"]),
                                          "target": {"node": INDEX[bone], "path": "translation"}})
            animation["samplers"].append({"input": time_accessor,
                                          "output": glb.accessor(v.astype("<f4"), "VEC3"),
                                          "interpolation": "LINEAR"})
        out.append(animation)
    return out
