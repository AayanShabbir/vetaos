"""From repo root: python3 scripts/assets/body/build.py PATH_TO_MAKEHUMAN

Requires numpy and scipy. Only reads CC0 data; no application code or rig.
"""

from pathlib import Path
import sys
import struct
import subprocess

import numpy as np
from scipy.spatial.transform import Rotation
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree

REV = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482"
FILES = [
    "3dobjs/base.obj",
    "targets/macrodetails/caucasian-male-young.target",
    "targets/macrodetails/universal-male-young-maxmuscle-averageweight.target",
]
CC0 = "This asset was explicitly released as CC0 in september 2020. The license\n# text for CC0 can be found in the root of this repository."
OUT = Path("web/public/assets/body")


def load(root):
    verts, faces = [], []
    for i, filename in enumerate(FILES):
        src = (root / "makehuman/data" / filename).read_text()
        if CC0 not in src[:500]:
            raise ValueError(f"Missing CC0 declaration: {filename}")
        for line in src.splitlines():
            if i:
                if line and line[0].isdigit():
                    k, *xyz = line.split()
                    verts[int(k)] += np.array(xyz, float)
            elif line.startswith("v "):
                verts.append(np.array(line.split()[1:], float))
            elif line.startswith("g ") and line != "g body":
                break
            elif line.startswith("f "):
                faces.append([int(s.split("/")[0]) - 1 for s in line.split()[1:]])
    ids, indices = np.unique(faces, return_inverse=True)
    p = np.array(verts)[ids]
    p[:, 1] -= p[:, 1].min()
    p *= 100 / p[:, 1].max()
    return p, indices.reshape(-1, 4)


def compact(p, f):
    used, idx = np.unique(f, return_inverse=True)
    return p[used], idx.reshape(-1, 4)


