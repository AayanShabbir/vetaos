export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export interface WireLayout {
  /** `flow`: ranks from left to right. `rail`: one node on each line, with the wires in the margin. */
  mode: 'flow' | 'rail';
  height: number;
  boxes: Map<string, Box>;
  paths: Map<string, Point[]>;
}

interface Link {
  id: string;
  from: string;
  to: string;
}

const NODE_HEIGHT = 48;
const NODE_LEAST = 112;
const NODE_MOST = 192;
const COLUMN_GAP = 24;
const COLUMN_GAP_GOOD = 72;
const ROW_GAP = 16;
const PASS_HEIGHT = 8;
const PORT_GAP = 8;
const TRACK_GAP = 8;
const EDGE = 2;

/** The rank of each node: one more than the furthest node before it. Links that close a loop do not count. */
export function rankNodes(ids: readonly string[], links: readonly Link[]) {
  const next = new Map<string, Link[]>(ids.map((id) => [id, []]));
  for (const link of links) next.get(link.from)!.push(link);
  const loops = new Set<string>();
  const state = new Map<string, 'open' | 'done'>();
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const link of next.get(id)!) {
      if (state.get(link.to) === 'open') loops.add(link.id);
      else if (!state.has(link.to)) visit(link.to);
    }
    state.set(id, 'done');
    order.push(id);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of order.reverse()) {
    for (const link of next.get(id)!) {
      if (!loops.has(link.id)) rank.set(link.to, Math.max(rank.get(link.to)!, rank.get(id)! + 1));
    }
  }
  return { rank, loops };
}

function flow(
  ids: readonly string[],
  links: readonly Link[],
  width: number,
  least: number,
): WireLayout | null {
  const { rank, loops } = rankNodes(ids, links);
  const ranks = Math.max(...rank.values()) + 1;
  const margin = loops.size ? 16 : EDGE;
  const need = Math.max(NODE_LEAST, least);
  const inner = width - 2 * margin;
  if (ranks * need + (ranks - 1) * COLUMN_GAP > inner) return null;
  // Spare room goes to the wires first, then to the nodes.
  const nodeWidth = Math.floor(
    Math.max(need, Math.min(NODE_MOST, (inner - (ranks - 1) * COLUMN_GAP_GOOD) / ranks)),
  );
  const pace = ranks > 1 ? (inner - nodeWidth) / (ranks - 1) : 0;
  const left = (r: number) => Math.round(margin + r * pace);

  // A link over more than one rank gets a slot in each rank between, so that it never crosses a node.
  const slots: string[][] = Array.from({ length: ranks }, () => []);
  for (const id of ids) slots[rank.get(id)!]!.push(id);
  const chains = new Map<string, string[]>();
  const near = new Map<string, { before: string[]; after: string[] }>();
  const touch = (id: string) => {
    let entry = near.get(id);
    if (!entry) near.set(id, (entry = { before: [], after: [] }));
    return entry;
  };
  for (const link of links) {
    if (loops.has(link.id)) continue;
    const chain = [link.from];
    for (let r = rank.get(link.from)! + 1; r < rank.get(link.to)!; r += 1) {
      const pass = `\0${link.id}\0${r}`;
      slots[r]!.push(pass);
      chain.push(pass);
    }
    chain.push(link.to);
    chains.set(link.id, chain);
    for (let i = 1; i < chain.length; i += 1) {
      touch(chain[i]!).before.push(chain[i - 1]!);
      touch(chain[i - 1]!).after.push(chain[i]!);
    }
  }

  // Put each slot near the middle of its neighbours. A few passes are enough for a screen of nodes.
  const place = new Map<string, number>();
  const number = () =>
    slots.forEach((slot) => slot.forEach((id, i) => place.set(id, i / slot.length)));
  number();
  for (let pass = 0; pass < 4; pass += 1) {
    const side = pass % 2 ? 'after' : 'before';
    for (const slot of side === 'before' ? slots : [...slots].reverse()) {
      const weight = new Map(
        slot.map((id) => {
          const around = near.get(id)?.[side] ?? [];
          const sum = around.reduce((total, other) => total + place.get(other)!, 0);
          return [id, around.length ? sum / around.length : place.get(id)!];
        }),
      );
      slot.sort((a, b) => weight.get(a)! - weight.get(b)!);
      slot.forEach((id, i) => place.set(id, i / slot.length));
    }
  }

  const isPass = (id: string) => id.startsWith('\0');
  const tall = (id: string) => (isPass(id) ? PASS_HEIGHT : NODE_HEIGHT);
  const stack = (slot: string[]) =>
    slot.reduce((sum, id) => sum + tall(id), 0) + Math.max(0, slot.length - 1) * ROW_GAP;
  const body = Math.max(...slots.map(stack));
  const boxes = new Map<string, Box>();
  const all = new Map<string, Box>();
  slots.forEach((slot, r) => {
    let y = Math.round((body - stack(slot)) / 2) + EDGE;
    for (const id of slot) {
      const box = { x: left(r), y, w: nodeWidth, h: tall(id) };
      all.set(id, box);
      if (!isPass(id)) boxes.set(id, box);
      y += tall(id) + ROW_GAP;
    }
  });
  const middle = (id: string) => all.get(id)!.y + all.get(id)!.h / 2;

  // Links that arrive at one node come in side by side.
  const arrive = (from: string, to: string) => {
    if (isPass(to)) return middle(to);
    const sources = [...new Set(near.get(to)?.before)].sort((a, b) => middle(a) - middle(b));
    const gap = Math.min(PORT_GAP, NODE_HEIGHT / (sources.length + 1));
    return middle(to) + (sources.indexOf(from) - (sources.length - 1) / 2) * gap;
  };

  // In each gap between two ranks every source has its own upright line.
  const upright = new Map<string, number>();
  slots.forEach((slot, r) => {
    const start = left(r) + nodeWidth;
    const room = left(r + 1) - start;
    const turning = slot.filter((id) =>
      near.get(id)?.after.some((to) => Math.abs(arrive(id, to) - middle(id)) > 0.5),
    );
    const down = turning.filter((id) =>
      near.get(id)!.after.some((to) => arrive(id, to) > middle(id)),
    );
    const up = turning.filter((id) => !down.includes(id));
    const lines = [...up, ...down.reverse()];
    lines.forEach((id, i) =>
      upright.set(id, Math.round(start + (room * (i + 1)) / (lines.length + 1))),
    );
  });

  const paths = new Map<string, Point[]>();
  let under = 0;
  for (const link of links) {
    const chain = chains.get(link.id);
    if (chain) {
      const path: Point[] = [{ x: all.get(link.from)!.x + nodeWidth, y: middle(link.from) }];
      for (let i = 1; i < chain.length; i += 1) {
        const y = arrive(chain[i - 1]!, chain[i]!);
        const x = upright.get(chain[i - 1]!);
        const before = path[path.length - 1]!.y;
        if (Math.abs(y - before) > 0.5 && x !== undefined) path.push({ x, y: before }, { x, y });
      }
      path.push({ x: all.get(link.to)!.x, y: path[path.length - 1]!.y });
      paths.set(link.id, path);
    } else {
      // A loop goes back under everything.
      under += 1;
      const from = boxes.get(link.from)!;
      const to = boxes.get(link.to)!;
      const y = body + EDGE + under * TRACK_GAP;
      const right = Math.min(width - 1, from.x + from.w + 6 + under * 2);
      const back = Math.max(1, to.x - 6 - under * 2);
      const out = from.y + from.h - 8;
      const into = to.y + to.h - 8;
      paths.set(link.id, [
        { x: from.x + from.w, y: out },
        { x: right, y: out },
        { x: right, y },
        { x: back, y },
        { x: back, y: into },
        { x: to.x, y: into },
      ]);
    }
  }
  return {
    mode: 'flow',
    height: body + 2 * EDGE + (under ? (under + 1) * TRACK_GAP : 0),
    boxes,
    paths,
  };
}

