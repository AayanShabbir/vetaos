"""Turn the muscle map into region weights, relief and fibre coordinates."""
from __future__ import annotations

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

from landmarks import FORM
from muscles import HEADS, NONE, REGIONS
from pose import weld

VIEWS = {"F": ((0, 1), (0, 0, 1)), "B": ((0, 1), (0, 0, -1)), "L": ((2, 1), (1, 0, 0)), "M": ((2, 1), (-1, 0, 0))}
RELIEF = 0.80
SOFT = 0.055  # half width of a region border before it is blended, in dm
ALONG, ACROSS = 0.18, 0.125  # blend of a border along and across the muscle: 10 to 90 % in 2.6 times this
FURROW = 0.085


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
    if len(spots) == 1:
        return np.array(spots)
    out = []
    for p, r in zip(spots, spots[1:]):
        k = max(2, int(np.linalg.norm(r - p) / 0.06))
        out.append(p + (r - p) * np.linspace(0, 1, k, endpoint=False)[:, None])
    path = np.concatenate([*out, spots[-1][None]])
    tree = cKDTree(v[ids])
    for _ in range(3):
        path = v[ids[tree.query(path)[1]]]
        for _ in range(3):
            path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4
    return path


def tangents(path: np.ndarray) -> np.ndarray:
    t = np.gradient(path, axis=0)
    return t / (np.linalg.norm(t, axis=1, keepdims=True) + 1e-9)


class Fit:
    """What `assign` finds for every point and every head."""

    def __init__(self, points: int) -> None:
        shape = (points, len(HEADS))
        self.dist = np.full(shape, 9.0)
        self.side, self.along = np.zeros(shape), np.zeros(shape)
        self.belly = np.ones(shape)
        self.tangent = np.zeros((*shape, 3))


