"""Half cage (x >= 0) of a neutral athletic adult: clean quads, plain head, no intimate detail."""
from __future__ import annotations

from collections import defaultdict

import numpy as np

import scipy.sparse as sp
from scipy.sparse.linalg import spsolve

from makehuman import Base

MALE, MUSCLE, LEAN = 0.78, 0.62, 0.45
EPS = 1e-6


def shape(base: Base) -> None:
    for race in ("african", "asian", "caucasian"):
        base.apply(f"macrodetails/{race}-male-young", MALE / 3)
        base.apply(f"macrodetails/{race}-female-young", (1 - MALE) / 3)
    for sex, a in (("male", MALE), ("female", 1 - MALE)):
        for muscle, b in (("maxmuscle", MUSCLE), ("averagemuscle", 1 - MUSCLE)):
            for weight, c in (("averageweight", 1 - LEAN), ("minweight", LEAN)):
                base.apply(f"macrodetails/universal-{sex}-young-{muscle}-{weight}", a * b * c)
                base.apply(f"macrodetails/proportions/{sex}-young-{muscle}-{weight}-idealproportions", a * b * c)
    for name, amount in (
        ("torso/torso-vshape-incr", 0.12),
        ("torso/torso-muscle-dorsi-incr", 0.15),
        ("torso/torso-muscle-pectoral-incr", 0.20),
        ("stomach/stomach-tone-incr", 0.6),
        ("pelvis/bulge-decr", 1.0),
        ("armslegs/l-upperarm-shoulder-muscle-incr", 0.10),
        ("armslegs/l-lowerleg-muscle-incr", 0.30),
        ("armslegs/l-hand-scale-decr", 0.15),
    ):
        base.apply(name, amount)


class Topology:
    def __init__(self, quads: np.ndarray, v: np.ndarray) -> None:
        self.q, self.v = quads, v
        self.adj, self.faces = defaultdict(set), defaultdict(set)
        for i, f in enumerate(quads):
            for k in range(4):
                a, b = int(f[k]), int(f[(k + 1) % 4])
                self.adj[a].add(b)
                self.adj[b].add(a)
                self.faces[a].add(i)

    def ahead(self, back: int, at: int) -> int | None:
        """The edge that goes straight on through a vertex of four edges."""
        if len(self.adj[at]) != 4:
            return None
        near = self.faces[back] & self.faces[at]
        rest = [n for n in self.adj[at] if n != back and not any(n in self.q[f] for f in near)]
        return rest[0] if len(rest) == 1 else None

    def walk(self, a: int, b: int, stop) -> list[int] | None:
        path = [a, b]
        while not stop(path[-1]):
            nxt = self.ahead(path[-2], path[-1])
            if nxt is None or len(path) > 200:
                return None
            path.append(nxt)
        return path


def nearest(v: np.ndarray, point) -> int:
    return int(np.argmin(np.linalg.norm(v - np.array(point), axis=1)))


def coons(bottom, right, top, left) -> np.ndarray:
    """Grid of points from four sides. bottom/top run along i, left/right along j."""
    n, m = len(bottom) - 1, len(left) - 1
    s, t = np.linspace(0, 1, n + 1)[:, None, None], np.linspace(0, 1, m + 1)[None, :, None]
    b, tp = bottom[:, None], top[:, None]
    lf, r = left[None], right[None]
    corners = (1 - s) * (1 - t) * bottom[0] + s * (1 - t) * bottom[-1] + (1 - s) * t * top[0] + s * t * top[-1]
    return (1 - t) * b + t * tp + (1 - s) * lf + s * r - corners


class Mesh:
    def __init__(self, v: np.ndarray, q: np.ndarray) -> None:
        self.v, self.q = v, q

    def grid(self, ids: np.ndarray, flip: bool) -> None:
        """Add the quads of a grid of vertex ids."""
        a, b, c, d = ids[:-1, :-1], ids[1:, :-1], ids[1:, 1:], ids[:-1, 1:]
        quads = np.stack([a, b, c, d], -1).reshape(-1, 4)
        self.q = np.concatenate([self.q, quads[:, ::-1] if flip else quads])

    def add(self, points: np.ndarray) -> np.ndarray:
        start = len(self.v)
        self.v = np.concatenate([self.v, points.reshape(-1, 3)])
        return np.arange(start, len(self.v)).reshape(points.shape[:-1])


