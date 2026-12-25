"""Read the CC0 MakeHuman data: base mesh, morph targets and rig weights."""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import numpy as np


class Base:
    """hm08 base mesh. `v` holds every vertex (helpers too); `body` holds the quads of the skin."""

    def __init__(self, data: Path) -> None:
        self.data = data
        verts, groups, group = [], defaultdict(list), None
        text = (data / "3dobjs/base.obj").read_text()
        if "explicitly released as CC0" not in text[:400]:
            raise SystemExit("base.obj does not say CC0. Stop: do not use it.")
        for line in text.splitlines():
            if line.startswith("v "):
                verts.append([float(x) for x in line.split()[1:4]])
            elif line.startswith("g "):
                group = line.split()[1]
            elif line.startswith("f "):
                groups[group].append([int(p.split("/")[0]) - 1 for p in line.split()[1:]])
        self.v = np.array(verts)
        self.body = np.array(groups["body"])
        self.groups = groups

    def apply(self, target: str, amount: float) -> None:
        path = self.data / "targets" / f"{target}.target"
        text = path.read_text()
        if "explicitly released as CC0" not in text[:400]:
            raise SystemExit(f"{path.name} does not say CC0. Stop: do not use it.")
        for line in text.splitlines():
            if line and line[0] != "#":
                index, x, y, z = line.split()
                self.v[int(index)] += amount * np.array([float(x), float(y), float(z)])

    def joint(self, name: str) -> np.ndarray:
        """Middle of the small helper cube that marks a joint."""
        return self.v[np.unique(np.array(self.groups[f"joint-{name}"]))].mean(axis=0)

    def weights(self) -> dict[str, np.ndarray]:
        raw = json.loads((self.data / "rigs/default_weights.mhw").read_text())
        if raw["license"] != "CC0":
            raise SystemExit("rig weights are not CC0. Stop: do not use them.")
        out = {}
        for bone, pairs in raw["weights"].items():
            w = np.zeros(len(self.v))
            for index, value in pairs:
                w[int(index)] = value
            out[bone] = w
        return out
