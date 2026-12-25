#!/usr/bin/env python3
"""Build web/public/assets/body from the CC0 MakeHuman base mesh.

    git clone --depth 1 https://github.com/makehumancommunity/makehuman.git
    python3 scripts/assets/body/build_body.py makehuman/makehuman/data

Needs numpy, scipy and Pillow. The result is the same on every run. See README.md for the file format.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

import cage
import pose
import relief_map
import sculpt as sc
from makehuman import Base
from muscles import NONE, REGIONS

OUT = Path(__file__).resolve().parents[3] / "web/public/assets/body"
LEAN = 0.9  # how far drawn normals exaggerate the relief
REACH = 10.0  # dm, the value of a full int16
VERTEX = np.dtype([
    ("position", "<i2", 3), ("fibre", "<i2"), ("normal", "<i2", 2),
    ("kind", "u1"), ("light", "u1"), ("depth", "u1"), ("cavity", "u1"), ("region", "u1", 4), ("weight", "u1", 4),
])
VIEW = {"front": (0, 0, 1), "side": (1, 0, 0), "back": (0, 0, -1)}


def octahedral(n: np.ndarray) -> np.ndarray:
    n = n / np.abs(n).sum(1, keepdims=True)
    flip = (1 - np.abs(n[:, [1, 0]])) * np.where(n[:, :2] >= 0, 1, -1)
    return np.where(n[:, 2:] >= 0, n[:, :2], flip)


def pack(points, normal, fibre, kind, light, depth, cavity, weight) -> np.ndarray:
    out = np.zeros(len(points), VERTEX)
    out["position"] = np.round(points / REACH * 32767)
    out["fibre"] = np.round(np.clip(fibre / 2, -1, 1) * 32767)
    out["normal"] = np.round(octahedral(normal) * 32767)
    out["kind"] = kind
    for name, value in (("light", light), ("depth", depth), ("cavity", cavity)):
        out[name] = np.round(np.clip(value, 0, 1) * 255)
    top = np.argsort(-weight, axis=1)[:, :4]
    share = np.take_along_axis(weight, top, 1)
    share /= share.sum(1, keepdims=True)
    share = np.round(share * 255)
    share[:, 0] += 255 - share.sum(1)
    share[share < 1] = 0
    out["region"], out["weight"] = np.where(share > 0, top, NONE), share
    return out


def scatter(v, q, values, spacing: float) -> np.ndarray:
    """Even dots on the skin. `values` is any per-vertex table; it is carried to the dots."""
    rng = np.random.default_rng(7)
    tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    area = np.linalg.norm(np.cross(v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]]), axis=1)
    pick = rng.choice(len(tri), 90000, p=area / area.sum())
    a, b = rng.random((2, len(pick)))
    flip = a + b > 1
    a[flip], b[flip] = 1 - a[flip], 1 - b[flip]
    bary = np.stack([1 - a - b, a, b], 1)
    table = np.einsum("ij,ijk->ik", bary, values[tri[pick]])
    points = table[:, :3]
    near = cKDTree(points).query_ball_point(points, spacing)
    alive = np.ones(len(points), bool)
    chosen = []
    for i in range(len(points)):
        if alive[i]:
            chosen.append(i)
            alive[near[i]] = False
    return table[chosen]


def main() -> None:
    base = Base(Path(sys.argv[1]))
    body = pose.relax(cage.build(base))
    mesh, names = body["mesh"], list(body["part"])
    table = np.stack([body["part"][k] for k in names], 1)
    q0 = mesh.q
    n0 = len(mesh.v)
    v1, q1, t1 = pose.subdivide(mesh.v, q0, table)
    v2, q2, t2 = pose.subdivide(v1, q1, t1)
    part = dict(zip(names, t2.T))
    made = sc.sculpt(v2, q2, part)
    skin, weight, fibre, depth = made.v, made.weight, made.side, made.depth
    n1 = len(v1)

    # Hands and feet are already dense: they stop one level earlier.
    coarse = (body["part"]["hand"][q0].mean(1) > 0.5) | (body["part"]["foot"][q0].mean(1) > 0.5)
    fine_q2 = q2[np.repeat(~coarse, 16)]
    q1_fine, q1_coarse = q1[np.repeat(~coarse, 4)], q1[np.repeat(coarse, 4)]
    q0_fine, q0_coarse = q0[~coarse], q0[coarse]
    # Where the two levels meet, the extra points go on the straight edge, so there is no gap.
    rim = np.intersect1d(q1_fine, q1_coarse)
    pairs, _ = sc.neighbours(q2, len(v2))
    touch = pairs[np.isin(pairs[:, 0], rim) & (pairs[:, 1] >= n1)]
    new, ends = np.unique(touch[:, 1], return_counts=True)
    touch = touch[np.argsort(touch[:, 1], kind="stable")]
    start = np.cumsum(ends) - ends
    two = ends == 2
    skin[new[two]] = (skin[touch[start[two], 0]] + skin[touch[start[two] + 1, 0]]) / 2

    normal = sc.normals(skin, q2)
    light = sc.occlusion(skin, q2, normal)
    npairs, count = sc.neighbours(q2, len(v2))
    light = sc.relax_field(light, npairs, count, 3)
    mean = sc.relax_field(skin, npairs, count, 3, 0.7)
    cavity = np.clip(0.5 + ((skin - mean) * normal).sum(1) / 0.05, 0, 1)
    cavity = sc.relax_field(cavity, npairs, count, 1)

    arm = part["arm"] + part["forearm"] + part["hand"] > 0.5
    OUT.mkdir(parents=True, exist_ok=True)
    relief = relief_map.bake(made, q2, normal, v2, sc.normals(v2, q2), part, weight[:, NONE], OUT / "body-relief.webp")

    f0, e0 = n0 + np.arange(len(q0)), np.arange(n0 + len(q0), n1)
    kind = np.zeros(len(v2), int)
    kind[e0], kind[f0] = 1, 2
    f1 = np.arange(n1, n1 + len(q1))
    kind[f1] = 5
    kind[n1 + len(q1):] = 4
    # An edge point on a line of the cage lies between a corner (0) and a cage edge point (1).
    a, b = npairs.T
    low, high = np.minimum(a, b), np.maximum(a, b)
    on_cage = np.zeros((len(v2), 2), bool)
    is_edge = high >= n1 + len(q1)
    for k in (0, 1):
        hit = is_edge & (kind[low] == k)
        on_cage[high[hit], k] = True
    kind[on_cage.all(1) & (np.arange(len(v2)) >= n1 + len(q1))] = 3

    fine_v, coarse_v = np.unique(fine_q2), np.unique(q1_coarse)
    order, code = [], []
    for ids in (np.arange(n0), f0, e0):
        for used, extra in ((fine_v, 0), (coarse_v, 8)):
            mine = np.intersect1d(ids, used)
            order.append(mine)
            code.append(np.full(len(mine), extra))
    order.append(fine_v[fine_v >= n1])
    code.append(np.zeros(len(order[-1]), int))
    steps = np.cumsum([sum(len(x) for x in order[:4]), sum(len(x) for x in order[4:6]), len(order[6])])
    order, code = np.concatenate(order), np.concatenate(code)
    place = np.full((2, len(v2)), -1)
    for level, extra in enumerate((0, 8)):
        rows = np.flatnonzero(code == extra)
        place[level, order[rows]] = rows

    # Light reads small forms by their normals. These lean a little farther than the mesh does, so ribs and
    # tendons show at the size of a screen.
    calm = sc.relax_field(normal, npairs, count, 60)
    lean = normal + LEAN * (normal - calm)
    lean[skin[:, 0] == 0, 0] = 0
    lean /= np.linalg.norm(lean, axis=1, keepdims=True)

    data = pack(skin[order], lean[order], fibre[order], kind[order] + code + 16 * arm[order], light[order], depth[order],
                cavity[order], weight[order])
    split = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])  # noqa: E731
    fan = lambda q, f: np.concatenate([np.stack([q[:, k], q[:, (k + 1) % 4], f], 1) for k in range(4)])  # noqa: E731
    index = [
        np.concatenate([fan(place[0][q0_fine], place[0][f0[~coarse]]), fan(place[1][q0_coarse], place[1][f0[coarse]])]),
        split(np.concatenate([place[0][q1_fine], place[1][q1_coarse]])),
        split(np.concatenate([place[0][fine_q2], place[1][q1_coarse]])),
    ]
    for tri, top in zip(index, steps):
        assert tri.min() >= 0 and tri.max() < top <= 65535

    values = np.concatenate([skin, normal, light[:, None], weight], 1)
    dots = scatter(skin, q2, values, 0.165)
    dots = dots[dots[:, 7 + NONE] < 0.5]
    dn = dots[:, 3:6] / np.linalg.norm(dots[:, 3:6], axis=1, keepdims=True)
    zero = np.zeros(len(dots))
    dot_data = pack(dots[:, :3], dn, zero, zero, dots[:, 6], zero, zero, dots[:, 7:])

    check(data, index[2])
    anchors = {name: anchor(skin, normal, weight[:, r], depth) for r, name in enumerate(REGIONS)}
    starts = [0, steps[0], steps[1]]
    files = []
    for name, start, end, tri, extra in zip(("low", "mid", "high"), starts, steps, index, (dot_data, None, None)):
        blob = data[start:end].tobytes()
        entry = {"file": f"body-{name}.bin", "first": int(start), "vertices": int(end - start), "indices": int(tri.size), "dots": 0}
        if extra is not None:
            blob += extra.tobytes()
            entry["dots"] = len(extra)
        blob += tri.astype("<u2").tobytes()
        (OUT / entry["file"]).write_bytes(blob)
        entry["bytes"] = len(blob)
        files.append(entry)
    ground = float(skin[:, 1].min())
    head = {
        "format": 2, "reach": REACH, "stride": VERTEX.itemsize, "ground": round(ground, 4), "top": round(float(skin[:, 1].max()), 4),
        "regions": [*REGIONS, "none"], "levels": files, "relief": relief, "anchors": anchors,
    }
    (OUT / "body.json").write_text(json.dumps(head, indent=1) + "\n")
    print(json.dumps({"levels": files, "bytes": sum(f["bytes"] for f in files) + (OUT / relief["file"]).stat().st_size, "height_dm": round(head["top"] - ground, 2)}, indent=1))


def anchor(skin, normal, w, depth) -> dict:
    """A good place on the left side to point a label at, and the view that shows it."""
    solid = w > 0.6
    score = {k: (w * solid * np.clip(normal @ np.array(d), 0, 1) ** 2).sum() for k, d in VIEW.items()}
    view = max(score, key=score.get)
    middle = (skin[solid] * w[solid, None]).sum(0) / w[solid].sum()
    facing = normal @ np.array(VIEW[view])
    cost = np.linalg.norm(skin - middle, axis=1) - 0.35 * depth - 0.5 * facing + np.where(solid, 0, 9)
    i = int(np.argmin(cost))
    return {"at": skin[i].round(3).tolist(), "normal": normal[i].round(3).tolist(), "view": view}


def check(data: np.ndarray, tri: np.ndarray) -> None:
    """Every point has a region or an explicit none, and every region is there on the half (so on both sides)."""
    assert (data["weight"].sum(1) == 255).all(), "a point without a region"
    for r, name in enumerate(REGIONS):
        got = ((data["region"] == r) * data["weight"].astype(int)).sum(1)
        assert (got > 127).sum() > 40, f"{name} has too few points"
    bare = ((data["region"] == NONE) * data["weight"].astype(int)).sum(1) > 127
    y, x = data["position"][:, 1] / 32767 * REACH, data["position"][:, 0] / 32767 * REACH
    stray = bare & ~((y > 6) | (y < -6.7) | ((x > 1.95) & (y < 1.2)))
    assert not stray.any(), f"none outside head, hands and feet: {x[stray][:5]} {y[stray][:5]}"
    p = data["position"].astype(float)
    assert (np.linalg.norm(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), axis=1) > 0).mean() > 0.999


if __name__ == "__main__":
    main()