def tightest(mesh: Mesh, middle: np.ndarray, radius: float) -> np.ndarray:
    """Where the quads near a point are smallest: the middle of a set of rings, however the body is shaped."""
    size = np.linalg.norm(mesh.v[mesh.q] - mesh.v[np.roll(mesh.q, 1, axis=1)], axis=2).mean(1)
    centre = mesh.v[mesh.q].mean(1)
    near = np.linalg.norm(centre - middle, axis=1) < radius
    return centre[near][np.argsort(size[near])[:24]].mean(0)


def regrid(mesh: Mesh, middle: np.ndarray, radius: float) -> None:
    """Swap the rings around a point for a plain grid. Rings give a bullseye that draws the eye."""
    topo = Topology(mesh.q, mesh.v)
    far = lambda i: np.linalg.norm(mesh.v[i] - middle)  # noqa: E731
    gone = {min(topo.adj, key=far)}
    gone = set(topo.faces[gone.pop()])
    while True:
        count = defaultdict(int)
        for f in gone:
            for k in range(4):
                count[(int(mesh.q[f][k]), int(mesh.q[f][(k + 1) % 4]))] += 1
        rim = {a: b for a, b in count if (b, a) not in count}
        loop = [next(iter(rim))]
        while rim[loop[-1]] != loop[0]:
            loop.append(rim[loop[-1]])
        if np.mean([far(i) for i in loop]) > radius:
            break
        gone |= {f for i in loop for f in topo.faces[i]}
    n = len(loop)
    assert n % 2 == 0, n
    # Start at the corner that points most to the lower middle, so the grid follows the grid around it.
    wide = n // 4
    at = [0, wide, n // 2, n // 2 + wide, n]
    score = [sum((mesh.v[loop[(s + at[c]) % n]] - middle) @ np.array(d) for c, d in
                 enumerate([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)])) for s in range(n)]
    s = int(np.argmax(score))
    loop = loop[s:] + loop[:s] + [loop[s]]
    bottom, right, top, left = (loop[at[k]: at[k + 1] + 1] for k in range(4))
    top, left = top[::-1], left[::-1]
    mesh.q = np.delete(mesh.q, list(gone), axis=0)
    points = coons(mesh.v[bottom], mesh.v[right], mesh.v[top], mesh.v[left])
    ids = np.empty(points.shape[:2], int)
    ids[1:-1, 1:-1] = mesh.add(points[1:-1, 1:-1])
    ids[:, 0], ids[:, -1], ids[0], ids[-1] = bottom, top, left, right
    mesh.grid(ids, flip=False)


def ray_radius(tri: np.ndarray, centre: np.ndarray, dirs: np.ndarray) -> np.ndarray:
    """Farthest hit of each ray on the triangles."""
    a = tri[:, 0] - centre
    e1, e2 = tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    out = np.zeros(len(dirs))
    for i, d in enumerate(dirs):
        p = np.cross(d, e2)
        det = (e1 * p).sum(1)
        ok = np.abs(det) > 1e-12
        inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        u = -(a * p).sum(1) * inv
        qv = np.cross(-a, e1)
        w = (qv @ d) * inv
        t = (e2 * qv).sum(1) * inv
        hit = ok & (u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6) & (t > 0)
        out[i] = t[hit].max() if hit.any() else np.nan
    return out