function rail(
  ids: readonly string[],
  links: readonly Link[],
  width: number,
  least: number,
): WireLayout {
  const { rank } = rankNodes(ids, links);
  const order = ids
    .map((id, index) => ({ id, index }))
    .sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || a.index - b.index)
    .map(({ id }) => id);
  const row = new Map(order.map((id, index) => [id, index]));

  // Short links take the track nearest to the nodes. Two links share a track when they do not touch.
  const span = (link: Link) =>
    [row.get(link.from)!, row.get(link.to)!].sort((a, b) => a - b) as [number, number];
  const tracks: Array<Array<[number, number]>> = [];
  const track = new Map<string, number>();
  const length = (link: Link) => span(link)[1] - span(link)[0];
  for (const link of [...links].sort((a, b) => length(a) - length(b))) {
    const [from, to] = span(link);
    let free = tracks.findIndex((taken) => taken.every(([a, b]) => to <= a || from >= b));
    if (free < 0) free = tracks.push([]) - 1;
    tracks[free]!.push([from, to]);
    track.set(link.id, free);
  }
  // The words in the nodes come before air between the wires.
  const pace = Math.max(3, Math.min(TRACK_GAP, (width - least - EDGE) / (tracks.length + 1)));
  const margin = Math.ceil((tracks.length + 1) * pace);
  const top = (index: number) => EDGE + index * (NODE_HEIGHT + ROW_GAP);
  const boxes = new Map<string, Box>(
    order.map((id, index) => [
      id,
      {
        x: margin,
        y: top(index),
        w: Math.min(NODE_MOST * 1.5, width - margin - EDGE),
        h: NODE_HEIGHT,
      },
    ]),
  );
  const paths = new Map<string, Point[]>(
    links.map((link) => {
      const x = Math.round(margin - (track.get(link.id)! + 1) * pace);
      const from = boxes.get(link.from)!;
      const to = boxes.get(link.to)!;
      // It leaves at the lower third and arrives at the upper third, so both ends can be told apart.
      const out = from.y + 32;
      const into = to.y + 16;
      return [
        link.id,
        [
          { x: from.x, y: out },
          { x, y: out },
          { x, y: into },
          { x: to.x, y: into },
        ],
      ];
    }),
  );
  return { mode: 'rail', height: top(order.length) - ROW_GAP + EDGE, boxes, paths };
}

/** `least` is the width a node needs for its words. */
export function layoutWire(
  ids: readonly string[],
  links: readonly Link[],
  width: number,
  least = 0,
): WireLayout {
  if (!ids.length) return { mode: 'flow', height: 0, boxes: new Map(), paths: new Map() };
  const known = new Set(ids);
  const drawn = links.filter((link) => known.has(link.from) && known.has(link.to));
  return flow(ids, drawn, width, least) ?? rail(ids, drawn, width, least);
}

export function pathLength(path: readonly Point[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i += 1) {
    sum += Math.abs(path[i]!.x - path[i - 1]!.x) + Math.abs(path[i]!.y - path[i - 1]!.y);
  }
  return sum;
}

/** The point at a distance along a path that only runs level and upright. */
export function pointAt(path: readonly Point[], distance: number): Point {
  let left = Math.max(0, distance);
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const size = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (left <= size && size > 0) {
      return { x: a.x + ((b.x - a.x) * left) / size, y: a.y + ((b.y - a.y) * left) / size };
    }
    left -= size;
  }
  return path[path.length - 1]!;
}
