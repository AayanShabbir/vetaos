"""python3 scripts/assets/veta/bake.py path/to/makehuman-checkout

Needs NumPy and SciPy. Input revision and license travel with the output.
No original mesh, UV map, rig or texture is needed by the browser.
"""
from pathlib import Path
from sys import argv

import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import maximum_filter

OUTPUT = Path(__file__).resolve().parents[3] / "web/public/assets/veta"
REV = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482"
WEIGHTS = {
    "macrodetails/african-female-young": .24,
    "macrodetails/asian-female-young": .29,
    "macrodetails/caucasian-female-young": .47,
    "head/head-diamond": .23,
    "head/head-age-incr": .12,
    "chin/chin-width-decr": .18,
    "mouth/mouth-upperlip-volume-incr": .28,
    "mouth/mouth-lowerlip-volume-incr": .18,
    "mouth/mouth-angles-up": .13,
    "eyebrows/eyebrows-trans-forward": .22,
    "cheek/l-cheek-bones-incr": .57,
    "cheek/r-cheek-bones-incr": .52,
    "eyes/l-eye-corner2-up": .18,
    "eyes/r-eye-corner2-up": .15,
}


def mesh(root):
    folder = root / "makehuman/data"

    def licensed(path):
        data = (folder / path).read_text()
        if "This asset was explicitly released as CC0" not in data[:300]:
            raise ValueError(f"Not explicitly CC0: {path}")
        return data

    vertices, groups = [], {}
    for line in licensed("3dobjs/base.obj").splitlines():
        if line.startswith("v "):
            vertices.append(line.split()[1:])
        if line.startswith("g "):
            group = groups.setdefault(line.split()[1], [])
        if line.startswith("f "):
            group.append([int(i.split("/")[0])-1 for i in line.split()[1:]])
    v = np.array(vertices, dtype=float)
    for name, weight in WEIGHTS.items():
        target = licensed("targets/" + name + ".target")
        d = np.loadtxt(target.splitlines())
        v[d[:, 0].astype(int)] += d[:, 1:] * weight
    eyes = v[np.unique(groups["joint-l-eye"])].mean(axis=0)
    v -= [0, eyes[1], eyes[2]]
    v *= 32 / eyes[0]
    return v, np.array(groups["body"])


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-8)


def subdivide(v, f):
    """Catmull-Clark on the original quad topology, before cutting the bust."""
    a, b = f.ravel(), np.roll(f, -1, axis=1).ravel()
    edges, idx = np.unique(np.sort(np.stack([a, b], 1)), axis=0, return_inverse=True)
    idx = idx.ravel()
    center = v[f].mean(1)
    middle = v[edges].sum(1)
    np.add.at(middle, idx, center.repeat(4, 0))
    count = np.bincount(a, minlength=len(v))[:, None].clip(1)
    shift = np.zeros_like(v)
    np.add.at(shift, a, center.repeat(4, 0) + v[b] - 2*v[a])
    points = np.vstack([v + shift / count**2, middle / 4, center])
    e = idx.reshape(-1, 4) + len(v)
    return points, np.stack([a, e.ravel(), np.arange(len(f)).repeat(4)
                             + len(v)+len(edges), np.roll(e, 1, axis=1).ravel()], 1)


def ramp(x):
    t = np.clip(x, 0, 1)
    return t*t*(3-2*t)


def fields(p):
    """Compact-support sculpt brushes in eye-centred millimetres.

    Upper and lower face never share support: store six shapes in three
    channels. Wide and round use opposing displacements of the lip pad.
    """
    x, y, z = p.T
    a = abs(x)
    t = (a-31)/15
    lid = (1-t*t).clip(0)**.7
    mid = -1.1 + 1.25*t
    front = ramp((z-3)/9)
    blink = lid * front * ramp((16-abs(y-mid))/10)
    brow_line = 17 + 5*np.exp(-((a-39)/12)**2) - .03*(a-27)**2/2 + x*.022
    brow = ramp((28-abs(a-31))/12)*np.exp(-((y-brow_line)/11)**2)*front
    seam = -68.5 + 1.3*ramp(a/20)
    lip = ramp((37-a)/17)*ramp((24-abs(y-seam))/15)*front
    jaw = ramp((seam-y+.65)/1.4)*ramp((z+66)/74)*ramp((y+130)/20)
    smile = np.exp(-((a-21)/10)**2-((y-seam)/9)**2)*front
    wide = lip * ramp(a/17)
    rounded = lip
    # Low-pass the values before quantization; scale signs are applied by the rig.
    shapes = np.stack([blink+jaw, brow+smile, wide, rounded], 1)
    return shapes, brow_line, mid, lid, seam


