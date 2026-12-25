export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export interface WireLayout {
  /**
   * `flow`: ranks from left to right. `stack`: ranks from top to bottom. `rail`: one node on each line,
   * with the wires in the margin.
   */
  mode: 'flow' | 'stack' | 'rail';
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
const RANK_GAP = 32;
const TURN_GAP = 6;
const ROW_GAP = 16;
const PASS_SIZE = 8;
const PORT_GAP = 8;
const TRACK_GAP = 8;
const EDGE = 2;
const KINK = 1.5;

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

/**
 * Ranks along one axis, the nodes of a rank side by side along the other. `along` and `across` are
 * those two axes: x and y when the ranks go from left to right, y and x when they go down.
 */
function ranked(
  ids: readonly string[],
  links: readonly Link[],
  width: number,
  least: number,
  down: boolean,
): WireLayout | null {
  const { rank, loops } = rankNodes(ids, links);
  const ranks = Math.max(...rank.values()) + 1;
  const need = Math.max(NODE_LEAST, least);
  const margin = loops.size ? 16 : EDGE;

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
  const isPass = (id: string) => id.startsWith('\0');

  // Room for one line of its own for every slot that turns in the gap after its rank.
  const crowd = Math.max(...slots.slice(0, -1).map((slot) => slot.length), 0) + 1;
  let gap = Math.max(down ? RANK_GAP : COLUMN_GAP, crowd * TURN_GAP);
  let nodeAlong = NODE_HEIGHT;
  let nodeAcross = NODE_HEIGHT;
  // Two passing links lie closer together than two nodes.
  const between = (slot: string[], i: number) =>
    i === 0 ? 0 : isPass(slot[i]!) && isPass(slot[i - 1]!) ? PASS_SIZE : ROW_GAP;
  const spare = (slot: string[]) =>
    slot.reduce((sum, id, i) => sum + between(slot, i) + (isPass(id) ? PASS_SIZE : 0), 0);
  const beside = loops.size ? (loops.size + 1) * TRACK_GAP : 0;
  if (down) {
    const room = Math.min(
      ...slots.map((slot) => {
        const nodes = slot.filter((id) => !isPass(id)).length;
        // Ordering can still part two passes, so they are counted at their widest.
        const passes = slot.length - nodes;
        const taken = passes * PASS_SIZE + (slot.length - 1) * ROW_GAP;
        return nodes ? (width - beside - 2 * EDGE - taken) / nodes : Infinity;
      }),
    );
    if (room < need) return null;
    nodeAcross = Math.floor(Math.min(Math.max(NODE_MOST, need), room));
  } else {
    const inner = width - 2 * margin;
    if (ranks * need + (ranks - 1) * gap > inner) return null;
    // Spare room goes to the wires first, then to the nodes.
    nodeAlong = Math.floor(
      Math.max(
        need,
        Math.min(NODE_MOST, (inner - (ranks - 1) * Math.max(gap, COLUMN_GAP_GOOD)) / ranks),
      ),
    );
    if (ranks > 1) gap = (inner - ranks * nodeAlong) / (ranks - 1);
  }
  const start = (r: number) => Math.round(margin + r * (nodeAlong + gap));

  // Put each slot near the middle of its neighbours. A few passes are enough for a screen of nodes.
  const place = new Map<string, number>();
  const settle = (slot: string[]) =>
    slot.forEach((id, i) => place.set(id, (i + 0.5) / slot.length));
  slots.forEach(settle);
  for (let pass = 0; pass < 8; pass += 1) {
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
      settle(slot);
    }
  }

  const size = (id: string) => (isPass(id) ? PASS_SIZE : nodeAcross);
  const stack = (slot: string[]) =>
    spare(slot) + slot.filter((id) => !isPass(id)).length * nodeAcross;
  const body = down ? width - beside - 2 * EDGE : Math.max(...slots.map(stack));
  const all = new Map<string, { along: number; across: number; size: number }>();
  slots.forEach((slot, r) => {
    let across = Math.round((body - stack(slot)) / 2) + EDGE;
    slot.forEach((id, i) => {
      across += between(slot, i);
      all.set(id, { along: start(r), across, size: size(id) });
      across += size(id);
    });
  });
  const middle = (id: string) => all.get(id)!.across + all.get(id)!.size / 2;

  // Pull every slot towards its neighbours, so that long links run straight. The order stays.
  let quiet = 0;
  for (let pass = 0; pass < 60 && quiet < 2; pass += 1) {
    quiet += 1;
    for (const slot of pass % 2 ? [...slots].reverse() : slots) {
      const wish = slot.map((id) => {
        const { before, after } = near.get(id) ?? { before: [], after: [] };
        const around = [...before, ...after];
        const sum = around.reduce((total, other) => total + middle(other), 0);
        return around.length ? sum / around.length - size(id) / 2 : all.get(id)!.across;
      });
      const pushed = [...wish];
      for (let i = 1; i < slot.length; i += 1) {
        const least = pushed[i - 1]! + size(slot[i - 1]!) + between(slot, i);
        pushed[i] = Math.max(pushed[i]!, least);
      }
      const pulled = [...wish];
      for (let i = slot.length - 2; i >= 0; i -= 1) {
        const most = pulled[i + 1]! - between(slot, i + 1) - size(slot[i]!);
        pulled[i] = Math.min(pulled[i]!, most);
      }
      // Both keep the gaps, so half way between them does too. Then everything goes back inside.
      const at = pushed.map((value, i) => Math.round((value + pulled[i]!) / 2));
      let edge = EDGE;
      slot.forEach((id, i) => {
        at[i] = Math.max(at[i]!, edge + between(slot, i));
        edge = at[i]! + size(id);
      });
      edge = body + EDGE;
      for (let i = slot.length - 1; i >= 0; i -= 1) {
        at[i] = Math.min(at[i]!, edge - size(slot[i]!));
        edge = at[i]! - between(slot, i);
      }
      slot.forEach((id, i) => {
        if (all.get(id)!.across === at[i]) return;
        all.get(id)!.across = at[i]!;
        quiet = 0;
      });
    }
  }

  const taken = [...all.values()];
  const low = Math.min(...taken.map((slot) => slot.across));
  const high = Math.max(...taken.map((slot) => slot.across + slot.size));
  const shift = Math.round((body - high - low) / 2) + EDGE;
  for (const slot of taken) slot.across += shift;

  // Links that arrive at one node come in side by side.
  const arrive = (from: string, to: string) => {
    if (isPass(to)) return middle(to);
    const sources = [...new Set(near.get(to)?.before)].sort((a, b) => middle(a) - middle(b));
    const step = Math.min(down ? 2 * PORT_GAP : PORT_GAP, nodeAcross / (sources.length + 1));
    return middle(to) + (sources.indexOf(from) - (sources.length - 1) / 2) * step;
  };

  // In each gap between two ranks every source turns on a line of its own.
  const turns = new Map<string, number>();
  slots.forEach((slot, r) => {
    const from = start(r) + nodeAlong;
    const room = start(r + 1) - from;
    const turning = slot.filter((id) =>
      near.get(id)?.after.some((to) => Math.abs(arrive(id, to) - middle(id)) > KINK),
    );
    const later = turning.filter((id) =>
      near.get(id)!.after.some((to) => arrive(id, to) > middle(id)),
    );
    const earlier = turning.filter((id) => !later.includes(id));
    const lines = [...earlier, ...later.reverse()];
    lines.forEach((id, i) =>
      turns.set(id, Math.round(from + (room * (i + 1)) / (lines.length + 1))),
    );
  });

  const length = start(ranks - 1) + nodeAlong + margin;
  const point = (along: number, across: number): Point =>
    down ? { x: across, y: along } : { x: along, y: across };
  const paths = new Map<string, Point[]>();
  let under = 0;
  for (const link of links) {
    const chain = chains.get(link.id);
    const from = all.get(link.from)!;
    const to = all.get(link.to)!;
    if (chain) {
      let across = middle(link.from);
      const path = [point(from.along + nodeAlong, across)];
      for (let i = 1; i < chain.length; i += 1) {
        const next = arrive(chain[i - 1]!, chain[i]!);
        // A step of one pixel is rounding, not a turn.
        if (Math.abs(next - across) <= KINK) continue;
        const end = start(rank.get(link.from)! + i - 1) + nodeAlong;
        const turn = turns.get(chain[i - 1]!) ?? Math.round(end + gap / 2);
        path.push(point(turn, across), point(turn, next));
        across = next;
      }
      path.push(point(to.along, across));
      paths.set(link.id, path);
    } else {
      // A loop goes back outside everything.
      under += 1;
      const outside = body + EDGE + under * TRACK_GAP;
      const after = Math.min(length - 1, from.along + nodeAlong + 6 + under * 2);
      const before = Math.max(1, to.along - 6 - under * 2);
      const out = from.across + from.size - 8;
      const into = to.across + to.size - 8;
      paths.set(link.id, [
        point(from.along + nodeAlong, out),
        point(after, out),
        point(after, outside),
        point(before, outside),
        point(before, into),
        point(to.along, into),
      ]);
    }
  }
  const boxes = new Map<string, Box>(
    ids.map((id) => {
      const { along, across } = all.get(id)!;
      return [
        id,
        {
          ...point(along, across),
          w: down ? nodeAcross : nodeAlong,
          h: down ? nodeAlong : nodeAcross,
        },
      ];
    }),
  );
  return {
    mode: down ? 'stack' : 'flow',
    height: down ? length : body + 2 * EDGE + beside,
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
  return (
    ranked(ids, drawn, width, least, false) ??
    ranked(ids, drawn, width, least, true) ??
    rail(ids, drawn, width, least)
  );
}

export function pathLength(path: readonly Point[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i += 1) {
    sum += Math.abs(path[i]!.x - path[i - 1]!.x) + Math.abs(path[i]!.y - path[i - 1]!.y);
  }
  return sum;
}

/** The middle of the longest straight piece: the place with the most room for a mark. */
export function markPoint(path: readonly Point[]): Point {
  let best = 0;
  let mark = path[0]!;
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const size = pathLength([a, b]);
    if (size > best) {
      best = size;
      mark = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return mark;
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
