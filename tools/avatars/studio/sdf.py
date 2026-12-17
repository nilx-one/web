# © 2026 aiaiaiai · aiaiaiai.org
# SPDX-License-Identifier: MPL-2.0

"""Signed distance sculpture: primitives, smooth blending and meshing.

A character is a sum of anatomical volumes rather than a set of tubes laid
side by side, so every surface that meets another one meets it as flesh does,
with a blended crease instead of an intersection. A primitive carries the bone
it belongs to; the same blend that shapes the surface later decides how much
each bone moves it, so geometry and skinning cannot disagree.

Units are metres, Z up, the character facing -Y; +X is the character's left.
"""
from dataclasses import dataclass, field

import numpy as np
from skimage.measure import marching_cubes
import trimesh
import fast_simplification


def unit(v):
    v = np.asarray(v, dtype=float)
    return v / np.linalg.norm(v)


def frame(axis, up=(0, 0, 1)):
    """An orthonormal basis whose third row is `axis`."""
    z = unit(axis)
    x = np.cross(up, z)
    if np.linalg.norm(x) < 1e-6:
        x = np.cross((0, 1, 0), z)
    x = unit(x)
    y = np.cross(z, x)
    return np.array([x, y, z])


def rotation(axis, angle):
    a = unit(axis)
    c, s = np.cos(angle), np.sin(angle)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer(a, a)


@dataclass
class Prim:
    """One volume. `kind` is ellipsoid, cone (round cone) or box."""
    kind: str
    bone: str
    a: np.ndarray
    b: np.ndarray = None
    r: tuple = (0.0, 0.0, 0.0)
    basis: np.ndarray = field(default_factory=lambda: np.eye(3))
    blend: float = 0.02
    subtract: bool = False
    # Skinning ignores a primitive that only shapes the surface.
    skin: bool = True

    def bounds(self):
        if self.kind == "loft":
            t = self.a
            lo = np.array([np.min(t[:, 3] - t[:, 1]), np.min(t[:, 4] - t[:, 2]), t[0, 0]])
            hi = np.array([np.max(t[:, 3] + t[:, 1]), np.max(t[:, 4] + t[:, 5]), t[-1, 0]])
            pad = self.blend + 0.004
            return lo - pad, hi + pad
        if self.kind == "cone":
            r = max(self.r[0], self.r[1])
            lo = np.minimum(self.a, self.b) - r
            hi = np.maximum(self.a, self.b) + r
        else:
            extent = np.abs(self.basis.T) @ np.asarray(self.r[:3], float)
            lo, hi = self.a - extent, self.a + extent
        pad = self.blend + 0.004
        return lo - pad, hi + pad

    def distance(self, p):
        if self.kind == "ellipsoid":
            q = (p - self.a) @ self.basis.T
            r = np.asarray(self.r, float)
            k0 = np.linalg.norm(q / r, axis=-1)
            k1 = np.linalg.norm(q / (r * r), axis=-1)
            return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
        if self.kind == "loft":
            return loft_distance(p, self.a, self.blend)
        if self.kind == "cone":
            return round_cone(p, self.a, self.b, self.r[0], self.r[1])
        if self.kind == "box":
            q = np.abs((p - self.a) @ self.basis.T) - (np.asarray(self.r[:3]) - self.r[3])
            outside = np.linalg.norm(np.maximum(q, 0), axis=-1)
            inside = np.minimum(np.max(q, axis=-1), 0)
            return outside + inside - self.r[3]
        raise ValueError(self.kind)


def ellipsoid(bone, centre, radii, basis=None, blend=.02, **kw):
    return Prim("ellipsoid", bone, np.asarray(centre, float), r=tuple(radii),
                basis=np.eye(3) if basis is None else np.asarray(basis, float), blend=blend, **kw)


def cone(bone, a, b, ra, rb, blend=.02, **kw):
    return Prim("cone", bone, np.asarray(a, float), np.asarray(b, float), (ra, rb, 0), blend=blend, **kw)


def box(bone, centre, half, radius, basis=None, blend=.01, **kw):
    return Prim("box", bone, np.asarray(centre, float), r=tuple(half) + (radius,),
                basis=np.eye(3) if basis is None else np.asarray(basis, float), blend=blend, **kw)