def mask(p, f):
    """Replace all facial topology with continuous lofts from the neck seam.
    Use the skull's section envelopes, pruning eye, mouth, ear and nose relief.
    """
    f = f[p[f, 1].max(1) < 86]
    edges = np.stack((f, np.roll(f, -1, 1)), -1).reshape(-1, 2)
    links = set(map(tuple, edges))
    seam = {b: a for a, b in links if (b, a) not in links}
    ring = [max(seam, key=lambda i: p[i, 2])]
    while seam[ring[-1]] != ring[0]:
        ring.append(seam[ring[-1]])
    assert len(ring) == len(seam) == 48
    t = np.arange(len(ring)) * (2 * np.pi / len(ring))
    t *= np.sign(p[ring[1], 0])
    verts = list(p)
    faces = list(f)
    for h in [
        86.4,
        87.2,
        88,
        88.7,
        89.4,
        90.2,
        91,
        92,
        93,
        94,
        95,
        96,
        97,
        98,
        98.8,
        99.4,
        99.8,
    ]:
        section = p[abs(p[:, 1] - h) < 0.65]
        width = min(4.32, np.max(abs(section[:, 0])))
        back = np.min(section[:, 2])
        front = min(8.85, np.max(section[:, 2]))
        if h < 90:
            width = np.interp(h, [86, 87, 88, 89, 90], [3.6, 3.25, 3.26, 3.4, 3.55])
            front = np.interp(h, [86, 87.2, 88, 90], [5.3, 5.5, 8.2, 8.75])
        if h >= 90:
            width = np.interp(
                h,
                [90, 92, 94, 96, 97, 98, 98.8, 99.4, 99.8],
                [3.28, 3.82, 4.04, 4.18, 4, 3.62, 2.94, 2.16, 1.23],
            )
            front = np.interp(
                h,
                [90, 92, 94, 96, 97, 98, 98.8, 99.4, 99.8],
                [8.45, 8.73, 8.54, 8.37, 8.07, 7.47, 6.67, 5.79, 4.6],
            )
            back = np.interp(
                h,
                [90, 92, 94, 96, 97, 98, 98.8, 99.4, 99.8],
                [-0.64, -1.9, -2.58, -2.46, -2.21, -1.61, -0.48, 0.62, 1.91],
            )
        # Emphasize planes of mandible and temples without features.
        c = np.cos(t)
        jaw = np.exp(-(((h - 89) / 1.8) ** 2))
        x = width * np.sin(t) * (1 - 0.23 * jaw * c)
        z = (back + front) / 2 + (front - back) / 2 * c
        y = h - 0.62 * jaw * c
        nxt = np.arange(len(ring)) + len(verts)
        verts.extend(np.column_stack((x, y, z)))
        faces.extend(np.array([ring, np.roll(ring, -1), np.roll(nxt, -1), nxt]).T)
        ring = nxt
    # Close the crown with a low-valence grid.
    n = len(ring) // 4
    order = [(j, i) for j, i in [(0, 0), (0, n), (n, n), (n, 0)]]
    grid = np.zeros((n + 1, n + 1), int)
    for k, (j, i) in enumerate(order):
        b, a = order[(k + 1) % 4]
        for l in range(n):
            grid[j + (b - j) * l // n, i + (a - i) * l // n] = ring[k * n + l]
    for j in range(1, n):
        for i in range(1, n):
            grid[j, i] = len(verts)
            x, _, z = (
                (n - i) * verts[grid[j, 0]]
                + i * verts[grid[j, n]]
                + (n - j) * verts[grid[0, i]]
                + j * verts[grid[n, i]]
            ) / (2 * n)
            verts.append([x, 100, z])
    for j in range(n):
        for i in range(n):
            faces.append(
                [grid[j, i], grid[j, i + 1], grid[j + 1, i + 1], grid[j + 1, i]]
            )
    return compact(np.array(verts), np.array(faces))


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def resurface(p, f):
    """Excise both dense radial chest patches, not just their displacement.
    The 16-edge control loops are specific to the pinned hm08 neck cut.
    """
    boundary = np.roll(np.arange(5140, 5156), -2)
    dist, mirror = cKDTree(p).query(p[boundary] * [-1, 1, 1])
    assert dist.max() < 0.05
    adjacent = {
        (a, b): i for i, row in enumerate(f) for a, b in zip(row, np.roll(row, -1))
    }
    cut = set()
    verts = list(p)
    fill = []
    for ring in (boundary, mirror[::-1]):
        stop = set(zip(ring, np.roll(ring, -1)))
        queue = [adjacent[ring[0], ring[1]]]
        while queue:
            face = queue.pop()
            if face in cut:
                continue
            cut.add(face)
            for a, b in zip(f[face], np.roll(f[face], -1)):
                if (a, b) not in stop:
                    queue.append(adjacent[b, a])
        grid = np.zeros((5, 5), int)
        grid[0, :4], grid[:4, 4], grid[4, 4:0:-1], grid[4:0:-1, 0] = ring.reshape(4, 4)
        for j in range(1, 4):
            for i in range(1, 4):
                grid[j, i] = len(verts)
                mid = (
                    (4 - i) * p[grid[j, 0]]
                    + i * p[grid[j, 4]]
                    + (4 - j) * p[grid[0, i]]
                    + j * p[grid[4, i]]
                ) / 8
                mid[2] += 0.38 * np.sin(i * np.pi / 4) * np.sin(j * np.pi / 4)
                verts.append(mid)
        for j in range(4):
            for i in range(4):
                fill.append(
                    [grid[j, i], grid[j, i + 1], grid[j + 1, i + 1], grid[j + 1, i]]
                )
    assert 100 < len(cut) < 400
    return compact(
        np.array(verts), np.vstack([np.delete(f, sorted(cut), axis=0), fill])
    )


def pose(p, f):
    # Blend rigid transforms around the shoulder and elbow in the bind pose.
    side = np.sign(p[:, 0])
    x, y, z = abs(p[:, 0]), p[:, 1], p[:, 2]
    arm = smooth((x - 8.9) / 5.5) * smooth((x + 0.75 * (80 - y) - 10) / 4)
    arm *= smooth((x - 10) / 2.3 + (y - 73) * 0.12)
    elbow = smooth(((x - 20.32) * 0.65 - (y - 69.1) * 0.74 + 3) / 6)
    v = np.column_stack((x, y, z))
    shoulder = [10.76, 80.06, 1.23]
    r = Rotation.from_euler("z", -30, degrees=True)
    a = r.apply(v - shoulder) + shoulder
    pivot = r.apply(np.array([20.32, 69.1, 1.1]) - shoulder) + shoulder
    bent = Rotation.from_euler("x", 37, degrees=True).apply(a - pivot) + pivot
    v += arm[:, None] * (a - v + elbow[:, None] * (bent - a))
    # Bring ankles under hips, leave clearance at the knees.
    v[:, 0] -= 3.25 * smooth((49 - y) / 43)
    v[:, 0] *= side
    v[:, 2] -= 1.7
    # Fair the shoulder blend and erase small surface anatomical details.
    i, j = f.ravel(), np.roll(f, -1, 1).ravel()
    adj = coo_matrix((1 / np.bincount(i)[i], (i, j)), shape=(len(v),) * 2).tocsr()
    fair = np.maximum.reduce(
        [
            0.36 * smooth((y - 71) / 4) * smooth((x - 8) / 3) * smooth((85 - y) / 4),
            0.82 * smooth((6 - x) / 3) * smooth((56 - y) / 4) * smooth((y - 44) / 4),
            0.68
            * smooth((z - 5) / 1.5)
            * smooth((3 - abs(y - 74.5)) / 2)
            * smooth((3 - abs(x - 5)) / 2),
            0.32 * smooth((y - 84) / 2),
        ]
    )
    for _ in range(6):
        v += fair[:, None] * (adj @ v - v)
    return v


def subdivide(p, f):
    """Catmull-Clark on a closed quad mesh."""
    edges = np.sort(np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2))
    e, idx, counts = np.unique(edges, axis=0, return_inverse=True, return_counts=True)
    assert np.all(counts == 2)
    idx = idx.reshape(-1, 4)
    centers = p[f].mean(1)
    mid = p[e].mean(1)
    edge_points = mid * 0.5
    np.add.at(edge_points, idx.ravel(), centers.repeat(4, 0) * 0.25)
    n = np.bincount(f.ravel())[:, None]
    moved = np.zeros_like(p)
    np.add.at(moved, f.ravel(), centers.repeat(4, 0) + 2 * mid[idx.ravel()])
    moved = (moved / n + (n - 3) * p) / n
    a = idx + len(p)
    b = np.arange(len(f))[:, None] + len(p) + len(e)
    return np.vstack([moved, edge_points, centers]), np.stack(
        (f, a, np.broadcast_to(b, f.shape), np.roll(a, 1, 1)), 2
    ).reshape(-1, 4)


