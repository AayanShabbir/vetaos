"""Bring the half cage from its A pose to a relaxed stance, and subdivide it."""
from __future__ import annotations

import numpy as np

from cage import EPS, between, fair, rotation


def about(r: np.ndarray, p: np.ndarray):
    return r, p - r @ p


def then(outer, inner):
    return outer[0] @ inner[0], outer[0] @ inner[1] + outer[1]


def relax(body: dict) -> dict:
    mesh, w, j = body["mesh"], body["part"], body["joints"]
    clav = about(rotation([0, 0, 1], -3), j["l-clavicle"])
    move = lambda t, p: t[0] @ p + t[1]  # noqa: E731
    shoulder, elbow, wrist = (move(clav, j[k]) for k in ("l-shoulder", "l-elbow", "l-hand"))
    arm = about(between(elbow - shoulder, [0.215, -1, -0.06]), shoulder)
    elbow2, wrist2 = move(arm, elbow), move(arm, wrist)
    bend = about(between(wrist2 - elbow2, [0.06, -1, 0.30]), elbow2)
    fore_axis = np.array([0.06, -1, 0.30])
    twist = about(rotation(fore_axis, -22), elbow2)
    fore = then(twist, bend)
    hand0 = move(then(then(fore, arm), clav), j["l-finger-3-1"])
    wrist3 = move(fore, wrist2)
    hand = about(between(hand0 - wrist3, [-0.04, -1, 0.16]), wrist3)
    chain = {"clavicle": clav, "arm": then(arm, clav)}
    chain["forearm"] = then(fore, chain["arm"])
    chain["hand"] = then(hand, chain["forearm"])
    hip = j["l-upper-leg"]
    thigh = about(rotation([0, 0, 1], -3.6), hip)
    knee = move(thigh, j["l-knee"])
    shin = then(about(rotation([0, 0, 1], -1.2), knee), thigh)
    ankle = move(shin, j["l-ankle"])
    foot = then(about(rotation([0, 0, 1], 4.8), ankle), shin)
    chain |= {"thigh": thigh, "shin": shin, "foot": foot}

    v = mesh.v
    rest = 1 - sum(w[k] for k in chain)
    out = v * rest[:, None]
    for name, (r, t) in chain.items():
        out += w[name][:, None] * (v @ r.T + t)
    out[np.abs(v[:, 0]) < EPS, 0] = 0
    mesh.v = out
    # The bend squeezes the armpit and the inside of the elbow a little. Let those sheets settle.
    a = w["arm"]
    near = lambda p, r: np.linalg.norm(out - np.array(p), axis=1) < r  # noqa: E731
    pit = near(shoulder + [-0.35, -0.75, 0.0], 0.75) & (a > 0.02)
    fair(mesh, pit)
    body["joints"] |= {"l-shoulder": shoulder, "l-elbow": elbow2, "l-hand": wrist3, "l-knee": knee, "l-ankle": ankle}
    return body


def weld(v: np.ndarray, q: np.ndarray):
    """Half to whole. Returns points, quads (the given half first) and the map half -> whole."""
    seam = v[:, 0] == 0
    other = np.where(seam, np.arange(len(v)), len(v) + np.cumsum(~seam) - 1)
    points = np.concatenate([v, v[~seam] * [-1, 1, 1]])
    return points, np.concatenate([q, other[q][:, ::-1]])


def edges_of(q: np.ndarray, n: int):
    a, b = q.ravel(), np.roll(q, -1, axis=1).ravel()
    key = np.minimum(a, b) * n + np.maximum(a, b)
    uniq, inv = np.unique(key, return_inverse=True)
    return np.stack([uniq // n, uniq % n], 1), inv.reshape(-1, 4)


def catmull_clark(v: np.ndarray, q: np.ndarray, extra: np.ndarray):
    """One round on a closed mesh. `extra` columns are carried along without smoothing.
    New vertices: old ones, then one for each face, then one for each edge.
    Each new quad is old corner, edge, face, edge, so its 0-2 diagonal always ends in the face point."""
    n = len(v)
    e, fe = edges_of(q, n)
    face = v[q].mean(1)
    near, count = np.zeros((len(e), 3)), np.zeros(len(e))
    for k in range(4):
        np.add.at(near, fe[:, k], face)
        np.add.at(count, fe[:, k], 1)
    middle = v[e].mean(1)
    closed = count == 2
    edge = np.where(closed[:, None], (v[e].sum(1) + near) / 4, middle)
    valence, f_sum, e_sum = np.zeros(n), np.zeros((n, 3)), np.zeros((n, 3))
    for k in range(4):
        np.add.at(f_sum, q[:, k], face)
        np.add.at(valence, q[:, k], 1)
    for k in range(2):
        np.add.at(e_sum, e[:, k], middle)
    m = valence[:, None]
    old = (f_sum / m + 2 * e_sum / m + (m - 3) * v) / m
    old = np.where(np.isin(np.arange(n), e[~closed])[:, None], v, old)
    f_id, e_id = n + np.arange(len(q)), n + len(q) + fe
    quads = np.stack([np.stack([q[:, k], e_id[:, k], f_id, e_id[:, k - 1]], 1) for k in range(4)], 1).reshape(-1, 4)
    return (np.concatenate([old, face, edge]), quads,
            np.concatenate([extra, extra[q].mean(1), extra[e].mean(1)]))


def subdivide(v: np.ndarray, q: np.ndarray, extra: np.ndarray):
    """Same, for a half with its open side on x = 0. Vertex order stays: old, faces, edges."""
    n, nq = len(v), len(q)
    points, quads = weld(v, q)
    more = np.concatenate([extra, extra[v[:, 0] != 0]])
    nv, nqd, ne = catmull_clark(points, quads, more)
    half = nqd[: nq * 4]
    used = np.unique(half)
    remap = np.full(len(nv), -1)
    remap[used] = np.arange(len(used))
    out = nv[used]
    out[np.abs(out[:, 0]) < 1e-9, 0] = 0
    e_count = len(used) - n - nq
    assert (used[: n + nq] < len(points) + nq).all() and e_count > 0
    return out, remap[half], ne[used]
