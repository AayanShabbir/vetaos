"""Relief too fine for the mesh: tendons, veins and muscle grain as one grey picture of height.

The body has no UV layout. Six flat views of the left half lie side by side in the picture instead, and the shader
mixes them by where the skin faces. The arm has its own side views, because it hangs in front of the trunk.
"""
from __future__ import annotations

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

import sculpt as sc
from landmarks import FINE
from raster import cover

DENSITY = 128  # texels for one dm
SPAN = 0.032  # height in dm between middle grey and white
PAD = 6
GRAIN = ((0.0030, 0.10, 1.7), (0.0026, 0.048, 1.5), (0.0014, 0.025, 1.3))  # height, width and length of the strands in dm
# name: axes, depth axis and sign, which part, low corner and high corner in dm
CHARTS = {
    "front": ((0, 1), (2, 1), None, (0.0, -8.3), (3.1, 8.95)),
    "back": ((0, 1), (2, -1), None, (0.0, -8.3), (3.1, 8.95)),
    "trunk_out": ((2, 1), (0, 1), False, (-1.25, -8.3), (2.35, 8.95)),
    "leg_in": ((2, 1), (0, -1), False, (-0.95, -8.3), (2.35, 0.75)),
    "arm_out": ((2, 1), (0, 1), True, (-0.65, -1.5), (1.75, 6.3)),
    "arm_in": ((2, 1), (0, -1), True, (-0.65, -1.5), (1.75, 6.3)),
}


def layout():
    size = {k: [int(np.ceil((hi - lo) * DENSITY)) + 2 * PAD for lo, hi in zip(c[3], c[4])] for k, c in CHARTS.items()}
    x1 = size["front"][0]
    x2 = x1 + size["back"][0]
    x3 = x2 + size["trunk_out"][0]
    y = size["leg_in"][1]
    at = {"front": (0, 0), "back": (x1, 0), "trunk_out": (x2, 0), "leg_in": (x3, 0), "arm_out": (x3, y),
          "arm_in": (x3 + size["arm_out"][0], y)}
    wide = max(at[k][0] + size[k][0] for k in at)
    high = max(at[k][1] + size[k][1] for k in at)
    return at, size, (wide + (-wide % 4), high + (-high % 4))


def noise(rng, x, y):
    """Smooth value noise over a wrapped table, 0 on average."""
    table = rng.standard_normal((256, 256))
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    f, g = x - i, y - j
    f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    t = lambda a, b: table[a % 256, b % 256]  # noqa: E731
    return ((t(i, j) * (1 - f) + t(i + 1, j) * f) * (1 - g) + (t(i, j + 1) * (1 - f) + t(i + 1, j + 1) * f) * g)


def calm_grain(skin: sc.Skin, q, bare) -> np.ndarray:
    """How strong the grain may be: full on the belly of a muscle, none at borders and where fibre lines meet."""
    pairs, count = sc.neighbours(q, len(skin.v))
    a, b = pairs.T
    length = np.linalg.norm(skin.v[a] - skin.v[b], axis=1)
    jump = (np.abs(skin.side[a] - skin.side[b]) > 1.6 * length + 0.01) | (skin.head[a] != skin.head[b])
    torn = np.zeros(len(skin.v))
    np.maximum.at(torn, pairs[jump].ravel(), 1)
    for _ in range(3):
        np.maximum.at(torn, a, torn[b] * 0.75)
        np.maximum.at(torn, b, torn[a] * 0.75)
    torn = sc.relax_field(torn, pairs, count, 3)
    return np.clip(1 - 1.5 * torn, 0, 1) * np.clip(skin.belly * 1.2, 0, 1) * (1 - bare)


def bake(skin: sc.Skin, q, normal, base_v, base_n, part, bare, path) -> dict:
    tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    arm = (part["arm"] + part["forearm"] + part["hand"]) > 0.5
    amount = calm_grain(skin, q, bare)
    at, size, (wide, high) = layout()
    out = np.full((high, wide), 0.0)
    charts = {}
    for name, (axes, (deep, sign), side, low, top) in CHARTS.items():
        w, h = size[name]
        uv = np.stack([(skin.v[:, axes[0]] - low[0]) * DENSITY + PAD, (top[1] - skin.v[:, axes[1]]) * DENSITY + PAD], 1)
        mine = np.ones(len(tri), bool) if side is None else (arm[tri].any(1) if side else ~arm[tri].all(1))
        mine &= normal[tri][:, :, deep].max(1) * sign > 0.02
        some = tri[mine]
        face, share = cover(uv, skin.v[:, deep] * sign, some, (h, w))
        hit = face >= 0
        ids, k = some[face[hit]], share[hit]
        mix = lambda field: np.einsum("ij,ij...->i...", k, field[ids])  # noqa: E731
        # Marks were drawn on the unsculpted skin, so they are looked up there.
        point, facing = mix(base_v), mix(base_n)
        facing /= np.linalg.norm(facing, axis=1, keepdims=True)
        height = sc.ridges(point, facing, FINE, base_v, base_n, part)
        rng = np.random.default_rng(11)
        major = skin.head[ids[np.arange(len(ids)), k.argmax(1)]] * 17.3
        s, t = mix(skin.side), mix(skin.along)
        grain = sum(a * noise(rng, s / wide_ + major, t / long) for a, wide_, long in GRAIN)
        height += grain * mix(amount)
        tile = np.zeros((h, w))
        tile[hit] = height
        # Past the edge the last height goes on for a few texels, so no mip level mixes in bare ground.
        gap, near = distance_transform_edt(~hit, return_indices=True)
        tile = gaussian_filter(tile[tuple(near)] * np.clip(2 - gap / 12, 0, 1), 0.7)
        x, y = at[name]
        out[y : y + h, x : x + w] = tile
        charts[name] = [x + PAD - low[0] * DENSITY, y + PAD + top[1] * DENSITY]
    grey = np.round(np.clip(0.5 + out / SPAN / 2, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(grey).convert("RGB").save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return {"file": path.name, "width": wide, "height": high, "density": DENSITY, "span": SPAN,
            "charts": {k: [round(float(c), 2) for c in v] for k, v in charts.items()}}