def coarse(p, f):
    """Contract short closed strips, not individual triangles. Preserve quad flow."""
    for _ in range(3):
        opposite = {}
        for row in f:
            for i in range(4):
                a, b, c, d = np.roll(row, -i)
                opposite[a, b] = d, c
        used, seen = set(), set()
        mapping = np.arange(len(p))
        for edge in sorted(opposite):
            if edge in seen:
                continue
            strip = []
            while edge not in seen:
                seen.add(edge)
                strip.append(edge)
                edge = opposite[edge]
            ids = set(np.ravel(strip))
            if len(ids) != 2 * len(strip) or ids & used or len(strip) < 4:
                continue
            a, b = np.array(strip).T
            if np.max(np.linalg.norm(p[a] - p[b], axis=1)) > 1.22:
                continue
            used.update(ids)
            mapping[b] = a
            p[a] = (p[a] + p[b]) / 2
        f = mapping[f]
        p, f = compact(p, f[(np.diff(np.sort(f), axis=1) > 0).all(1)])
    return p, f


REGIONS = """neck traps_upper traps_mid rhomboids delt_front delt_side delt_rear
chest_upper chest_lower biceps triceps forearms lats erector_lower abs_upper
abs_lower obliques glute_max glute_med quads hamstrings adductors calves tibialis none""".split()


