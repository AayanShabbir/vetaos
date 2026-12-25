#!/usr/bin/env python3
"""Builds web/public/assets/veta/veta.bin: Veta's head as a small mesh, blend shapes and a cloud of bits.

    git clone --depth 1 https://github.com/makehumancommunity/makehuman.git
    python3 scripts/assets/veta/build.py <clone>/makehuman/data

Needs numpy and scipy. The result is the same for the same input. See README.md for the file format.
"""
from __future__ import annotations

import json
import pathlib
import struct
import sys
import zlib

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import cKDTree

from head import SHAPES, MakeHuman, catmull_clark, vertex_normals

OUT = pathlib.Path(__file__).resolve().parents[3] / "web/public/assets/veta/veta.bin"
ORIGIN = np.array([0.0, 6.75, 0.45])
# The key light as her turned head sees it (the scene keeps it fixed in the room).
KEY = np.array([-0.60, 0.60, 0.53])
MAX_BYTES = 600_000
KIND = {"skin": 0, "lip": 1, "brow": 2, "lash": 3, "teeth": 4, "collar": 5, "cloth": 6, "scalp": 7, "lid": 8, "lowlash": 9}
GUIDE_POINTS = 24
rng = np.random.default_rng(20261)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- mesh
def build_mesh(mh: MakeHuman):
    """Head, neck and shoulders, lashes and teeth as one refined mesh with its deltas and masks."""
    neutral = mh.neutral()
    lashes = [g for g in mh.groups if "eyelashes" in g]
    parts = {
        "body": mh.quads[mh.groups["body"]],
        "lash": mh.quads[np.concatenate([mh.groups[g] for g in lashes])],
        "teeth": mh.quads[np.concatenate([mh.groups["helper-upper-teeth"], mh.groups["helper-lower-teeth"]])],
    }
    parts["body"] = parts["body"][neutral[parts["body"]][:, :, 1].min(1) > 4.72]
    shapes = [mh.shape(name) for name in SHAPES]
    lip = sum(np.linalg.norm(mh.target(f"mouth/mouth-{n}lip-volume-incr"), axis=1) for n in ("upper", "lower"))
    lip = lip / np.percentile(lip[lip > 0], 97)
    ear = sum(np.linalg.norm(mh.target(f"ears/{s}-ear-scale-incr"), axis=1) for s in "lr")
    ear = (ear > 1e-4).astype(float)
    verts, quads, extra, part = [], [], [], []
    base = 0
    for index, q in enumerate(parts.values()):
        used, local = np.unique(q, return_inverse=True)
        attrs = [d[used] for d in shapes] + [lip[used], ear[used]]
        v, q2, attrs = catmull_clark(neutral[used], local.reshape(-1, 4), attrs)
        verts.append(v)
        quads.append(q2 + base)
        extra.append(attrs)
        part.append(np.full(len(q2), index))
        base += len(v)
    joined = [np.concatenate([e[i] for e in extra]) for i in range(len(extra[0]))]
    eyes = []
    for side in "lr":
        p = neutral[np.unique(mh.quads[mh.groups[f"helper-{side}-eye"]])]
        eyes.append((*((p.min(0) + p.max(0)) / 2 - ORIGIN), float(np.ptp(p[:, :2], axis=0).mean() / 2)))
    n = len(shapes)
    return (np.concatenate(verts) - ORIGIN, np.concatenate(quads), np.concatenate(part), joined[:n],
            joined[n][:, 0], joined[n + 1][:, 0], eyes)