# Planes of the face, by direction from the middle of the head: sideways, width, up, width, height in dm.
FACE = (
    (0.28, 0.24, 0.47, 0.085, 0.030),  # brow
    (0.33, 0.14, 0.305, 0.080, -0.055),  # hollow of the eye
    (0.0, 0.085, 0.16, 0.17, 0.040),  # bridge of the nose
    (0.0, 0.10, -0.075, 0.060, 0.030),  # tip of the nose
    (0.56, 0.17, 0.06, 0.12, 0.032),  # cheekbone
    (0.50, 0.14, -0.30, 0.16, -0.040),  # hollow of the cheek
    (0.0, 0.20, -0.46, 0.04, -0.020),  # above the chin
    (0.0, 0.15, -0.58, 0.075, 0.030),  # chin
    (0.62, 0.16, -0.56, 0.09, 0.030),  # corner of the jaw
    (0.80, 0.14, 0.42, 0.16, -0.040),  # temple
)


def hill(x: float, middle: float, width: float) -> float:
    return float(np.exp(-(((x - middle) / width) ** 2)))


def head(mesh: Mesh, neck: list[int], old: np.ndarray) -> np.ndarray:
    """New head: rings from the neck to the crown over a softened copy of the old surface."""
    centre = np.array([0.0, 7.45, 0.42])
    tri = np.concatenate([old[:, :3], old[:, [0, 2, 3]]])
    n = 5000
    k = np.arange(n) + 0.5
    phi, theta = np.arccos(1 - 2 * k / n), np.pi * (1 + 5**0.5) * k
    dirs = np.stack([np.sin(phi) * np.cos(theta), np.cos(phi), np.sin(phi) * np.sin(theta)], 1)
    radius = ray_radius(tri, centre, dirs)
    dirs, radius = dirs[~np.isnan(radius)], radius[~np.isnan(radius)]

    def soften(d: np.ndarray) -> np.ndarray:
        # Eyes, mouth and ears are blurred away; the planes of brow, nose, cheek, jaw and chin are put back by hand.
        x, y, z = abs(d[0]), d[1], d[2]
        front = z > 0
        sigma = 2.3 + 4.2 * front * hill(x, 0.34, 0.20) * hill(y, 0.30, 0.13)
        sigma += 3.6 * front * hill(x, 0.0, 0.36) * hill(y, -0.30, 0.13) + 5.5 * hill(x, 0.98, 0.18)
        sigma = np.radians(sigma)
        w = np.exp(-np.arccos(np.clip(dirs @ d, -1, 1)) ** 2 / (2 * sigma**2))
        r = (w @ radius) / w.sum()
        if front:
            r += sum(h * hill(x, a, s) * hill(y, b, t) for a, s, b, t, h in FACE)
        return centre + d * r

    ring = mesh.v[neck]
    ends = ring - centre
    ends /= np.linalg.norm(ends, axis=1, keepdims=True)
    up = np.array([0.0, 1.0, 0.0])
    rows, half = 21, len(neck) - 1
    cap_x = 5
    cap_z = half - 2 * cap_x
    lines = []
    for j, end in enumerate(ends):
        total = np.arccos(end[1])
        side = end - up * end[1]
        side /= np.linalg.norm(side)
        fine = np.linspace(np.radians(30), total, 90)
        path = np.array([soften(np.cos(a) * up + np.sin(a) * side) for a in fine])
        path[-1] = ring[j]
        blend = np.linspace(0, 1, 90)[-18:, None] ** 2
        path[-18:] = path[-18:] * (1 - blend) + (path[-18] + (ring[j] - path[-18]) * np.linspace(0, 1, 18)[:, None]) * blend
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        want = np.linspace(0, length[-1], rows + 1)
        lines.append(np.stack([np.interp(want, length, path[:, c]) for c in range(3)], 1))
    lines = np.array(lines)  # column, row (0 = near the crown), xyz
    lines[[0, -1], :, 0] = 0
    ids = np.empty((half + 1, rows + 1), int)
    ids[:, :-1] = mesh.add(lines[:, :-1])
    ids[:, -1] = neck
    mesh.grid(ids, flip=True)
    # Crown: a plain grid instead of a star of lines.
    edge, eid = lines[:, 0], ids[:, 0]
    front, side_, back = slice(0, cap_x + 1), slice(cap_x, cap_x + cap_z + 1), slice(cap_x + cap_z, half + 1)
    middle = np.linspace(edge[0], edge[-1], cap_z + 1)
    cap = coons(edge[front], edge[side_], edge[back][::-1], middle)
    flat = cap - centre
    flat /= np.linalg.norm(flat, axis=-1, keepdims=True)
    cap = np.array([[soften(d) for d in row] for row in flat])
    cap[0, :, 0] = 0
    cid = np.empty(cap.shape[:2], int)
    cid[:-1, 1:-1] = mesh.add(cap[:-1, 1:-1])
    cid[:, 0], cid[-1], cid[:, -1] = eid[front], eid[side_], eid[back][::-1]
    mesh.grid(cid, flip=False)
    return np.unique(np.concatenate([ids[:, :-1].ravel(), cid.ravel()]))