def loft(bone, sections, blend=.02, **kw):
    """Rows of z, half width, front depth, centre x, centre y, back depth.

    The section is an ellipse whose front and back halves have their own
    depth, so a chest can be fuller than the back behind it without a seam.
    """
    t = np.asarray(sections, float)
    return Prim("loft", bone, t, blend=blend, **kw)


def loft_distance(p, t, blend):
    from scipy.interpolate import PchipInterpolator
    z = np.clip(p[..., 2], t[0, 0], t[-1, 0])
    v = PchipInterpolator(t[:, 0], t[:, 1:], axis=0)(z)
    rx, rf, cx, cy, rb = (v[..., i] for i in range(5))
    dx = p[..., 0] - cx
    dy = p[..., 1] - cy
    ry = np.where(dy < 0, rf, rb)
    k0 = np.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)
    k1 = np.sqrt((dx / rx ** 2) ** 2 + (dy / ry ** 2) ** 2)
    d = k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    # Caps: the loft ends in planes, softened by its own blend.
    cap = np.maximum(t[0, 0] - p[..., 2], p[..., 2] - t[-1, 0])
    return smax(d, cap, blend * .5)


def round_cone(p, a, b, r1, r2):
    """Exact distance to a capsule whose radius runs from r1 at a to r2 at b."""
    ba = b - a
    l2 = ba @ ba
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pa = p - a
    y = pa @ ba
    z = y - l2
    xv = pa * l2 - y[..., None] * ba
    x2 = np.einsum("...i,...i->...", xv, xv)
    y2 = y * y * l2
    z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    out = np.empty_like(y)
    c1 = np.sign(z) * a2 * z2 > k
    c2 = np.sign(y) * a2 * y2 < k
    c3 = ~(c1 | c2)
    out[c1] = np.sqrt(x2[c1] + z2[c1]) * il2 - r2
    out[c2] = np.sqrt(x2[c2] + y2[c2]) * il2 - r1
    out[c3] = (np.sqrt(x2[c3] * a2 * il2) + y[c3] * rr) * il2 - r1
    return out


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def smax(a, b, k):
    return -smin(-a, -b, k)


class Grid:
    """A regular lattice over a box, filled one primitive at a time."""

    def __init__(self, lo, hi, step):
        self.lo = np.asarray(lo, float)
        self.step = step
        self.shape = tuple(int(np.ceil(v)) + 1 for v in (np.asarray(hi) - self.lo) / step)
        self.field = np.full(self.shape, 1.0, dtype=np.float32)

    def window(self, lo, hi):
        i0 = np.clip(np.floor((lo - self.lo) / self.step).astype(int), 0, np.array(self.shape) - 1)
        i1 = np.clip(np.ceil((hi - self.lo) / self.step).astype(int) + 1, 0, np.array(self.shape))
        if np.any(i1 <= i0):
            return None, None
        axes = [self.lo[d] + np.arange(i0[d], i1[d]) * self.step for d in range(3)]
        points = np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1)
        return tuple(slice(i0[d], i1[d]) for d in range(3)), points

    def points(self):
        return self.window(self.lo, self.lo + (np.array(self.shape) - 1) * self.step)[1]

    def add(self, prim):
        where, points = self.window(*prim.bounds())
        if where is None:
            return
        d = prim.distance(points).astype(np.float32)
        current = self.field[where]
        if prim.subtract:
            self.field[where] = smax(current, -d, prim.blend)
        else:
            self.field[where] = smin(current, d, prim.blend)

    def apply(self, function):
        """Replace the field with function(points, field), slab by slab."""
        for i in range(0, self.shape[0], 32):
            where = (slice(i, min(i + 32, self.shape[0])), slice(None), slice(None))
            axes = [self.lo[0] + np.arange(where[0].start, where[0].stop) * self.step,
                    self.lo[1] + np.arange(self.shape[1]) * self.step,
                    self.lo[2] + np.arange(self.shape[2]) * self.step]
            points = np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1)
            self.field[where] = function(points, self.field[where]).astype(np.float32)

    def sample(self, points):
        """Trilinear lookup of the field at arbitrary points."""
        from scipy.ndimage import map_coordinates
        idx = ((np.asarray(points) - self.lo) / self.step).T
        return map_coordinates(self.field, idx, order=1, mode="nearest")

    def mesh(self, level=0.0):
        f = self.field.copy()
        # A closed surface: the lattice boundary is always outside.
        f[0], f[-1], f[:, 0], f[:, -1], f[:, :, 0], f[:, :, -1] = (1,) * 6
        verts, faces, _, _ = marching_cubes(f, level=level, spacing=(self.step,) * 3,
                                            allow_degenerate=False)
        verts += self.lo
        mesh = trimesh.Trimesh(verts, faces, process=True)
        # Wind outward: a closed surface encloses positive volume.
        if mesh.volume < 0:
            mesh.invert()
        mesh.metadata["grid"] = self
        return mesh

    def project(self, points, iterations=4):
        """Pull points back onto the zero level along the field's gradient."""
        p = np.asarray(points, float).copy()
        h = self.step * .5
        for _ in range(iterations):
            f = self.sample(p)
            g = np.stack([(self.sample(p + d) - self.sample(p - d)) / (2 * h)
                          for d in np.eye(3) * h], axis=1)
            n2 = np.maximum((g * g).sum(axis=1), 1e-6)
            p -= (f / n2)[:, None] * g
        return p


