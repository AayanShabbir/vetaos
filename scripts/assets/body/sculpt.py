"""Turn the muscle map into region weights, relief and fibre coordinates."""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

from muscles import HEADS, NONE, REGIONS
from pose import weld

VIEWS = {"F": ((0, 1), (0, 0, 1)), "B": ((0, 1), (0, 0, -1)), "L": ((2, 1), (1, 0, 0)), "M": ((2, 1), (-1, 0, 0))}
RELIEF = 0.92
SOFT = 0.055  # half width of a region border, in dm


def normals(v: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Smooth normals of a half; the seam gets its mirror share."""
    n = np.zeros_like(v)
    a = np.cross(v[q[:, 2]] - v[q[:, 0]], v[q[:, 3]] - v[q[:, 1]])
    for k in range(4):
        np.add.at(n, q[:, k], a)
    n[v[:, 0] == 0, 0] = 0
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def neighbours(q: np.ndarray, n: int):
    pairs = np.unique(np.sort(np.concatenate([q[:, [k, (k + 1) % 4]] for k in range(4)]), axis=1), axis=0)
    return pairs, np.bincount(pairs.ravel(), minlength=n)


def relax_field(field: np.ndarray, pairs, count, rounds: int, amount: float = 0.5) -> np.ndarray:
    for _ in range(rounds):
        total = np.zeros_like(field)
        np.add.at(total, pairs[:, 0], field[pairs[:, 1]])
        np.add.at(total, pairs[:, 1], field[pairs[:, 0]])
        mean = total / count.reshape(-1, *[1] * (field.ndim - 1))
        field = field + (mean - field) * amount
    return field


def part_masks(w: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    arm = w["arm"] + w["forearm"] + w["hand"]
    leg = w["thigh"] + w["shin"] + w["foot"]
    return {"A": arm > 0.35, "T": (arm < 0.75) & (leg < 0.6), "G": leg > 0.25, "TG": arm < 0.2}


def trace(line, v, n, mask) -> np.ndarray:
    """A line of the map laid on the skin, sampled every few millimetres."""
    ids = np.flatnonzero(mask)
    spots = []
    for view, a, b in line:
        axes, face = VIEWS[view]
        d = np.hypot(v[ids, axes[0]] - a, v[ids, axes[1]] - b)
        facing = n[ids] @ np.array(face) > 0.12
        best = np.where(facing, d, 9)
        if best.min() > 0.3:
            raise SystemExit(f"map point {view} {a} {b} is {best.min():.2f} off the skin")
        spots.append(v[ids[np.argmin(best)]])
    out = []
    for p, r in zip(spots, spots[1:]):
        k = max(2, int(np.linalg.norm(r - p) / 0.06))
        out.append(p + (r - p) * np.linspace(0, 1, k, endpoint=False)[:, None])
    path = np.concatenate([*out, spots[-1][None]])
    path = v[ids[cKDTree(v[ids]).query(path)[1]]]
    for _ in range(3):
        path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4
    return path


def assign(v, n, w):
    """Distance of every point to every head, its side offset from the nearest line, and the part it is on."""
    masks = part_masks(w)
    dist = np.full((len(v), len(HEADS)), 9.0)
    side = np.zeros((len(v), len(HEADS)))
    belly = np.ones((len(v), len(HEADS)))
    for h, (_, part, radius, _, lines) in enumerate(HEADS):
        mask = masks[part]
        ids = np.flatnonzero(mask)
        for line in lines:
            path = trace(line, v, n, mask)
            tangent = np.gradient(path, axis=0)
            tangent /= np.linalg.norm(tangent, axis=1, keepdims=True) + 1e-9
            along = np.linspace(0, 1, len(path))
            taper = radius * (0.62 + 0.38 * np.sin(np.pi * along) ** 0.6)
            home = n[cKDTree(v).query(path)[1]]
            for part_ids in np.array_split(ids, max(1, len(ids) // 4000)):
                gap = v[part_ids][:, None] - path[None]
                # Lines on the far side of a limb do not reach through it.
                turn = np.clip(0.3 - np.einsum("id,jd->ij", n[part_ids], home), 0, None)
                d = np.linalg.norm(gap, axis=2) - taper + 0.35 * turn
                k = d.argmin(1)
                row = np.arange(len(part_ids))
                near = d[row, k]
                better = near < dist[part_ids, h]
                cross = np.cross(n[part_ids], tangent[k])
                dist[part_ids[better], h] = near[better]
                if part in ("A", "G"):
                    # Limb muscles are spindles: full in the middle, flat where they turn to tendon.
                    belly[part_ids[better], h] = (0.12 + 0.88 * np.sin(np.pi * along[k]) ** 0.7)[better]
                side[part_ids[better], h] = np.einsum("id,id->i", gap[row, k], cross)[better]
    return dist, side, belly


def sculpt(v, q, w):
    n = normals(v, q)
    pairs, count = neighbours(q, len(v))
    dist, side, belly = assign(v, n, w)
    dist = relax_field(dist, pairs, count, 2)
    order = np.argsort(dist, axis=1)
    row = np.arange(len(v))
    first, second = order[:, 0], order[:, 1]
    border = np.clip((dist[row, second] - dist[row, first]) / 2, 0, None)

    region_of = np.array([REGIONS.index(h[0]) for h in HEADS])
    near = np.exp(-(dist - dist.min(1, keepdims=True)) / SOFT)
    weight = np.zeros((len(v), len(REGIONS) + 1))
    for h, r in enumerate(region_of):
        weight[:, r] += near[:, h]
    bare = np.clip(np.maximum.reduce([
        np.clip((w["hand"] - 0.35) / 0.4, 0, 1), np.clip((w["foot"] - 0.35) / 0.4, 0, 1), head_mask(v, w)]), 0, 1)
    weight /= weight.sum(1, keepdims=True)
    weight *= 1 - bare[:, None]
    weight[:, NONE] += bare

    weight = relax_field(weight, pairs, count, 4)  # borders as smooth curves, not stairs of quads

    height = np.array([h[3] for h in HEADS])
    calm = relax_field(bare, pairs, count, 40)
    relief = RELIEF * height[first] * belly[row, first] * (1 - np.exp(-border / 0.075)) * np.clip(1 - 1.6 * calm, 0, 1)
    relief = relax_field(relief, pairs, count, 2)
    # Midline furrows: breastbone, white line of the belly, spine.
    front = np.exp(-(v[:, 0] / 0.085) ** 2) * (n[:, 2] > 0.2) * band(v[:, 1], 2.0, 5.7, 0.6)
    back = np.exp(-(v[:, 0] / 0.11) ** 2) * (n[:, 2] < -0.2) * band(v[:, 1], 1.7, 6.3)
    relief -= 0.035 * front + 0.055 * back
    out = v + n * relief[:, None]
    out[v[:, 0] == 0, 0] = 0
    fibre = side[row, first]
    depth = np.clip(border / 0.18, 0, 1) * (1 - bare)
    return out, weight, fibre, depth


def head_mask(v, w):
    return np.clip(w["head"] * 1.2, 0, 1)


def band(y, lo, hi, soft=0.25):
    s = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))  # noqa: E731
    return s((y - lo) / soft) * s((hi - y) / soft)


def occlusion(v, q, n, rays: int = 160) -> np.ndarray:
    """Share of the sky each point sees. Depth pictures from many directions; no ray tracer needed."""
    points, _ = weld(v, q)
    k = np.arange(rays) + 0.5
    phi, theta = np.arccos(1 - 2 * k / rays), np.pi * (1 + 5**0.5) * k
    dirs = np.stack([np.sin(phi) * np.cos(theta), np.cos(phi), np.sin(phi) * np.sin(theta)], 1)
    seen, total = np.zeros(len(v)), np.zeros(len(v))
    cell = 0.11
    for d in dirs:
        a = np.cross(d, [0, 1, 0] if abs(d[1]) < 0.9 else [1, 0, 0])
        a /= np.linalg.norm(a)
        b = np.cross(d, a)
        uv = np.stack([points @ a, points @ b], 1)
        low = uv.min(0)
        ij = ((uv - low) / cell).astype(int)
        size = ij.max(0) + 1
        depth = np.full(size[0] * size[1], -1e9)
        flat = ij[:, 0] * size[1] + ij[:, 1]
        z = points @ d
        np.maximum.at(depth, flat, z)
        cos = n @ d
        up = cos > 0.05
        clear = z[: len(v)] > depth[flat[: len(v)]] - 0.16
        seen += up * cos * clear
        total += up * cos
    return seen / np.maximum(total, 1e-6)