def collar_mesh(body: np.ndarray):
    """A high closed collar: rings that keep an even gap to her own neck, open like a cup at the top."""
    around, up = 112, 14
    theta = np.linspace(-np.pi, np.pi, around, endpoint=False)
    centre = np.array([0.0, 0.0])
    neck = body[(body[:, 1] < -0.62) & (body[:, 1] > -1.5)]
    rows = []
    for j in range(up + 3):
        t = min(j / up, 1.0)
        # The top edge is low under the chin and high at the nape.
        low = -1.40 + 0.10 * np.cos(theta)
        top = -0.80 - 0.155 * np.cos(theta) - 0.03 * np.cos(2 * theta)
        y = low + (top - low) * t
        ring = np.zeros((around, 3))
        for k, a in enumerate(theta):
            near = neck[np.abs(neck[:, 1] - max(y[k], -1.22)) < 0.07]
            c = np.array([0.0, near[:, 2].min() * 0.5 + near[:, 2].max() * 0.5])
            d = near[:, [0, 2]] - c
            ang = np.arctan2(d[:, 0], d[:, 1])
            w = np.exp(-(((ang - a + np.pi) % (2 * np.pi) - np.pi) / 0.22) ** 2)
            r = (np.linalg.norm(d, axis=1) * w).sum() / w.sum()
            r += 0.085 + 0.13 * (1 - t) ** 2.4 + 0.035 * t**3
            if j > up:  # the lip turns in
                r -= 0.022 * (j - up)
            ring[k] = (np.sin(a) * r + c[0], y[k] - 0.012 * max(0, j - up), np.cos(a) * r + c[1])
        rows.append(ring)
    grid = np.array(rows)
    for _ in range(3):
        grid = 0.5 * grid + 0.25 * (np.roll(grid, 1, 1) + np.roll(grid, -1, 1))
    quads = [[j * around + k, j * around + (k + 1) % around, (j + 1) * around + (k + 1) % around, (j + 1) * around + k]
             for j in range(len(rows) - 1) for k in range(around)]
    return grid.reshape(-1, 3), np.array(quads), centre


def triangles(quads):
    return np.stack([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]], 1).reshape(-1, 3)


def scatter(verts, tris, weight, count):
    a, b, c = (verts[tris[:, i]] for i in range(3))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) * weight
    pick = rng.choice(len(tris), count, p=area / area.sum())
    r = rng.random((count, 2))
    flip = r.sum(1) > 1
    r[flip] = 1 - r[flip]
    return pick, r


def lerp(attr, tris, tri, uv):
    t = tris[tri]
    return attr[t[:, 0]] * (1 - uv.sum(1))[:, None] + attr[t[:, 1]] * uv[:, :1] + attr[t[:, 2]] * uv[:, 1:]


# ---------------------------------------------------------------- light
def visibility(points, normals, solid, directions, cell=0.011, bias=0.016):
    """Share of `directions` from which each point is seen, from depth maps of the solid cloud."""
    out = np.zeros(len(points))
    total = np.zeros(len(points))
    lifted = points + normals * 0.012
    for d in directions:
        side = unit(np.cross(d, [0.0, 1.0, 0.0] if abs(d[1]) < 0.9 else [1.0, 0.0, 0.0]))
        frame = np.stack([side, np.cross(d, side)], 1)
        lo = (solid @ frame).min(0) - 0.05
        size = int(np.ceil(((solid @ frame).max(0) - lo).max() / cell)) + 6
        def key(p):
            ij = np.clip(((p @ frame) - lo) / cell, 0, size - 1).astype(int)
            return ij[:, 0] * size + ij[:, 1]
        depth = np.full(size * size, -np.inf)
        np.maximum.at(depth, key(solid), solid @ d)
        w = np.maximum(normals @ d, 0) + 0.02
        total += w
        out += w * (depth[key(lifted)] < lifted @ d + bias)
    return out / total


def fibonacci(n):
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    a = np.pi * (1 + 5**0.5) * i
    r = np.sqrt(1 - y * y)
    return np.stack([np.cos(a) * r, y, np.sin(a) * r], 1)


