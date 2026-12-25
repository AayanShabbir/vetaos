"""Lay triangles on a picture plane: which triangle covers each texel, and where inside it."""
from __future__ import annotations

import numpy as np


def cover(uv: np.ndarray, depth: np.ndarray, tri: np.ndarray, size: tuple[int, int]):
    """`uv` in texels (column, row). The highest `depth` wins. Returns triangle id (-1: none) and barycentrics."""
    high, wide = size
    a, b, c = uv[tri[:, 0]], uv[tri[:, 1]], uv[tri[:, 2]]
    low = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
    span = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) - low + 1
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    rows, ids, zs, bary = [], [], [], []
    need = np.maximum(span[:, 0], span[:, 1])
    need[(low[:, 0] >= wide) | (low[:, 1] >= high) | ((low + span) < 0).any(1)] = 0
    edges = [0, 3, 5, 8, 12, 20, 32, 64, 128, 256, 1024]
    for lo, hi in zip(edges, edges[1:]):
        pick = np.flatnonzero((need > lo) & (need <= hi) & (np.abs(area) > 1e-9))
        gx, gy = (g.ravel() for g in np.meshgrid(np.arange(hi + 1), np.arange(hi + 1)))
        for part in np.array_split(pick, max(1, len(pick) * len(gx) // 4_000_000)):
            if not len(part):
                continue
            x, y = low[part, 0, None] + gx, low[part, 1, None] + gy
            px, py = x + 0.5, y + 0.5
            pa, pb, pc = a[part][:, None], b[part][:, None], c[part][:, None]
            s = area[part, None]
            v = ((px - pa[..., 0]) * (pc[..., 1] - pa[..., 1]) - (py - pa[..., 1]) * (pc[..., 0] - pa[..., 0])) / s
            w = ((pb[..., 0] - pa[..., 0]) * (py - pa[..., 1]) - (pb[..., 1] - pa[..., 1]) * (px - pa[..., 0])) / s
            u = 1 - v - w
            hit = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6) & (x >= 0) & (y >= 0) & (x < wide) & (y < high)
            i, _ = np.nonzero(hit)
            t = part[i]
            k = np.stack([u[hit], v[hit], w[hit]], 1)
            rows.append(y[hit] * wide + x[hit])
            ids.append(t)
            bary.append(k)
            zs.append((k * depth[tri[t]]).sum(1))
    rows, ids, zs, bary = (np.concatenate(p) for p in (rows, ids, zs, bary))
    order = np.lexsort((ids, zs, rows))
    rows = rows[order]
    last = np.append(rows[1:] != rows[:-1], True)
    best = order[last]
    face = np.full(high * wide, -1)
    share = np.zeros((high * wide, 3))
    face[rows[last]], share[rows[last]] = ids[best], bary[best]
    return face.reshape(size), share.reshape(high, wide, 3)