def fair(mesh: Mesh, free: np.ndarray) -> None:
    """Bend the free vertices into the smoothest sheet that meets the fixed ones (thin plate)."""
    topo = Topology(mesh.q, mesh.v)
    ids = np.array(sorted(topo.adj))
    row = {i: k for k, i in enumerate(ids)}
    n = len(ids)
    on_seam = np.abs(mesh.v[ids, 0]) < EPS
    for axis in range(3):
        rows, cols, vals = [], [], []
        for k, i in enumerate(ids):
            near = [row[j] for j in topo.adj[i]]
            # The other half is a mirror picture: neighbours off the seam count twice there.
            w = [2.0 if on_seam[k] and not on_seam[j] else 1.0 for j in near]
            if axis == 0 and on_seam[k]:
                w = [0.0] * len(near)
            rows += [k] * (len(near) + 1)
            cols += [*near, k]
            vals += [*(np.array(w) / max(sum(w), 1)), -1.0]
        lap = sp.csr_matrix((vals, (rows, cols)), (n, n))
        lap2 = (lap @ lap).tocsr()
        x = mesh.v[ids, axis].copy()
        move = free[ids] & ~(on_seam & (axis == 0))
        x[move] = spsolve(lap2[move][:, move].tocsc(), -lap2[move][:, ~move] @ x[~move])
        mesh.v[ids, axis] = x


def rotation(axis, degrees: float) -> np.ndarray:
    x, y, z = np.array(axis, float) / np.linalg.norm(axis)
    c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer([x, y, z], [x, y, z])


def between(a, b) -> np.ndarray:
    """Shortest turn that takes direction a to direction b."""
    a, b = np.array(a, float) / np.linalg.norm(a), np.array(b, float) / np.linalg.norm(b)
    axis = np.cross(a, b)
    return rotation(axis, np.degrees(np.arctan2(np.linalg.norm(axis), a @ b)))