# ---------------------------------------------------------------- hair
class Scalp:
    CENTRE = np.array([0.0, 0.42, -0.12])

    def __init__(self, points):
        d = points - self.CENTRE
        self.tree = cKDTree(unit(d))
        self.radius = np.linalg.norm(d, axis=1)
        deg = np.radians([0, 12, 26, 43, 58, 74, 90, 112, 135, 160, 180])
        self.line = PchipInterpolator(deg, [0.815, 0.810, 0.765, 0.640, 0.450, 0.150, 0.080, -0.08, -0.28, -0.38, -0.40])

    def r(self, d):
        dist, idx = self.tree.query(d, k=24)
        w = 1 / (dist + 0.01)
        return (self.radius[idx] * w).sum(-1) / w.sum(-1)

    def at(self, d, lift=0.0):
        d = unit(d)
        return self.CENTRE + d * (self.r(d) + lift)[..., None]

    def hairline(self, azimuth):
        """Point on the skin where the hair starts, for an angle from the front (0) to the nape (pi)."""
        goal = self.line(np.abs(azimuth))
        el = np.full_like(azimuth, 0.3)
        for _ in range(24):
            d = np.stack([np.sin(azimuth) * np.cos(el), np.sin(el), np.cos(azimuth) * np.cos(el)], -1)
            el = np.clip(el + (goal - self.at(d)[..., 1]) * 0.8, -1.2, 1.45)
        return np.stack([np.sin(azimuth) * np.cos(el), np.sin(el), np.cos(azimuth) * np.cos(el)], -1)

    def is_hair(self, p):
        d = p - self.CENTRE
        return p[:, 1] - self.line(np.abs(np.arctan2(d[:, 0], d[:, 2])))


KNOT = unit(np.array([0.0, 0.93, -0.37]))


def hair_guides(scalp: Scalp):
    """Guide lines: swept-back hair, the coiled knot, and one loose strand on her left."""
    t = np.linspace(0, 1, GUIDE_POINTS)
    guides, kinds = [], []
    azimuth = np.linspace(-np.pi, np.pi, 176, endpoint=False)
    root = scalp.hairline(azimuth)
    for a, d in zip(azimuth, root):
        omega = np.arccos(np.clip(d @ KNOT, -1, 1))
        s = 0.94 * t
        path = (np.sin((1 - s) * omega)[:, None] * d + np.sin(s * omega)[:, None] * KNOT) / np.sin(omega)
        # Combed, not pulled straight: the sides rise first, then turn back.
        path = path + np.outer(np.sin(np.pi * t) ** 1.0, [0, 0.10 * abs(np.sin(a)), 0.07 * np.sin(a) ** 2])
        sleek = 1 - 0.62 * smooth(0.55, 1.0, abs(np.sin(a)))
        lift = 0.002 + 0.085 * sleek * smooth(0, 0.5, t) + 0.035 * smooth(0.70, 1, t)
        guides.append(scalp.at(path, lift))
        kinds.append(0)
    # The knot: a rolled coil. Filaments wind around the tube as they go around the axis.
    side = unit(np.cross(KNOT, [0, 0, 1.0]))
    fwd = np.cross(side, KNOT)
    centre = scalp.at(KNOT[None], np.array([0.225]))[0]
    for i in range(190):
        phi0 = 2 * np.pi * i / 190 + rng.normal(0, 0.03)
        start = (i * 0.381966 % 1) * 2 * np.pi
        th = start + t * (1.7 + 0.8 * rng.random()) * np.pi
        tuck = smooth(0, 0.16, t) * smooth(1, 0.84, t)  # both ends go inside the coil
        big = 0.150 + 0.012 * np.sin(3 * th)
        tube = 0.158 * (0.96 + 0.07 * rng.random()) * (1 + 0.10 * np.cos(th * 2 + 0.8)) * (0.55 + 0.45 * tuck)
        phi = phi0 + 1.15 * th
        ring = np.cos(th)[:, None] * side + np.sin(th)[:, None] * fwd
        p = centre + ring * (big + tube * np.cos(phi))[:, None] + np.outer(0.86 * tube * np.sin(phi), KNOT)
        guides.append(p)
        kinds.append(1)
    # The loose strand leaves the hairline at her left temple and hangs in one long, slow curve.
    keys = np.array([[0.21, 0.93, 0.36], [0.385, 0.835, 0.655], [0.690, 0.42, 0.60], [0.735, 0.08, 0.565], [0.70, -0.28, 0.53],
                     [0.655, -0.62, 0.52], [0.68, -0.94, 0.58], [0.735, -1.20, 0.62]])
    # The root lies under the swept hair, so the strand comes out of it instead of starting in the air.
    keys[0] = scalp.at(np.array([[0.50, 0.56, 0.36]]), np.array([0.015]))[0]
    keys[1] = scalp.at(np.array([[0.60, 0.36, 0.62]]), np.array([0.045]))[0]
    curve = PchipInterpolator(np.linspace(0, 1, len(keys)), keys)
    for i in range(18):
        a = 2 * np.pi * i / 18 * 2.4
        wide = 0.040 * smooth(0, 0.55, t) * (1 - 0.45 * smooth(0.7, 1, t)) * (0.35 + 0.65 * (i % 5) / 4)
        off = np.stack([np.cos(a + 3.4 * t) * wide, 0 * t, np.sin(a + 3.4 * t) * wide * 0.8], 1)
        stretch = 1 - 0.14 * (i % 4) / 3
        guides.append(curve(t * stretch) + off)
        kinds.append(2)
    return np.array(guides), np.array(kinds, np.uint8)


