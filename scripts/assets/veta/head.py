"""Veta's head: MakeHuman base mesh + CC0 targets -> her neutral face and her blend shapes.

Every file that is read must state CC0 in its own header; anything else stops the build.
"""
from __future__ import annotations

import pathlib

import numpy as np

# Which targets make her face, and how much of each. l-/r- pairs differ a little on purpose:
# no real face is a mirror image.
MACRO = {
    "macrodetails/caucasian-female-young": 0.42,
    "macrodetails/asian-female-young": 0.26,
    "macrodetails/african-female-young": 0.32,
    "macrodetails/universal-female-young-averagemuscle-averageweight": 0.45,
    "macrodetails/universal-female-young-averagemuscle-minweight": 0.55,
}
RACE = {"caucasian": 0.42, "asian": 0.26, "african": 0.32}
FACE = {
    "head/head-oval": 0.35,
    "head/head-diamond": 0.10,
    "head/head-age-incr": 0.04,
    "head/head-fat-decr": 0.24,
    "forehead/forehead-temple-decr": 0.10,
    "cheek/l-cheek-bones-incr": 0.70,
    "cheek/r-cheek-bones-incr": 0.64,
    "cheek/l-cheek-volume-decr": 0.38,
    "cheek/r-cheek-volume-decr": 0.42,
    "chin/chin-bones-incr": 0.20,
    "chin/chin-width-decr": 0.50,
    "chin/chin-prominent-incr": 0.32,
    "eyes/l-eye-scale-incr": 0.34,
    "eyes/r-eye-scale-incr": 0.34,
    "eyes/l-eye-corner2-up": 0.38,
    "eyes/r-eye-corner2-up": 0.30,
    "eyebrows/eyebrows-trans-forward": 0.25,
    "eyebrows/eyebrows-angle-up": 0.30,
    "nose/nose-scale-horiz-decr": 0.30,
    "nose/nose-width2-decr": 0.35,
    "nose/nose-hump-incr": 0.06,
    "nose/nose-point-up": 0.30,
    "mouth/mouth-lowerlip-volume-incr": 0.22,
    "mouth/mouth-upperlip-volume-incr": 0.26,
    "mouth/mouth-cupidsbow-incr": 0.45,
    "mouth/mouth-scale-horiz-incr": 0.02,
    "mouth/mouth-angles-up": 0.18,
    "neck/neck-scale-vert-incr": 0.12,
    "neck/neck-scale-horiz-decr": 0.45,
    "head/head-invertedtriangular": 0.38,
    "chin/chin-height-decr": 0.05,
    "chin/chin-jaw-drop-decr": 0.20,
    "eyes/l-eye-height2-incr": 0.30,
    "eyes/r-eye-height2-incr": 0.24,
    "eyes/l-eye-height1-incr": 0.20,
    "eyes/r-eye-height1-incr": 0.20,
    "nose/nose-point-width-decr": 0.70,
    "nose/nose-width3-decr": 0.35,
    "nose/nose-flaring-decr": 0.30,
    "nose/nose-scale-depth-decr": 0.12,
    "nose/nose-volume-decr": 0.35,
    "mouth/mouth-upperlip-height-incr": 0.05,
    "neck/neck-scale-depth-decr": 0.30,
    "eyebrows/eyebrows-trans-up": 0.12,
    "forehead/forehead-scale-vert-decr": 0.40,
    "cheek/l-cheek-trans-up": 0.35,
    "cheek/r-cheek-trans-up": 0.35,
    "mouth/mouth-scale-horiz-decr": 0.10,
    "mouth/mouth-dimples-in": 0.05,
    "mouth/mouth-trans-backward": 0.35,
    "asym/asym-brown-1-l": 0.25,
    "asym/asym-mouth-1-r": 0.18,
    "asym/asym-nose-1-l": 0.10,
    "asym/asym-jaw-1-l": 0.12,
}
# Blend shapes: sums of MakeHuman expression units (mixed over the three groups like the face).
SHAPES = {
    "blinkL": {"eye-left-closure": 1.0},
    "blinkR": {"eye-right-closure": 1.0},
    "browUp": {"eyebrows-left-up": 0.8, "eyebrows-right-up": 0.6, "eyebrows-left-extern-up": 0.4},
    "browDown": {"eyebrows-left-down": 1.0, "eyebrows-right-down": 1.0, "eye-left-slit": 0.25, "eye-right-slit": 0.25},
    "jaw": {"mouth-open": 0.62},
    "wide": {"mouth-retraction": 0.9},
    "round": {"mouth-pursing": 0.8, "mouth-protusion": 0.5},
    "smileL": {"mouth-corner-puller": 1.0},
    "smileR": {"mouth-corner-puller": 1.0},
}
# Shapes that belong to one half of the face. +1 is her left. A smile that starts at one corner needs both.
HALF = {"smileL": 1, "smileR": -1}