def sculpt(p):
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]

    def bump(cx, cy, sx, sy):
        return np.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2)

    # Paired rectus bellies, central furrow, pec insertions and serratus.
    relief = sum(
        0.90 * bump(1.85, h + 0.1 * x, 1.56, 1.33) for h in (62, 65.3, 68.6, 71.3)
    )
    relief += 0.78 * bump(4.8, 76, 4.2, 2.35) - 0.41 * bump(0.05, 72, 0.65, 8)
    relief -= 0.32 * bump(4.6, 72.7 + 0.05 * x, 3.9, 0.68)
    relief += sum(
        0.22 * bump(6.4, h + 0.65 * (x - 6), 1.65, 0.72) for h in (67, 69, 71)
    )
    # Vastus medialis, lateralis and rectus femoris taper separately into knee.
    relief += 0.5 * bump(4.55, 34, 1.5, 3.8) + 0.5 * bump(8.8, 40, 1.65, 6)
    relief += 0.49 * bump(6 + 0.07 * (y - 40), 41, 1.32, 6.7)
    relief += 0.73 * bump(12 - 0.21 * (y - 72), 72, 2.1, 4)
    relief += 0.52 * bump(13, 78, 2.6, 2.8) + 0.28 * bump(14, 62, 1.5, 3.2)
    back = 0.45 * bump(2.3, 66, 1.3, 8) + 0.36 * bump(6, 76, 2.6, 5)
    back += 0.41 * bump(6.4, 41, 2.5, 7) + 0.5 * bump(7.35, 21, 2.2, 4)
    p[:, 2] += relief * smooth(z / 2) - back * smooth(-z / 2)
    # Shoulder cap, brachialis, sweeping outer quads and gastrocnemius.
    p[:, 0] += np.sign(p[:, 0]) * (
        0.95 * bump(14, 79, 2.4, 3.3)
        + 0.54 * bump(15, 71, 2.8, 3.5)
        + 0.52 * bump(10, 39, 2.45, 6)
        + 0.42 * bump(10, 22, 2, 3.8)
    )
    p[:, 0] *= 1 + 0.076 * smooth((y - 60) / 17) * smooth((87 - y) / 6)
    p[:, 0] *= 1 - 0.065 * bump(8, 63, 3, 6)
    p[:, 0] *= 1 - 0.12 * np.exp(-(((y - 87.2) / 2.25) ** 2))
    p[:, 0] += np.sign(p[:, 0]) * 0.46 * bump(16, 52, 4, 10)
    p[:, 1] += 0.9 * smooth((x - 11) / 3) * smooth((63 - y) / 12)
    p[:, 2] -= 0.77 * smooth((y - 80) / 10)
    return p


