import { WORLD, hash, knowledgeAnchorForId, type Place } from './knowledgeAnchor';
import type { VaultIndex } from './vault';

const MIDDLE = { x: WORLD.width / 2, y: WORLD.height / 2 };
const STRETCH = 1.55;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Room each note takes, so a topic with more notes covers more ground. */
const PITCH = 13.5;

interface Group extends Place {
  radius: number;
}

/** Topics as circles that push each other apart around the middle, with linked topics drawn together. */
function placeTopics(index: VaultIndex): Map<string, Group> {
  const groups = index.topics.map(({ name, notes }, order): Group & { name: string } => {
    const angle = order * GOLDEN + hash(name) * 0.4;
    const far = 210 * Math.sqrt(order);
    return {
      name,
      radius: PITCH * Math.sqrt(notes.length) * 0.66 + 24,
      x: MIDDLE.x + Math.cos(angle) * far,
      y: MIDDLE.y + (Math.sin(angle) * far) / STRETCH,
    };
  });
  for (let turn = 0; turn < 220; turn += 1) {
    const pull = 0.02 * (1 - turn / 260);
    for (const group of groups) {
      group.x += (MIDDLE.x - group.x) * pull;
      group.y += (MIDDLE.y - group.y) * pull * STRETCH * 1.3;
    }
    for (let a = 0; a < groups.length; a += 1) {
      for (let b = a + 1; b < groups.length; b += 1) {
        const one = groups[a]!;
        const two = groups[b]!;
        const dx = two.x - one.x || 0.1;
        const dy = two.y - one.y || 0.1;
        const gap = Math.hypot(dx, dy);
        const over = (one.radius + two.radius - gap) / 2;
        if (over <= 0) continue;
        one.x -= (dx / gap) * over;
        one.y -= (dy / gap) * over;
        two.x += (dx / gap) * over;
        two.y += (dy / gap) * over;
      }
    }
  }
  // Spread them over the whole map, so the water between the topics is as wide as it can be.
  const spread = (axis: 'x' | 'y', middle: number, half: number) => {
    const far = Math.max(1, ...groups.map((group) => Math.abs(group[axis] - middle)));
    const edge = Math.max(0, ...groups.map((group) => group.radius)) * 0.8;
    const scale = Math.max(1, (half - edge) / far);
    for (const group of groups) group[axis] = middle + (group[axis] - middle) * scale;
  };
  if (groups.length > 1) {
    spread('x', MIDDLE.x, WORLD.width * 0.485);
    spread('y', MIDDLE.y, WORLD.height * 0.485);
  }
  return new Map(groups.map((group) => [group.name, group]));
}

/**
 * Places every note. The result depends only on the notes, never on chance or on the clock, and a note
 * that already has a place in `kept` stays there: a new note finds room between the others.
 */