class MakeHuman:
    def __init__(self, data: pathlib.Path):
        self.data = data
        self.used: list[str] = []
        lines = self._cc0(data / "3dobjs/base.obj")
        verts, uvs, quads, uvq, groups = [], [], [], [], {}
        name = ""
        for line in lines:
            if line.startswith("v "):
                verts.append([float(x) for x in line.split()[1:4]])
            elif line.startswith("vt "):
                uvs.append([float(x) for x in line.split()[1:3]])
            elif line.startswith("g "):
                name = line.split()[1]
            elif line.startswith("f "):
                parts = [p.split("/") for p in line.split()[1:]]
                groups.setdefault(name, []).append(len(quads))
                idx = [int(p[0]) - 1 for p in parts]
                uvi = [int(p[1]) - 1 if len(p) > 1 and p[1] else 0 for p in parts]
                if len(idx) == 3:
                    idx.append(idx[2])
                    uvi.append(uvi[2])
                quads.append(idx)
                uvq.append(uvi)
        self.base = np.array(verts)
        self.quads = np.array(quads)
        self.groups = {k: np.array(v) for k, v in groups.items()}

    def _cc0(self, path: pathlib.Path) -> list[str]:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        head = " ".join(line for line in lines[:12] if line.startswith("#"))
        if "explicitly released as CC0" not in head:
            raise SystemExit(f"{path.name}: no CC0 statement in its header, not used")
        self.used.append(str(path.relative_to(self.data)))
        return lines

    def target(self, name: str) -> np.ndarray:
        out = np.zeros_like(self.base)
        for line in self._cc0(self.data / "targets" / f"{name}.target"):
            if line and line[0] != "#":
                i, x, y, z = line.split()
                out[int(i)] = (float(x), float(y), float(z))
        return out

    def neutral(self) -> np.ndarray:
        out = self.base.copy()
        for name, weight in {**MACRO, **FACE}.items():
            out += weight * self.target(name)
        return out

    def shape(self, name: str) -> np.ndarray:
        out = np.zeros_like(self.base)
        for unit, weight in SHAPES[name].items():
            for race, share in RACE.items():
                out += weight * share * self.target(f"expression/units/{race}/{unit}")
        if name in HALF:
            t = np.clip(0.5 + HALF[name] * self.neutral()[:, 0] / 0.22, 0, 1)
            out *= (t * t * (3 - 2 * t))[:, None]
        return out + self.jaw_swing() if name == "jaw" else out

    def jaw_swing(self, degrees: float = 6.5) -> np.ndarray:
        """The mouth unit only parts the lips. A real jaw also turns about the hinge in front of the ears."""
        v = self.neutral()
        hinge = np.array([0.0, 6.62, 0.55])
        lip = 6.40  # height of the closed lip line
        below = np.clip((lip + 0.02 - v[:, 1]) / 0.16, 0, 1)
        front = np.clip((v[:, 2] - 0.42) / 0.45, 0, 1)
        neck = np.clip((v[:, 1] - 5.72) / 0.28, 0, 1)
        mask = below * front * neck
        mask = mask * mask * (3 - 2 * mask)
        a = np.radians(degrees)
        y, z = v[:, 1] - hinge[1], v[:, 2] - hinge[2]
        out = np.zeros_like(v)
        out[:, 1] = (y * np.cos(a) - z * np.sin(a) - y) * mask
        out[:, 2] = (y * np.sin(a) + z * np.cos(a) - z) * mask
        return out


def catmull_clark(verts: np.ndarray, quads: np.ndarray, extra: list[np.ndarray] = []):
    """One Catmull-Clark step. `extra` are per-vertex arrays (deltas, masks) that follow the same weights."""
    n, m = len(verts), len(quads)
    edges = np.sort(np.stack([quads, np.roll(quads, -1, 1)], -1).reshape(-1, 2), 1)
    uniq, inv, count = np.unique(edges, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(m, 4)
    face_of = np.repeat(np.arange(m), 4)
    interior = count == 2
    valence = np.bincount(quads.ravel(), minlength=n)
    border_v = np.zeros(n, bool)
    border_v[uniq[~interior].ravel()] = True

    def refine(a: np.ndarray) -> np.ndarray:
        a = a.reshape(len(a), -1).astype(float)
        fp = a[quads].mean(1)
        ends = a[uniq].mean(1)
        fsum = np.zeros((len(uniq), a.shape[1]))
        np.add.at(fsum, inv.ravel(), fp[face_of])
        ep = np.where(interior[:, None], (ends * 2 + fsum) / 4, ends)
        fv = np.zeros_like(a)
        np.add.at(fv, quads.ravel(), fp[face_of])
        rv = np.zeros_like(a)
        deg = np.zeros(n)
        np.add.at(rv, uniq.ravel(), np.repeat(ends, 2, 0))
        np.add.at(deg, uniq.ravel(), 1)
        k = np.maximum(valence, 1)[:, None]
        vp = (fv / k + 2 * rv / np.maximum(deg, 1)[:, None] + (k - 3) * a) / k
        bsum = np.zeros_like(a)
        b = uniq[~interior]
        np.add.at(bsum, b.ravel(), a[b[:, ::-1].ravel()])
        vp = np.where(border_v[:, None], a * 0.75 + bsum * 0.125, vp)
        vp = np.where((valence == 0)[:, None], a, vp)
        return np.concatenate([vp, ep, fp])

    out_q = np.stack([quads, n + inv, np.broadcast_to((n + len(uniq) + np.arange(m))[:, None], (m, 4)), n + np.roll(inv, 1, 1)], -1).reshape(-1, 4)
    return refine(verts), out_q, [refine(e) for e in extra]


def vertex_normals(verts: np.ndarray, quads: np.ndarray) -> np.ndarray:
    a, b, c, d = (verts[quads[:, i]] for i in range(4))
    face = np.cross(c - a, d - b)
    out = np.zeros_like(verts)
    for i in range(4):
        np.add.at(out, quads[:, i], face)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