# ---------------------------------------------------------------- bits
def blue_noise(points, radius):
    """Greedy Poisson-disk thinning with a radius for each point. Order is random, so no pattern appears."""
    alive = np.ones(len(points), bool)
    keep = []
    order = rng.permutation(len(points))
    for chunk in np.array_split(order, max(1, len(order) // 40000)):
        chunk = chunk[alive[chunk]]
        if keep:
            taken = np.concatenate(keep)
            near, _ = cKDTree(points[taken]).query(points[chunk], k=1)
            chunk = chunk[near >= radius[chunk]]
        if not len(chunk):
            continue
        tree = cKDTree(points[chunk])
        hits = tree.query_ball_point(points[chunk], radius[chunk], workers=-1)
        ok = np.ones(len(chunk), bool)
        mine = []
        for i, group in enumerate(hits):
            if ok[i]:
                ok[group] = False
                mine.append(i)
        keep.append(chunk[mine])
    return np.concatenate(keep)


def ramp_noise(p):
    """Slow, smooth 0..1 field: coarse grains gather in patches instead of being sprinkled evenly."""
    q = p * 5.2
    return 0.5 + 0.5 * np.sin(q[:, 0] * 1.7 + 2.1 * np.sin(q[:, 1] * 1.3 + 0.7)) * np.cos(q[:, 1] * 2.2 + 1.6 * np.sin(q[:, 2] * 1.1))


def mosaic(points, sizes, keep):
    """Grains of several sizes on one skin. `sizes` holds a spacing per point for each level, coarse first.

    The coarse level is laid first and thinned to `keep`; each finer level fills what is left. The last fills all.
    """
    done = []  # (points index, spacing)
    for level, gap in enumerate(sizes):
        free = np.ones(len(points), bool)
        for index, spacing in done:
            tree = cKDTree(points[index])
            near, which = tree.query(points, k=min(3, len(index)), distance_upper_bound=0.06)
            which = np.minimum(which, len(index) - 1).reshape(len(points), -1)
            need = 0.5 * (spacing[which] + gap[:, None]) * 0.88
            free &= (near.reshape(len(points), -1) >= need).all(1)
        pool = np.flatnonzero(free)
        chosen = pool[blue_noise(points[pool], gap[pool] * 0.84)]
        if level < len(sizes) - 1:
            chosen = chosen[rng.random(len(chosen)) < keep[level](points[chosen])]
        if len(chosen):
            done.append((chosen, gap[chosen]))
    return np.concatenate([d[0] for d in done]), np.concatenate([d[1] for d in done])


def brow_mask(p, eye, sign):
    """0..1 inside a strong, slightly lifted brow. Coordinates are measured from the eye, outward positive."""
    x = (p[:, 0] - eye[0]) * sign
    y = p[:, 1] - eye[1]
    u = (x + 0.175) / 0.42
    line = 0.205 + 0.072 * np.sin(np.clip(u, 0, 1) * 2.35) - 0.050 * np.clip(u, 0, 1) ** 2.2
    half = 0.034 * smooth(-0.06, 0.16, u) * (1 - 0.86 * smooth(0.35, 1.02, u))
    inside = (u > -0.03) & (u < 1.02)
    return np.where(inside & (p[:, 2] > 0.2), np.clip(1.25 - np.abs(y - line) / np.maximum(half, 1e-4), 0, 1), 0)


def main():
    mh = MakeHuman(pathlib.Path(sys.argv[1]))
    verts, quads, part, deltas, lip, ear, eyes = build_mesh(mh)
    cv, cq, _ = collar_mesh(verts[: quads[part == 0].max() + 1])
    quads = np.concatenate([quads, cq + len(verts)])
    part = np.concatenate([part, np.full(len(cq), 3)])
    pad = lambda a: np.concatenate([a, np.zeros((len(cv),) + a.shape[1:])])
    deltas = [pad(d) for d in deltas]
    lip, ear = pad(lip), pad(ear)
    verts = np.concatenate([verts, cv])
    normals = vertex_normals(verts, quads)
    tris = triangles(quads)
    tpart = np.repeat(part, 2)
    body = tpart == 0
    print("mesh", len(verts), "vertices", len(quads), "quads")

    # light baked for the neutral face
    solid_t = body | (tpart == 3)
    tri, uv = scatter(verts, tris, solid_t.astype(float), 3_000_000)
    solid = lerp(verts, tris, tri, uv)
    ball = fibonacci(60000)
    solid = np.concatenate([solid] + [np.array(e[:3]) + ball * e[3] * 0.985 for e in eyes])
    ao = visibility(verts, normals, solid, fibonacci(150))
    key = unit(KEY)
    cone = unit(key + 0.11 * rng.normal(size=(56, 3)))
    lit = visibility(verts, normals, solid, cone, cell=0.009)
    for _ in range(2):  # take the grain out of the depth maps
        for field in (ao, lit):
            acc, num = np.zeros(len(verts)), np.zeros(len(verts))
            mean = field[quads].mean(1)
            for i in range(4):
                np.add.at(acc, quads[:, i], mean)
                np.add.at(num, quads[:, i], 1)
            field[:] = 0.5 * field + 0.5 * acc / np.maximum(num, 1)

    skull = body & (ear[tris].max(1) == 0) & (verts[tris][:, :, 1].mean(1) > -0.55)
    tri, uv = scatter(verts, tris, skull.astype(float), 400_000)
    scalp = Scalp(lerp(verts, tris, tri, uv))
    guides, guide_kind = hair_guides(scalp)

    centre = verts[tris].mean(1)
    eyes_a = np.array(eyes)
    coarse = coarseness(verts, ear, lip, eyes_a)
    field = dict(verts=verts, normals=normals, tris=tris, tpart=tpart, lip=lip, ear=ear, ao=ao, coarse=coarse)
    sets = {name: cover(field, scalp, eyes_a, **spec) for name, spec in SETS.items()}
    light = np.stack([ao, lit, coarse], 1)
    write(verts, quads, part, deltas, light, guides, guide_kind, sets, eyes, mh)


# Spacing in head units (a head is about 2 high). `fine` is for eyes and lips; `grains` for the open skin.
SETS = {
    # A page: 3440 px wide shows about 330 px for one unit, so the coarse grains are cubes of 10 px and more.
    "full": dict(fine=0.0050, grains=(0.0330, 0.0205, 0.0118), brow=0.0082, lash=0.0058, under=0.0140,
                 cloth=(0.0125, 0.0190), collar=2, tries=2_600_000),
    # The dock: 380 px wide shows about 145 px for one unit. Fewer and larger, so that the cubes stay visible.
    "dock": dict(fine=0.0095, grains=(0.0410, 0.0285, 0.0185), brow=0.0125, lash=0.0092, under=0.0240,
                 cloth=(0.0220, 0.0290), collar=1, tries=1_100_000),
}


def coarseness(p, ear, lip, eyes):
    """0 where she shows expression, 1 on open skin. Also tells the shader how deep the joints between grains are."""
    eye = np.minimum(*[np.linalg.norm((p - e[:3]) * [0.78, 1.18, 0.5], axis=1) for e in eyes])
    mouth = np.linalg.norm((p - [0, -0.33, 0.95]) * [0.82, 1.30, 0.4], axis=1)
    nose = np.linalg.norm((p - [0, -0.02, 1.05]) * [1.35, 0.62, 0.5], axis=1)
    out = smooth(0.165, 0.42, eye) * smooth(0.13, 0.36, mouth) * (0.30 + 0.70 * smooth(0.10, 0.30, nose))
    out = np.where(ear > 0.5, np.minimum(out, 0.22), out)
    return np.where(lip > 0.35, 0, out)


def cover(f, scalp, eyes, fine, grains, brow, lash, cloth, collar, under, tries):
    """One full set of bits for the whole figure."""
    verts, normals, tris, tpart = f["verts"], f["normals"], f["tris"], f["tpart"]
    body = tpart == 0

    def spacing(p, c, ea):
        """Spacing for each grain level at each point."""
        neck = smooth(0.62, 0.42, p[:, 2]) * smooth(-0.35, -0.6, p[:, 1])
        behind = smooth(0.15, -0.45, p[:, 2]) * (ea < 0.5)
        return [np.maximum(fine, fine + c * (g - fine)) * (1 + 0.25 * neck) + 0.010 * behind for g in grains]

    est = spacing(verts[tris].mean(1), f["coarse"][tris].mean(1), f["ear"][tris].mean(1))[-1]
    tri, uv = scatter(verts, tris, body / est**2, tries)
    uv = np.round(uv * 255) / 255
    get = lambda a: lerp(a[:, None], tris, tri, uv)[:, 0]
    p, li, ea, occ, c = lerp(verts, tris, tri, uv), get(f["lip"]), get(f["ear"]), get(f["ao"]), get(f["coarse"])
    levels = spacing(p, c, ea)

    eye = np.minimum(*[np.linalg.norm((p - e[:3]) * [0.8, 1.1, 0.6], axis=1) for e in eyes])
    kind = np.where(eye < 0.17, KIND["lid"], KIND["skin"])
    kind = np.where(li > 0.42, KIND["lip"], kind)
    hair = scalp.is_hair(p) + rng.normal(0, 0.030, len(p))
    under_hair = (hair > 0.115) & (p[:, 1] > -0.45) & (ea < 0.5)
    kind = np.where(under_hair, KIND["scalp"], kind)
    is_cloth = p[:, 1] < -1.02
    kind = np.where(is_cloth, KIND["cloth"], kind)
    cloth_gap = cloth[0] + (cloth[1] - cloth[0]) * smooth(-1.1, -1.8, p[:, 1])
    levels = [np.where(under_hair, under, np.where(is_cloth, cloth_gap, g)) for g in levels]
    # What the collar covers is never seen; deep folds inside mouth and nose neither.
    covered = (p[:, 1] < -0.98) & (p[:, 1] > -1.20) & (np.hypot(p[:, 0], p[:, 2] + 0.1) < 0.40)
    pool = np.flatnonzero(~covered & ((occ > 0.03) | is_cloth | (ea > 0.5)))
    few = lambda base, span: lambda q: base + span * ramp_noise(q)
    index, gap = mosaic(p[pool], [g[pool] for g in levels], [few(0.20, 0.45), few(0.45, 0.30)])
    index = pool[index]
    bits = [(tri[index], uv[index], kind[index], gap)]

    # Roots of the brow strands. They sit on top of the skin, so they are laid on their own.
    side = [(eyes[0], 1), (eyes[1], -1)]
    mask = np.maximum(*[brow_mask(p, e, s) for e, s in side])
    roots = np.flatnonzero(mask > 0.12 + 0.55 * rng.random(len(p)))
    roots = roots[blue_noise(p[roots], np.full(len(roots), brow))]
    bits.append((tri[roots], uv[roots], np.full(len(roots), KIND["brow"]), np.full(len(roots), brow)))

    # Lash roots: only the edge of the lash strip that touches the lid.
    t2, u2 = scatter(verts, tris, (tpart == 1).astype(float), 160_000)
    u2 = np.round(u2 * 255) / 255
    pt = lerp(verts, tris, t2, u2)
    which = (pt[:, 0] < 0).astype(int)
    out = np.linalg.norm(pt - eyes[which, :3], axis=1)
    low = pt[:, 1] < eyes[which, 1] - 0.012 - 0.02 * np.abs(pt[:, 0] - eyes[which, 0])
    for name, pick, space in (("lash", ~low, lash), ("lowlash", low, lash * 2.3)):
        # distance is measured per slice across the eye, because the strip bends
        slot = np.round((pt[:, 0] - eyes[which, 0]) / 0.012).astype(int) + 100 * which
        edge = {k: out[pick & (slot == k)].min() for k in np.unique(slot[pick])}
        root = np.flatnonzero(pick)[[out[i] < edge[slot[i]] + 0.0075 for i in np.flatnonzero(pick)]]
        root = root[blue_noise(pt[root], np.full(len(root), space))]
        bits.append((t2[root], u2[root], np.full(len(root), KIND[name]), np.full(len(root), space)))

    # Teeth, for the moments when she speaks
    t2, u2 = scatter(verts, tris, (tpart == 2).astype(float), 60_000)
    u2 = np.round(u2 * 255) / 255
    pt = lerp(verts, tris, t2, u2)
    good = np.flatnonzero((pt[:, 2] > 0.62) & (np.abs(pt[:, 0]) < 0.24))
    good = good[blue_noise(pt[good], np.full(len(good), fine * 2.2))]
    bits.append((t2[good], u2[good], np.full(len(good), KIND["teeth"]), np.full(len(good), fine * 2.2)))

    bits.append(collar_bits(tpart, collar))
    tri, uv, kind, gap = (np.concatenate([b[i] for b in bits]) for i in range(4))
    order = np.lexsort((kind, tri))
    print("set", len(tri), {name: int((kind == k).sum()) for name, k in KIND.items()})
    return tri[order], uv[order], kind[order], gap[order]


def collar_bits(tpart, per):
    """The collar is machined: bits in straight rows, with seams left open. `per` is bits along one mesh quad."""
    first = np.flatnonzero(tpart == 3)[0] // 2
    around, rows = 112, 16
    j, k, b, a = (x.ravel() for x in np.meshgrid(range(rows), range(around), range(per), range(per), indexing="ij"))
    s, r = (a + 0.5) / per, (b + 0.5) / per
    # Seam places are counted in half quads, so both sets have the same plates.
    column, row = ((k + s) * 2).astype(int), ((j + r) * 2).astype(int)
    upper = r > s  # quad (0,1,2,3): (s,r) -> the triangle that holds it
    tri = (first + j * around + k) * 2 + upper
    uv = np.where(upper[:, None], np.stack([s, r - s], 1), np.stack([s - r, r], 1))
    wide = 1 if per > 1 else 2
    seam = (column // wide == around // wide) | (row // wide == 10 // wide) | (row // wide == 25 // wide)
    seam |= (column % 28 < wide) & (row > 10) & (row < 25)
    seam |= ((column - 14) % 28 < wide) & (row < 10)
    good = ~seam
    n = int(good.sum())
    return tri[good], np.round(uv[good] * 255) / 255, np.full(n, KIND["collar"]), np.full(n, 0.0230 * 2 / per)


def write(verts, quads, part, deltas, light, guides, guide_kind, sets, eyes, mh):
    """Header (JSON), then plain little-endian planes, all inside one zlib stream."""
    planes: list[tuple[str, bytes]] = []
    quant = lambda a, lo, step: np.round((a - lo) / step).astype(np.uint16)
    lo = np.minimum(verts.min(0), guides.reshape(-1, 3).min(0)) - 0.001
    hi = np.maximum(verts.max(0), guides.reshape(-1, 3).max(0)) + 0.001
    step = (hi - lo) / 65535

    def delta16(a):  # neighbours are close: store differences, low bytes and high bytes apart
        d = np.diff(a.astype(np.int64), prepend=0).astype(np.uint16)
        return (d & 255).astype(np.uint8).tobytes() + (d >> 8).astype(np.uint8).tobytes()

    vq = quant(verts, lo, step)
    planes.append(("verts", b"".join(delta16(vq[:, i]) for i in range(3))))
    planes.append(("quads", b"".join(delta16(quads[:, i]) for i in range(4))))
    planes.append(("light", b"".join(np.diff(np.round(light[:, i] * 255).astype(int), prepend=0).astype(np.uint8).tobytes() for i in range(3))))
    scales = []
    for name, d in zip(SHAPES, deltas):
        scale = float(np.abs(d).max() / 127)
        scales.append(scale)
        ints = np.round(d / scale).astype(np.int8)
        planes.append((name, b"".join(ints[:, i].tobytes() for i in range(3))))
    gq = quant(guides, lo, step)
    planes.append(("guides", b"".join(delta16(gq[:, :, i].ravel()) for i in range(3)) + guide_kind.tobytes()))
    for name, (tri, uv, kind, gap) in sets.items():
        planes.append((f"{name}.tri", delta16(tri)))
        planes.append((f"{name}.uv", b"".join(np.round(uv[:, i] * 255).astype(np.uint8).tobytes() for i in range(2))))
        planes.append((f"{name}.kind", kind.astype(np.uint8).tobytes()))
        planes.append((f"{name}.size", np.round(gap / 0.0004).clip(1, 255).astype(np.uint8).tobytes()))
    head = {
        "version": 2, "verts": len(verts), "quads": len(quads), "sets": {n: len(b[0]) for n, b in sets.items()}, "guides": len(guides),
        "guidePoints": GUIDE_POINTS, "lo": lo.round(6).tolist(), "step": step.tolist(), "sizeStep": 0.0004,
        "solidQuads": [int((part == 0).sum()), int(np.flatnonzero(part == 3)[0])],
        "shapes": [[n, s] for n, s in zip(SHAPES, scales)],
        "eyes": [[round(float(x), 5) for x in e] for e in eyes],
        "planes": [[n, len(b)] for n, b in planes],
    }
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    raw = struct.pack("<4sI", b"VETA", len(text)) + text + b"".join(b for _, b in planes)
    packed = zlib.compress(raw, 9)
    for n, b in planes:
        print(f"  {n:8s}{len(b):9d} -> {len(zlib.compress(b, 9)):8d}")
    print("file", len(packed), "bytes, raw", len(raw))
    if len(packed) > MAX_BYTES:
        raise SystemExit(f"{len(packed)} bytes is over the limit of {MAX_BYTES}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(packed)
    print("read", len(set(mh.used)), "CC0 files")


if __name__ == "__main__":
    main()