def finish(mesh, triangles, smooth=6, keep_largest=True, agg=7):
    """Relax lattice stepping, then reduce to a triangle budget. Decimated
    vertices are put back on the sculpted surface, so the reduction can
    simplify the mesh but never change the shape."""
    grid = mesh.metadata.get("grid")
    if keep_largest:
        parts = mesh.split(only_watertight=False)
        if len(parts) > 1:
            mesh = max(parts, key=lambda m: len(m.faces))
    trimesh.smoothing.filter_taubin(mesh, lamb=.5, nu=-.53, iterations=smooth)
    if triangles and len(mesh.faces) > triangles:
        v, f = fast_simplification.simplify(mesh.vertices.astype(np.float64), mesh.faces.astype(np.int64),
                                            target_reduction=1 - triangles / len(mesh.faces), agg=agg)
        mesh = trimesh.Trimesh(v, f, process=True)
        trimesh.smoothing.filter_taubin(mesh, lamb=.5, nu=-.53, iterations=3)
        if grid is not None:
            before = mesh.vertices.copy()
            mesh.vertices = grid.project(mesh.vertices)
            trimesh.smoothing.filter_taubin(mesh, lamb=.5, nu=-.53, iterations=1)
            _unfold(mesh, grid, before)
        mesh = drop_slivers(mesh, keep_largest)
    if mesh.is_watertight:
        mesh.fix_normals()
    return mesh


def _unfold(mesh, grid, before, rounds=3):
    """Projection can pull two neighbours across each other where the
    decimator left a long thin face, turning it inside out; such faces get
    their pre-projection corners back, which lie a hair off the surface but
    face the right way."""
    for _ in range(rounds):
        c = mesh.triangles_center
        h = grid.step * .5
        g = np.stack([grid.sample(c + d) - grid.sample(c - d) for d in np.eye(3) * h], axis=1)
        flipped = np.einsum("ij,ij->i", mesh.face_normals, g) < 0
        if not flipped.any():
            return
        idx = np.unique(mesh.faces[flipped])
        v = mesh.vertices.copy()
        v[idx] = before[idx]
        mesh.vertices = v


def drop_slivers(mesh, keep_largest=True):
    """A decimator can fold a thin feature into a sliver spanning the whole
    piece; such faces are removed, never shipped."""
    e = mesh.vertices[mesh.faces]
    lengths = np.linalg.norm(e - np.roll(e, 1, axis=1), axis=2).max(axis=1)
    limit = max(np.median(lengths) * 5, .004)
    if not np.any(lengths > limit):
        return mesh
    mesh = mesh.submesh([np.nonzero(lengths <= limit)[0]], append=True)
    mesh.remove_unreferenced_vertices()
    if keep_largest:
        parts = mesh.split(only_watertight=False)
        mesh = max(parts, key=lambda m: len(m.faces))
    return mesh


def evaluate(prims, points):
    """The blended field of a list of primitives at arbitrary points."""
    out = np.full(len(points), 1.0)
    for p in prims:
        d = p.distance(points)
        out = smax(out, -d, p.blend) if p.subtract else smin(out, d, p.blend)
    return out


def smooth_step(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)