def sample(v, f, rng, count):
    for _ in range(2):
        v, f = subdivide(v, f)
    tri = np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    a, b, c = v[tri].transpose(1, 0, 2)
    normal = np.cross(b-a, c-a)
    n = np.zeros_like(v)
    np.add.at(n, tri.ravel(), unit(normal).repeat(3, 0))
    n = unit(n)
    x, y, z = ((a+b+c)/3).T
    eye = np.exp(-((abs(x)-31)/22)**4-((y-5)/18)**4)
    mouth = np.exp(-(x/25)**4-((y+66)/13)**4)
    nose = np.exp(-(x/16)**4-((y+36)/18)**4)
    detail = np.maximum.reduce([eye, mouth, nose]) * ramp((z-5)/9)
    pitch = .99 - .44*detail + 1.6*ramp((-z+8)/65) + 1.7*ramp((y-51)/56)
    pitch += 1.9*ramp((-y-107)/37)
    area = np.linalg.norm(normal, axis=1)/2
    facing = unit(normal)[:, 2]
    # Discard the inner mouth, socket lining and hidden side of the neck.
    keep = (y > -155) & (z > -127) & (facing > -.43) & (abs(x)<100)
    keep &= ~((abs(x)<28) & (abs(y+68)<21) & (z < 26-.37*abs(x)))
    keep &= ~((abs(abs(x)-31)<16) & (abs(y)<10) & (z<10))
    weight = area * keep / pitch**2
    sel = rng.choice(len(tri), count, p=weight/weight.sum())
    radius = pitch[sel] * np.sqrt(weight.sum()/count)
    bary = rng.exponential(size=(count, 3))
    bary /= bary.sum(1, keepdims=True)
    p = (v[tri[sel]]*bary[:, :, None]).sum(1)
    normals = unit((n[tri[sel]]*bary[:, :, None]).sum(1))
    # Repel on the tangent plane. Random packing rather than a latitude grid
    # avoids coherent interference patterns during small head turns.
    for _ in range(10):
        d, j = cKDTree(p).query(p, k=8)
        r = (radius[:, None]+radius[j])*.49
        force = (r-d).clip(0)/d.clip(.0001)
        delta = ((p[:, None]-p[j])*force[:, :, None]).sum(1)
        p += .31*(delta - normals*(delta*normals).sum(1, keepdims=True))
    return p, normals, radius


def finish(p, normals):
    shapes, brow, mid, lid, seam = fields(p)
    x, y, z = p.T
    a = abs(x)
    # Bake soft contact shadows from multiple offsets of the overhead key.
    occlusion = np.zeros(len(p))
    for dx, dy in [(-.8, 1), (-1.5, 1.3), (-.4, 2), (.45, 1.7), (0, .5)]:
        i, j = np.rint([x-z*dx+400, y-z*dy+400]).astype(int)
        depth = np.full((800, 800), -256.)
        np.maximum.at(depth, (i, j), z)
        occlusion += ramp((maximum_filter(depth, 5)[i, j]-z-2)/8)/5
    tone = 1-.56*occlusion
    arch = ramp((a-10)/6)*ramp((55-a)/9)
    width = (3.6-.045*(a-13))*arch
    pigment = ramp((width+.55-abs(y-brow))/1.2)*arch
    lash = ramp((1.8-abs(y-mid-5.5*lid))/1.1)*ramp((17-abs(a-31))/2)
    socket = np.exp(-((a-32)/20)**4-((y-4)/10)**2)
    edge = ramp((23-a)/7)
    vermilion = edge*ramp((9*edge-abs(y-seam))/2)
    split = edge*ramp((2-abs(y-seam))/1.4)
    tone *= 1-ramp((z-2)/8)*np.maximum.reduce([.89*pigment, .92*lash, .42*socket,
                                              .39*vermilion, .95*split])
    tone *= 1-.73*ramp((y-62+.009*x*x)/8)
    p[:, 1] += shapes[:, 1] * np.where(y < -33, .25+x*.021, x*.016)
    return shapes, tone


def bake(root):
    p, n, size = sample(*mesh(root), np.random.default_rng(37), 58400)
    shapes, tone = finish(p, n)
    # 10 bytes: XYZ (3x12), four morph masks (4x3), normal (oct8x2),
    # pitch in 1/48 mm, reflectance. Little endian, no platform padding.
    pos = np.rint((p+192)*12).astype(int)
    assert pos.min() >= 0 and pos.max() < 4096
    masks = np.rint(shapes.clip(0, 1)*7).astype(int) @ (1 << np.arange(0, 12, 3))
    pos |= ((masks[:, None] >> np.arange(0, 12, 4)) & 15) << 12
    octa = n[:, :2] / abs(n).sum(1, keepdims=True)
    back = n[:, 2] < 0
    octa[back] = (1-abs(octa[back, ::-1]))*np.sign(octa[back])
    attrs = np.column_stack([(octa+1)*127.5, size*48, tone*255])
    packed = np.column_stack([pos.astype("<u2").view("u1"), np.rint(attrs).clip(0, 255).astype("u1")])
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "portrait.bin").write_bytes(packed.tobytes())
    paths = ["3dobjs/base.obj"] + [f"targets/{k}.target" for k in WEIGHTS]
    notice = f"""portrait.bin: Veta head, derived from MakeHuman bundled assets.
https://github.com/makehumancommunity/makehuman/tree/{REV}/makehuman/data/
{chr(10).join(paths)}

Each input states: "This asset was explicitly released as CC0 in september 2020. The license
text for CC0 can be found in the root of this repository."
https://github.com/makehumancommunity/makehuman/blob/{REV}/LICENSE.ASSETS.md

"""
    (OUTPUT / "LICENSE").write_text(notice + (root / "LICENSE.ASSETS.md").read_text())
    print(len(p), "samples;", packed.nbytes, "bytes; pitch", np.percentile(size, [5, 50, 95]))


if __name__ == "__main__":
    bake(Path(argv[1]))