export function layoutVault(
  index: VaultIndex,
  kept: ReadonlyMap<string, Place> = new Map(),
): Map<string, Place> {
  const { notes } = index.vault;
  const groups = placeTopics(index);
  const count = notes.length;
  const order = new Map(notes.map((note, i) => [note.id, i]));
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const size = new Float64Array(count);
  const rest = new Float64Array(count);
  const fixed = new Uint8Array(count);
  const parent = new Int32Array(count).fill(-1);

  notes.forEach((note, i) => {
    size[i] = index.near.get(note.id)!.size;
  });
  const reach = notes.map((note) => {
    let sum = 0;
    for (const id of index.near.get(note.id)!) sum += index.near.get(id)!.size;
    return sum;
  });
  // A note stands with the neighbour of its topic that leads to the most other notes.
  notes.forEach((note, i) => {
    let best = -1;
    for (const id of index.near.get(note.id)!) {
      const j = order.get(id)!;
      if ((note.topic && notes[j]!.topic !== note.topic) || reach[j]! <= reach[i]!) continue;
      if (best < 0 || reach[j]! > reach[best]!) best = j;
    }
    parent[i] = best;
  });

  const loose = index.orphans.filter((note) => !note.topic).map((note) => note.id);
  const children = new Map<number, number>();
  const depthOf = (i: number): number => (parent[i]! < 0 ? 0 : 1 + depthOf(parent[i]!));
  const queue = notes.map((_, i) => i).sort((a, b) => depthOf(a) - depthOf(b) || a - b);
  for (const i of queue) {
    const note = notes[i]!;
    const old = kept.get(note.id);
    const nth = children.get(parent[i]!) ?? 0;
    children.set(parent[i]!, nth + 1);
    if (old) {
      x[i] = old.x;
      y[i] = old.y;
      fixed[i] = 1;
      continue;
    }
    const group = note.topic ? groups.get(note.topic) : undefined;
    if (!group && parent[i]! < 0) {
      fixed[i] = 1;
      const at = loose.indexOf(note.id);
      if (at < 0) {
        const free = knowledgeAnchorForId(note.id);
        x[i] = free.x;
        y[i] = free.y;
        continue;
      }
      // Loose notes line up along the rim: they belong nowhere, so they stand outside the land.
      const part = ((at + 0.5) / loose.length) * Math.PI * 2;
      const round = (value: number) => Math.sign(value) * Math.abs(value) ** 0.55;
      x[i] = MIDDLE.x + round(Math.cos(part)) * WORLD.width * 0.49;
      y[i] = MIDDLE.y + round(Math.sin(part)) * WORLD.height * 0.49;
      continue;
    }
    if (group && parent[i]! < 0) {
      const lone = nth && size[i]! < 3 ? group.radius * 0.8 : 0;
      const turn = hash(note.id) * Math.PI * 2;
      x[i] = group.x + Math.cos(turn) * lone;
      y[i] = group.y + Math.sin(turn) * lone;
      continue;
    }
    const from = parent[i]!;
    const heavy = size[i]! > 4;
    const angle = nth * GOLDEN + hash(notes[from]!.id) * 6.28;
    // The logs of a part crowd around it and thin out, so each part becomes a hill.
    const far = heavy
      ? (group?.radius ?? 80) * 0.72
      : (8 + 7.4 * Math.sqrt(nth)) * (0.7 + 0.6 * hash(note.id));
    rest[i] = far;
    x[i] = x[from]! + Math.cos(angle) * far;
    y[i] = y[from]! + Math.sin(angle) * far;
  }

  // A few rounds of springs and elbows. Neighbours come from a grid, so the cost grows with the notes only.
  const CELL = 26;
  const across = Math.ceil((WORLD.width + 400) / CELL);
  const down = Math.ceil((WORLD.height + 400) / CELL);
  const first = new Int32Array(across * (down + 2));
  const after = new Int32Array(count);
  const cells = new Int32Array(count);
  const STEPS = [0, 1, across - 1, across, across + 1];
  const ROUNDS = fixed.every(Boolean) ? 0 : 56;
  for (let round = 0; round < ROUNDS; round += 1) {
    const heat = 1 - round / ROUNDS;
    for (let i = 0; i < count; i += 1) {
      const from = parent[i]!;
      if (from < 0 || fixed[i]) continue;
      const dx = x[from]! - x[i]!;
      const dy = y[from]! - y[i]!;
      const gap = Math.hypot(dx, dy) || 1;
      const push = ((gap - rest[i]!) / gap) * 0.12 * heat;
      x[i]! += dx * push;
      y[i]! += dy * push;
    }
    first.fill(-1);
    for (let i = count - 1; i >= 0; i -= 1) {
      const col = Math.min(across - 2, Math.max(1, Math.floor((x[i]! + 200) / CELL)));
      const row = Math.min(down - 1, Math.max(0, Math.floor((y[i]! + 200) / CELL)));
      const cell = row * across + col;
      cells[i] = cell;
      after[i] = first[cell]!;
      first[cell] = i;
    }
    for (let i = 0; i < count; i += 1) {
      for (const step of STEPS) {
        for (let j = first[cells[i]! + step]!; j >= 0; j = after[j]!) {
          if (step === 0 && j <= i) continue;
          const dx = x[j]! - x[i]! || (hash(notes[i]!.id) - 0.5) * 0.1;
          const dy = y[j]! - y[i]! || (hash(notes[j]!.id) - 0.5) * 0.1;
          const gap = Math.hypot(dx, dy);
          const want = Math.min(CELL, 4.6 + 0.9 * (Math.sqrt(size[i]!) + Math.sqrt(size[j]!)));
          if (gap >= want) continue;
          const push = ((want - gap) / gap) * (fixed[i] || fixed[j] ? 0.9 : 0.45);
          if (!fixed[i]) {
            x[i]! -= dx * push;
            y[i]! -= dy * push;
          }
          if (!fixed[j]) {
            x[j]! += dx * push;
            y[j]! += dy * push;
          }
        }
      }
    }
  }
  return new Map(
    notes.map((note, i) => [
      note.id,
      { x: Math.round(x[i]! * 10) / 10, y: Math.round(y[i]! * 10) / 10 },
    ]),
  );
}