def assign(v, n, w) -> Fit:
    """Distance of every point to every head, where it lies beside and along the nearest line, and how full it is."""
    masks = part_masks(w)
    fit = Fit(len(v))
    skin = cKDTree(v)
    for h, (_, part, radius, _, lines) in enumerate(HEADS):
        mask = masks[part]
        for line in lines:
            path = trace(line, v, n, mask)
            tangent = tangents(path)
            share = np.linspace(0, 1, len(path))
            length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
            taper = radius * (0.62 + 0.38 * np.sin(np.pi * share) ** 0.6)
            home = n[skin.query(path)[1]]
            ids = np.flatnonzero(mask & (cKDTree(path).query(v)[0] < radius + 1.1))
            for some in np.array_split(ids, max(1, len(ids) // 4000)):
                gap = v[some][:, None] - path[None]
                # Lines on the far side of a limb do not reach through it.
                turn = np.clip(0.3 - np.einsum("id,jd->ij", n[some], home), 0, None)
                d = np.linalg.norm(gap, axis=2) - taper + 0.35 * turn
                k = d.argmin(1)
                row = np.arange(len(some))
                near = d[row, k]
                better = near < fit.dist[some, h]
                at, k, row = some[better], k[better], row[better]
                fit.dist[at, h] = near[better]
                fit.tangent[at, h] = tangent[k]
                fit.along[at, h] = length[k] + np.einsum("id,id->i", gap[row, k], tangent[k])
                fit.side[at, h] = np.einsum("id,id->i", gap[row, k], np.cross(n[at], tangent[k]))
                if part in ("A", "G"):
                    # Limb muscles are spindles: full in the middle, flat where they turn to tendon.
                    fit.belly[at, h] = 0.10 + 0.90 * np.sin(np.pi * share[k]) ** 0.8
    return fit


def ridges(points, normal, marks, v, n, w) -> np.ndarray:
    """Height of bones, tendons, hollows and veins at any points on the skin."""
    masks = part_masks(w)
    skin = cKDTree(v)
    tree = cKDTree(points)
    out = np.zeros(len(points))
    for part, width, height, line in marks:
        path = trace(line, v, n, masks[part])
        if len(path) > 1:
            k = max(2, int(np.linalg.norm(np.diff(path, axis=0), axis=1).sum() / (width * 0.5)))
            at = np.linspace(0, len(path) - 1, k)
            path = np.stack([np.interp(at, np.arange(len(path)), path[:, c]) for c in range(3)], 1)
        home = n[skin.query(path)[1]]
        ids = np.unique(np.concatenate([np.array(x, int) for x in tree.query_ball_point(path, width * 3)]))
        if not len(ids):
            continue
        # Distance to the line itself, not to its samples, so a thin ridge has no beads.
        p = points[ids]
        _, k = cKDTree(path).query(p)
        best = np.linalg.norm(p - path[k], axis=1)
        for step in (-1, 0):
            i = np.clip(k + step, 0, max(0, len(path) - 2))
            j = np.minimum(i + 1, len(path) - 1)
            d = path[j] - path[i]
            t = np.clip(((p - path[i]) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
            best = np.minimum(best, np.linalg.norm(p - path[i] - t[:, None] * d, axis=1))
        share = k / max(1, len(path) - 1)
        end = np.clip(np.minimum(share, 1 - share) / 0.12, 0, 1) if len(path) > 1 else 1.0
        same = np.clip((np.einsum("id,id->i", normal[ids], home[k]) - 0.1) / 0.4, 0, 1)
        out[ids] += height * np.exp(-((best / width) ** 2)) * (0.15 + 0.85 * end) * same
    return out


def blend_along(weight, v, pairs, tangent, along: float, across: float) -> np.ndarray:
    """Spread the region weights: far along the muscle, little across it. Both are standard deviations in dm."""
    a, b = pairs.T
    edge = v[b] - v[a]
    size = np.linalg.norm(edge, axis=1) + 1e-9
    t = tangent[a] + np.sign(np.einsum("id,id->i", tangent[a], tangent[b]))[:, None] * tangent[b]
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    cos2 = (np.einsum("id,id->i", edge, t) / size) ** 2
    reach = across**2 + (along**2 - across**2) * cos2
    count = np.bincount(pairs.ravel(), minlength=len(v))
    flow = reach / size**2 * 2 / np.sqrt(count[a] * count[b])
    n, steps = len(v), 4
    lap = sp.coo_matrix((np.concatenate([flow, flow]), (np.concatenate([a, b]), np.concatenate([b, a]))), (n, n)).tocsr()
    lap = sp.diags(np.asarray(lap.sum(1)).ravel()) - lap
    solve = splu((sp.identity(n) + lap / steps).tocsc())
    for _ in range(steps):
        weight = solve.solve(weight)
    return np.clip(weight, 0, None)


def sculpt(v, q, w):
    n = normals(v, q)
    pairs, count = neighbours(q, len(v))
    fit = assign(v, n, w)
    dist = relax_field(fit.dist, pairs, count, 8)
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
    tangent = fit.tangent[row, first]
    weight = blend_along(weight, v, pairs, tangent, ALONG, ACROSS)
    weight /= weight.sum(1, keepdims=True)

    height = np.array([h[3] for h in HEADS])
    calm = relax_field(bare, pairs, count, 40)
    # A furrow has a round floor, and it is shallow where two heads of one muscle meet.
    same = region_of[first] == region_of[second]
    full = 1 - np.exp(-((border / FURROW) ** 1.4))
    full = np.where(same, 0.35 + 0.65 * full, full)
    relief = RELIEF * height[first] * fit.belly[row, first] * full * np.clip(1 - 1.6 * calm, 0, 1)
    relief = relax_field(relief, pairs, count, 5)
    # Midline furrows: breastbone, white line of the belly, spine.
    front = np.exp(-(v[:, 0] / 0.10) ** 2) * (n[:, 2] > 0.2) * band(v[:, 1], 2.0, 5.7, 0.6)
    back = np.exp(-(v[:, 0] / 0.13) ** 2) * (n[:, 2] < -0.2) * band(v[:, 1], 1.7, 6.0, 0.5)
    relief -= 0.030 * front + 0.055 * back
    relief += relax_field(ridges(v, n, FORM, v, n, w), pairs, count, 6)
    out = v + n * relief[:, None]
    out[v[:, 0] == 0, 0] = 0
    depth = np.clip(border / 0.18, 0, 1) * (1 - bare)
    return Skin(out, weight, fit.side[row, first], fit.along[row, first], depth, first, fit.belly[row, first])


class Skin:
    def __init__(self, v, weight, side, along, depth, head, belly) -> None:
        self.v, self.weight, self.side, self.along = v, weight, side, along
        self.depth, self.head, self.belly = depth, head, belly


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