def weights(p):
    """Signed bind-space masks. Smooth joins and take three largest influences."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]

    def above(v, width=1.5):
        return smooth(0.5 + v / width)

    front = above(z, 2.6)
    leg = above(50 - y, 3)
    shin = above(29 - y, 3)
    medial = above(4.1 + 0.07 * (43 - y) - x, 2) * above(y - 34, 4)
    arm = above(x - 10.25 + 0.1 * (y - 74), 1.35) * above(y - 37)
    fore = above(66 - y, 2.2)
    delt = above(y - 75.8 + 0.55 * (x - 12), 2.8)
    lateral = above(1.7 - abs(z + 0.4), 2.2)
    neck = above(y - 83.8 - 0.35 * x, 2.3)
    upper = above(y - 80 + 0.34 * x, 3)
    upper_back = above(y - 72 - 0.24 * x, 4)
    inner = above(4.1 - 0.22 * (y - 76) - x, 2)
    lumbar = above(70 - y, 4) * above(5.4 + 0.22 * (68 - y) - x, 3)
    hip = above(60 - y, 3)
    outer = above(x - 6.6 + 0.3 * (y - 54), 2) * above(y - 52, 3)
    chest = above(y - 72.6 + 0.15 * x, 1.9)
    pec = above(y - 77 + 0.16 * x, 2)
    flank = above(x - 4.3, 1.7) * above(y - 52, 5)
    top = above(y - 63.5, 2.4)
    none = np.maximum.reduce(
        [above(y - 87, 1.5), above(5.6 - y), arm * above(52.3 - y)]
    )
    trunk = (1 - arm) * (1 - leg) * (1 - neck)
    abs_mask = trunk * front * (1 - chest)
    back = trunk * (1 - front) * (1 - hip)
    w = np.stack(
        [
            neck,
            back * upper,
            back * (1 - upper) * upper_back * inner,
            back * (1 - upper) * upper_back * (1 - inner),
            arm * delt * (1 - lateral) * front,
            arm * delt * lateral,
            arm * delt * (1 - lateral) * (1 - front),
            trunk * front * chest * pec,
            trunk * front * chest * (1 - pec),
            arm * (1 - delt) * (1 - fore) * front,
            arm * (1 - delt) * (1 - fore) * (1 - front),
            arm * fore,
            back * (1 - upper) * (1 - upper_back) * (1 - lumbar),
            back * (1 - upper) * (1 - upper_back) * lumbar,
            abs_mask * (1 - flank) * top,
            abs_mask * (1 - flank) * (1 - top),
            abs_mask * flank,
            trunk * (1 - front) * hip * (1 - outer),
            trunk * (1 - front) * hip * outer,
            leg * (1 - shin) * (1 - medial) * front,
            leg * (1 - shin) * (1 - medial) * (1 - front),
            leg * (1 - shin) * medial,
            shin * (1 - front),
            shin * front,
        ],
        1,
    )
    w = np.column_stack((w * (1 - none[:, None]), none))
    ids = np.argsort(-w, axis=1, kind="stable")[:, :3]
    best = np.take_along_axis(w, ids, axis=1)
    quant = np.rint(255 * best / best.sum(1, keepdims=True)).astype(int)
    quant[:, 0] += 255 - quant.sum(1)
    assert (quant[:, 0] > 0).all() and (quant.sum(1) == 255).all()
    for side in (-1, 1):
        assert set(ids[p[:, 0] * side > 0, 0]) == set(range(len(REGIONS)))
    return np.column_stack((ids, quant)).astype("u1")


def build(root):
    if (
        subprocess.check_output(
            ["git", "-C", root, "rev-parse", "HEAD"], text=True
        ).strip()
        != REV
    ):
        raise ValueError(f"Use MakeHuman revision {REV}")
    p, f = resurface(*mask(*load(root)))
    p = pose(p, f)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (points, quads) in zip(
        ["low", "mid", "high"], [coarse(p.copy(), f), (p.copy(), f), subdivide(p, f)]
    ):
        xyz = sculpt(points)
        assert len(xyz) < 65536 and quads.max() < len(xyz)
        data = (
            struct.pack("<II", len(xyz), len(quads))
            + np.rint(xyz * 256).astype("<i2").tobytes()
            + weights(xyz).tobytes()
            + quads.astype("<u2").tobytes()
        )
        (OUT / f"{name}.bin").write_bytes(data)
        print(name, len(xyz), "vertices", len(quads), "quads", len(data), "bytes")
    url = f"https://github.com/makehumancommunity/makehuman/blob/{REV}/"
    notice = "\n".join(url + "makehuman/data/" + f for f in FILES)
    license_text = (root / "LICENSE.ASSETS.md").read_text()
    (OUT / "LICENSE").write_text(
        "MakeHuman hm08 mesh and two target files, posed, resurfaced, sculpted and weighted.\n"
        "All three source headers state:\n"
        + CC0
        + "\n"
        + notice
        + "\n"
        + url
        + "LICENSE.ASSETS.md\n\n"
        + license_text
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