// ---- The places are kept in this browser, so the map looks the same on the next visit ----

const KEY = 'veta.knowledge.map.v1.';

export function readPlaces(vaultId: string): Map<string, Place> {
  const places = new Map<string, Place>();
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(KEY + vaultId) ?? '[]');
    if (!Array.isArray(rows)) return places;
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const [id, x, y] = row as unknown[];
      if (typeof id === 'string' && Number.isFinite(x) && Number.isFinite(y)) {
        places.set(id, { x: x as number, y: y as number });
      }
    }
  } catch {
    // An unreadable store is an empty one: the layout comes out the same from the notes.
  }
  return places;
}

export function keepPlaces(vaultId: string, places: ReadonlyMap<string, Place>): void {
  try {
    localStorage.setItem(
      KEY + vaultId,
      JSON.stringify([...places].map(([id, at]) => [id, at.x, at.y])),
    );
  } catch {
    // No room or no permission: the map still works, it is only built again next time.
  }
}

// ---- Contours: how many notes lie around each point, drawn as heights on a map ----

const STEP = 10;
const REACH = 5;

export interface Contour {
  /** 0 is the shore, the last one is the summit. */
  level: number;
  loops: Place[][];
}

export function findContours(places: Iterable<Place>, levels: readonly number[]): Contour[] {
  const wide = WORLD.width / STEP + 13;
  const high = WORLD.height / STEP + 13;
  const field = new Float64Array(wide * high);
  for (const { x, y } of places) {
    const gx = x / STEP + 6;
    const gy = y / STEP + 6;
    for (
      let row = Math.max(1, Math.ceil(gy - REACH));
      row <= Math.min(high - 2, gy + REACH);
      row += 1
    ) {
      for (
        let col = Math.max(1, Math.ceil(gx - REACH));
        col <= Math.min(wide - 2, gx + REACH);
        col += 1
      ) {
        const far = ((col - gx) ** 2 + (row - gy) ** 2) / REACH ** 2;
        if (far < 1) field[row * wide + col]! += (1 - far) ** 2;
      }
    }
  }
  return levels.map((height, level) => ({ level, loops: trace(field, wide, high, height) }));
}

/** Marching squares. Every edge of the grid that the line crosses has a number, so the pieces join up. */
function trace(field: Float64Array, wide: number, high: number, height: number): Place[][] {
  const next = new Map<number, number>();
  const at = (col: number, row: number) => field[row * wide + col]!;
  const top = (col: number, row: number) => (row * wide + col) * 2;
  const left = (col: number, row: number) => (row * wide + col) * 2 + 1;
  for (let row = 0; row < high - 1; row += 1) {
    for (let col = 0; col < wide - 1; col += 1) {
      const code =
        (at(col, row) >= height ? 8 : 0) |
        (at(col + 1, row) >= height ? 4 : 0) |
        (at(col + 1, row + 1) >= height ? 2 : 0) |
        (at(col, row + 1) >= height ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const n = top(col, row);
      const s = top(col, row + 1);
      const w = left(col, row);
      const e = left(col + 1, row);
      const lines: Record<number, readonly (readonly [number, number])[]> = {
        1: [[w, s]],
        2: [[s, e]],
        3: [[w, e]],
        4: [[e, n]],
        5: [
          [w, n],
          [e, s],
        ],
        6: [[s, n]],
        7: [[w, n]],
        8: [[n, w]],
        9: [[n, s]],
        10: [
          [n, e],
          [s, w],
        ],
        11: [[n, e]],
        12: [[e, w]],
        13: [[e, s]],
        14: [[s, w]],
      };
      for (const [from, to] of lines[code]!) next.set(from, to);
    }
  }
  const pointOf = (edge: number): Place => {
    const cell = edge >> 1;
    const col = cell % wide;
    const row = Math.floor(cell / wide);
    const here = at(col, row);
    const there = edge % 2 ? at(col, row + 1) : at(col + 1, row);
    const part = (height - here) / (there - here);
    return edge % 2
      ? { x: (col - 6) * STEP, y: (row + part - 6) * STEP }
      : { x: (col + part - 6) * STEP, y: (row - 6) * STEP };
  };
  const loops: Place[][] = [];
  while (next.size) {
    const loop: Place[] = [];
    let edge: number | undefined = next.keys().next().value;
    while (edge !== undefined && next.has(edge)) {
      const to: number = next.get(edge)!;
      next.delete(edge);
      loop.push(pointOf(edge));
      edge = to;
    }
    if (loop.length > 5) loops.push(loop);
  }
  return loops;
}