def build(base: Base) -> dict:
    shape(base)
    joints = {n: base.joint(n) for n in (
        "l-clavicle", "l-shoulder", "l-elbow", "l-hand", "l-upper-leg", "l-knee", "l-ankle", "l-finger-3-1")}
    keep = base.v[base.body].mean(1)[:, 0] > 0
    mesh = Mesh(base.v.copy(), base.body[keep])
    skin = base.weights()

    # Head off at a clean neck loop.
    topo = Topology(mesh.q, mesh.v)
    start = nearest(mesh.v[:13380], [0, 6.38, 0.84])
    first = next(n for n in topo.adj[start] if mesh.v[n][0] > EPS)
    neck = topo.walk(start, first, lambda p: abs(mesh.v[p][0]) < EPS)
    wall, above = set(neck), next(n for n in topo.adj[start] if abs(mesh.v[n][0]) < EPS and mesh.v[n][1] > mesh.v[start][1])
    gone, todo = {above}, [above]
    while todo:
        for n in topo.adj[todo.pop()]:
            if n not in gone and n not in wall:
                gone.add(n)
                todo.append(n)
    dead = np.array([any(int(p) in gone for p in f) for f in mesh.q])
    outer = base.v[mesh.q[dead]]
    outer = np.concatenate([outer, outer[:, ::-1] * [-1, 1, 1]])
    mesh.q = mesh.q[~dead]
    head_ids = head(mesh, neck, outer)

    # Chest and navel: swap the ring topology for plain grids.
    ring = tightest(mesh, np.array([0.95, 4.26, 1.32]), 0.6)
    regrid(mesh, ring, 0.40)
    navel(mesh)
    d = lambda p, r: np.linalg.norm(mesh.v - np.array(p), axis=1) < r  # noqa: E731
    fair(mesh, d(ring, 0.64) | d([0, 2.21, 1.25], 0.42) | d([0, 0.0, 0.9], 0.75) | d([0, -0.55, 0.3], 0.5)
         | d([0, 0.15, -0.35], 0.48))

    # Rig weights for the parts that move. New vertices belong to the trunk.
    n = len(mesh.v)
    part = {}
    for name, bones in {
        "clavicle": ("clavicle.L", "shoulder01.L"),
        "arm": ("upperarm01.L", "upperarm02.L"),
        "forearm": ("lowerarm01.L", "lowerarm02.L"),
        "hand": tuple(b for b in skin if b.endswith(".L") and b.startswith(("wrist", "metacarpal", "finger"))),
        "thigh": ("upperleg01.L", "upperleg02.L"),
        "shin": ("lowerleg01.L", "lowerleg02.L"),
        "foot": tuple(b for b in skin if b.endswith(".L") and b.startswith(("foot", "toe"))),
    }.items():
        part[name] = np.concatenate([sum(skin[b] for b in bones), np.zeros(n - len(base.v))])
    part["head"] = np.zeros(n)
    part["head"][head_ids] = 1

    used = np.unique(mesh.q)
    remap = np.full(n, -1)
    remap[used] = np.arange(len(used))
    mesh.v, mesh.q = mesh.v[used], remap[mesh.q]
    part = {k: w[used] for k, w in part.items()}
    mesh.v[np.abs(mesh.v[:, 0]) < 1e-3, 0] = 0
    return {"mesh": mesh, "part": part, "joints": joints}


def navel(mesh: Mesh) -> None:
    """Swap the rings of the navel for the grid around it."""
    topo = Topology(mesh.q, mesh.v)
    five = [i for i in topo.adj if len(topo.adj[i]) == 5 and mesh.v[i][0] < 0.4 and 1.8 < mesh.v[i][1] < 2.6 and mesh.v[i][2] > 1]
    low, high = sorted(five, key=lambda i: mesh.v[i][1])

    def side(a: int, done) -> list[int]:
        paths = [topo.walk(a, n, lambda p: done(p) or len(topo.adj[p]) != 4) for n in topo.adj[a]]
        return min((p for p in paths if p and done(p[-1])), key=len)

    seam = lambda p: abs(mesh.v[p][0]) < EPS  # noqa: E731
    bottom, right, top = side(low, seam)[::-1], side(low, lambda p: p == high), side(high, seam)[::-1]
    walls = {frozenset(p) for s in (bottom, right, top) for p in zip(s, s[1:])}
    gone = set()
    for i in topo.adj:
        if seam(i) and mesh.v[bottom[0]][1] < mesh.v[i][1] < mesh.v[top[0]][1] and mesh.v[i][2] > 0.8:
            gone |= topo.faces[i]
    todo = list(gone)
    while todo:
        f = mesh.q[todo.pop()]
        for k in range(4):
            x, y = int(f[k]), int(f[(k + 1) % 4])
            if frozenset((x, y)) not in walls:
                new = (topo.faces[x] & topo.faces[y]) - gone
                gone |= new
                todo += new
    assert len(gone) < 80, len(gone)
    left = np.linspace(mesh.v[bottom[0]], mesh.v[top[0]], len(right))
    points = coons(mesh.v[bottom], mesh.v[right], mesh.v[top], left)
    mesh.q = np.delete(mesh.q, list(gone), axis=0)
    ids = np.empty(points.shape[:2], int)
    ids[:-1, 1:-1] = mesh.add(points[:-1, 1:-1])
    ids[:, 0], ids[:, -1], ids[-1] = bottom, top, right
    mesh.grid(ids, flip=False)
