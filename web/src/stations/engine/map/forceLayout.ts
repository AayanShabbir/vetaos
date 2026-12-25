import type { Place } from './mapModel';
import type { NodeKind } from './topologyModel';

export interface Spot {
  /** The middle of the mark, where links end. */
  x: number;
  y: number;
  /** The box of the mark and its words. */
  left: number;
  top: number;
  w: number;
  h: number;
  mark: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutNode {
  id: string;
  kind: NodeKind;
  place: Place;
  name: string;
  /** The lines under the name: an agent's state, and on a wide screen what passes. */
  words?: readonly string[];
}

export interface TopoLayout {
  places: Record<Place, Rect>;
  spots: Map<string, Spot>;
}

export const MARK: Record<NodeKind, number> = { agent: 32, container: 24, service: 24, tool: 16 };

const CHARACTER = 7.25;
const LINE = 16;
const HEAD = 48;
const PAD = 12;
const GAP_X = 16;
const GAP_Y = 12;
const GRID = 4;
const ROUNDS = 140;
const SETTLE = 60;
const STARTS = 3;
const PASSES = 8;
const OVERLAP = 1000;

/** Marks and links grow with the picture. Words never do. */
export function scaleFor(width: number): number {
  return Math.min(1.75, Math.max(1, width / 1000));
}

function boxOf(node: LayoutNode, scale: number) {
  const mark = Math.round((MARK[node.kind] * scale) / 8) * 8;
  const words = node.words ?? [];
  const longest = Math.max(node.name.length, ...words.map((word) => word.length + 2)) * CHARACTER;
  return { mark, w: Math.ceil(Math.max(mark, longest + 8)), h: mark + 4 + LINE * (words.length + 1) };
}

/** Mac and Cloud side by side, the Rig under both: every pair of machines shares an edge. */
export function placeRects(width: number, height: number): Record<Place, Rect> {
  // A small picture needs the room for its nodes, so the lanes between the machines get narrow.
  const lane = Math.round(Math.min(64, width * 0.06, height * 0.08));
  const top = Math.round((height - lane) * (height < 720 ? 0.5 : 0.47));
  const mac = Math.round((width - lane) * 0.46);
  return {
    Mac: { x: 0, y: 0, w: mac, h: top },
    Cloud: { x: mac + lane, y: 0, w: width - mac - lane, h: top },
    Rig: { x: 0, y: top + lane, w: width, h: height - top - lane },
  };
}

interface Body extends LayoutNode {
  x: number;
  y: number;
  w: number;
  h: number;
  mark: number;
  room: Rect;
  /** The distance to the next node when all nodes of the machine share its room evenly. */
  air: number;
}

const clamp = (value: number, low: number, high: number) =>
  high < low ? (low + high) / 2 : Math.min(high, Math.max(low, value));

function keepInside(body: Body) {
  const { room } = body;
  body.x = clamp(body.x, room.x + body.w / 2, room.x + room.w - body.w / 2);
  body.y = clamp(body.y, room.y + body.h / 2, room.y + room.h - body.h / 2);
}

/** Moves two boxes apart along the side where they overlap least. */
function separate(a: Body, b: Body, strength: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const overX = (a.w + b.w) / 2 + GAP_X - Math.abs(dx);
  const overY = (a.h + b.h) / 2 + GAP_Y - Math.abs(dy);
  if (overX <= 0 || overY <= 0) return;
  if (overX < overY) {
    const push = (overX / 2) * strength * (dx < 0 ? -1 : 1);
    a.x -= push;
    b.x += push;
  } else {
    const push = (overY / 2) * strength * (dy < 0 ? -1 : 1);
    a.y -= push;
    b.y += push;
  }
}

const markY = (body: Body) => body.y - body.h / 2 + body.mark / 2;

type Spring = { a: Body; b: Body; inside: boolean };

/** Pushes a node off the links it has no part in, so no link runs behind its words. */
function clearLinks(bodies: readonly Body[], springs: readonly Spring[], strength: number) {
  for (const { a, b } of springs) {
    const ay = markY(a);
    const lx = b.x - a.x;
    const ly = markY(b) - ay;
    const long = lx * lx + ly * ly || 1;
    for (const body of bodies) {
      if (body === a || body === b) continue;
      const t = ((body.x - a.x) * lx + (body.y - ay) * ly) / long;
      if (t <= 0 || t >= 1) continue;
      const dx = body.x - (a.x + lx * t);
      const dy = body.y - (ay + ly * t);
      const far = Math.hypot(dx, dy) || 0.1;
      // How far the box reaches towards the line.
      const need = (Math.abs(dx / far) * body.w + Math.abs(dy / far) * body.h) / 2 + 4;
      if (far >= need) continue;
      const push = Math.min(5, (need - far) * 0.3) * strength;
      body.x += (dx / far) * push;
      body.y += (dy / far) * push;
    }
  }
}


/** On which side of a line a point lies. */
const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
  (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** Whether a link runs through the box of a node. */
function runsThrough(ax: number, ay: number, bx: number, by: number, body: Body): boolean {
  const left = body.x - body.w / 2;
  const right = body.x + body.w / 2;
  const top = body.y - body.h / 2;
  const bottom = body.y + body.h / 2;
  if ((ax <= left && bx <= left) || (ax >= right && bx >= right)) return false;
  if ((ay <= top && by <= top) || (ay >= bottom && by >= bottom)) return false;
  // It passes when the four corners do not all lie on one side of it.
  const first = side(ax, ay, bx, by, left, top) > 0;
  return (
    side(ax, ay, bx, by, right, top) > 0 !== first ||
    side(ax, ay, bx, by, left, bottom) > 0 !== first ||
    side(ax, ay, bx, by, right, bottom) > 0 !== first
  );
}

function crossing(one: Spring, two: Spring): boolean {
  if (one.a === two.a || one.a === two.b || one.b === two.a || one.b === two.b) return false;
  const ax = one.a.x;
  const ay = markY(one.a);
  const bx = one.b.x;
  const by = markY(one.b);
  const cx = two.a.x;
  const cy = markY(two.a);
  const dx = two.b.x;
  const dy = markY(two.b);
  return (
    side(ax, ay, bx, by, cx, cy) > 0 !== side(ax, ay, bx, by, dx, dy) > 0 &&
    side(cx, cy, dx, dy, ax, ay) > 0 !== side(cx, cy, dx, dy, bx, by) > 0
  );
}

const behind = (link: Spring, body: Body) =>
  body !== link.a && body !== link.b && runsThrough(link.a.x, markY(link.a), link.b.x, markY(link.b), body) ? 12 : 0;

function tooClose(a: Body, b: Body): number {
  const dx = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
  const dy = Math.abs(a.y - b.y) - (a.h + b.h) / 2;
  // The grid can move each of the two by half a step.
  if (dx < GRID && dy < GRID) return OVERLAP;
  if (dx < GAP_X && dy < GAP_Y) return 2;
  // Room that is there is used: a crowd in one corner costs a little.
  return a.place === b.place ? 2 * Math.max(0, 1 - Math.hypot(a.x - b.x, a.y - b.y) / a.air) : 0;
}

/**
 * How hard a picture is to read: nodes that overlap, links that cross, links behind the words of another
 * node, and long links. With `moved` it counts only what those nodes have a part in.
 */
function trouble(bodies: readonly Body[], springs: readonly Spring[], moved: readonly Body[] = bodies): number {
  let score = 0;
  moved.forEach((a, i) => {
    for (const b of bodies) {
      if (b !== a && moved.indexOf(b) < i) score += tooClose(a, b);
    }
  });
  const touched = springs.filter((link) => moved.includes(link.a) || moved.includes(link.b));
  touched.forEach((one, i) => {
    score += Math.hypot(one.b.x - one.a.x, markY(one.b) - markY(one.a)) / (3 * one.a.air);
    for (const two of springs) {
      if (two !== one && touched.indexOf(two) < i && crossing(one, two)) score += 1;
    }
    for (const body of bodies) score += behind(one, body);
  });
  for (const link of springs) {
    if (touched.includes(link)) continue;
    for (const body of moved) score += behind(link, body);
  }
  return score;
}

const TURNS = [0, 1, 2, 3, 4, 5, 6, 7].map((turn) => [Math.cos((turn * Math.PI) / 4), Math.sin((turn * Math.PI) / 4)] as const);

/** Takes the last knots out: moves a node, or swaps two on one machine, only when the picture gets clearer. */
function untangle(bodies: readonly Body[], springs: readonly Spring[]) {
  let better: boolean;
  const keepIfBetter = (moved: readonly Body[], move: () => void) => {
    const before = moved.map(({ x, y }) => ({ x, y }));
    const old = trouble(bodies, springs, moved);
    move();
    moved.forEach(keepInside);
    if (trouble(bodies, springs, moved) < old - 0.01) better = true;
    else moved.forEach((body, index) => Object.assign(body, before[index]));
  };
  for (let pass = 0; pass < PASSES; pass += 1) {
    better = false;
    // Wide steps first, then fine ones.
    const steps = pass % 2 ? [0.5, 0.15] : [0.8, 0.3];
    bodies.forEach((a, i) => {
      for (const step of steps) {
        for (const [tx, ty] of TURNS) {
          keepIfBetter([a], () => {
            a.x += tx * step * a.air;
            a.y += ty * step * a.air;
          });
        }
      }
      for (const b of bodies.slice(i + 1)) {
        if (b.place !== a.place) continue;
        keepIfBetter([a, b], () => {
          [a.x, b.x] = [b.x, a.x];
          [a.y, b.y] = [b.y, a.y];
        });
      }
    });
    if (!better && pass % 2) break;
  }
}

/**
 * A small force layout: links pull, nodes push each other away, and each node stays on its own machine.
 * It tries a few starts, keeps the clearest picture and untangles it. There is no chance in it, so the same data and
 * size always give the same result.
 */
function compute(
  nodes: readonly LayoutNode[],
  links: ReadonlyArray<{ from: string; to: string }>,
  width: number,
  height: number,
): TopoLayout {
  const places = placeRects(width, height);
  const scale = scaleFor(width);
  const total = new Map<Place, number>();
  for (const { place } of nodes) total.set(place, (total.get(place) ?? 0) + 1);
  const pace = (place: Place) =>
    Math.sqrt((places[place].w * places[place].h) / Math.max(1, total.get(place) ?? 1));

  const run = (start: number) => {
    const count = new Map<Place, number>();
    const bodies = nodes.map((node): Body => {
      const rect = places[node.place];
      const room = { x: rect.x + PAD, y: rect.y + HEAD, w: rect.w - 2 * PAD, h: rect.h - HEAD - PAD };
      const index = count.get(node.place) ?? 0;
      count.set(node.place, index + 1);
      // A sunflower spreads the first positions evenly, without two on one spot. Each start turns it.
      const angle = index * 2.399963 + start * 0.7;
      const out = Math.sqrt((index + 0.5) / (total.get(node.place) ?? 1)) * 0.5;
      return {
        ...node,
        ...boxOf(node, scale),
        room,
        air: pace(node.place),
        x: room.x + room.w * (0.5 + Math.cos(angle) * out),
        y: room.y + room.h * (0.5 + Math.sin(angle) * out),
      };
    });
    const byId = new Map(bodies.map((body) => [body.id, body]));
    const springs = links.flatMap(({ from, to }): Spring[] => {
      const a = byId.get(from);
      const b = byId.get(to);
      return a && b ? [{ a, b, inside: a.place === b.place }] : [];
    });

    for (let round = 0; round < ROUNDS; round += 1) {
      const heat = 1 - round / ROUNDS;
      for (const { a, b, inside } of springs) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const far = Math.hypot(dx, dy) || 1;
        // Inside a machine a link has a length. Between machines it only leans a node to the right side.
        const pull = (inside ? (far - a.air * 0.85) * 0.07 : 1.6) * heat;
        a.x += (dx / far) * pull;
        a.y += (dy / far) * pull;
        b.x -= (dx / far) * pull;
        b.y -= (dy / far) * pull;
      }
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i]!;
        for (let j = i + 1; j < bodies.length; j += 1) {
          const b = bodies[j]!;
          if (a.place !== b.place) continue;
          const dx = b.x - a.x || 0.1;
          const dy = b.y - a.y || 0.1;
          const far = Math.hypot(dx, dy);
          const push = Math.min(8, (a.air / far) ** 2 * 3.2) * heat;
          a.x -= (dx / far) * push;
          a.y -= (dy / far) * push;
          b.x += (dx / far) * push;
          b.y += (dy / far) * push;
          separate(a, b, 0.6);
        }
      }
      clearLinks(bodies, springs, 1);
      bodies.forEach(keepInside);
    }
    for (let round = 0; round < SETTLE; round += 1) {
      if (round < SETTLE / 2) clearLinks(bodies, springs, 0.4);
      for (let i = 0; i < bodies.length; i += 1) {
        for (let j = i + 1; j < bodies.length; j += 1) {
          if (bodies[i]!.place === bodies[j]!.place) separate(bodies[i]!, bodies[j]!, 1);
        }
      }
      bodies.forEach(keepInside);
    }
    return { bodies, springs, score: trouble(bodies, springs) };
  };

  let best = run(0);
  for (let start = 1; start < STARTS; start += 1) {
    const next = run(start);
    if (next.score < best.score) best = next;
  }
  untangle(best.bodies, best.springs);

  const spots = new Map(
    best.bodies.map((body) => {
      const left = Math.round((body.x - body.w / 2) / GRID) * GRID;
      const top = Math.round((body.y - body.h / 2) / GRID) * GRID;
      const spot: Spot = {
        left,
        top,
        w: body.w,
        h: body.h,
        mark: body.mark,
        x: left + body.w / 2,
        y: top + body.mark / 2,
      };
      return [body.id, spot];
    }),
  );
  return { places, spots };
}

const KEPT = 8;
const kept = new Map<string, TopoLayout>();

/** The layout for this data and size. The last few are kept, so opening the screen again costs nothing. */
export function layoutTopology(...[nodes, links, width, height]: Parameters<typeof compute>): TopoLayout {
  const key = JSON.stringify([
    width,
    height,
    nodes.map(({ id, kind, place, name, words }) => [id, kind, place, name, words]),
    links.map(({ from, to }) => [from, to]),
  ]);
  const old = kept.get(key);
  if (old) return old;
  const layout = compute(nodes, links, width, height);
  kept.set(key, layout);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return layout;
}

/** Where the line from `from` reaches the box of `to`, `room` pixels before it. Null when the two are too close for a mark. */
export function entryOf(from: Spot, to: Spot, room: number): { x: number; y: number; angle: number } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let t = 0;
  if (dx) t = Math.max(t, ((dx > 0 ? to.left - room : to.left + to.w + room) - from.x) / dx);
  if (dy) t = Math.max(t, ((dy > 0 ? to.top - room : to.top + to.h + room) - from.y) / dy);
  if (t <= 0 || t >= 1) return null;
  return { x: from.x + dx * t, y: from.y + dy * t, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}

const crosses = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export interface Tag extends Rect {
  id: string;
  text: string;
}

/**
 * Puts the words of a link on its line, at the place where they cover the least. Words that would lie
 * under something are left out, unless they must be seen.
 */
export function placeTags(
  wanted: ReadonlyArray<{ id: string; from: Spot; to: Spot; text: string; must: boolean }>,
  taken: readonly Rect[],
): Tag[] {
  const tags: Tag[] = [];
  for (const { id, from, to, text, must } of wanted) {
    const w = Math.ceil(text.length * CHARACTER) + 8;
    const h = LINE;
    let best: Rect | null = null;
    let least = Infinity;
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8]) {
      const x = Math.round(from.x + (to.x - from.x) * t - w / 2);
      const y = Math.round(from.y + (to.y - from.y) * t - h / 2);
      const rect = { x, y, w, h };
      const hits =
        taken.filter((other) => crosses(rect, other)).length + 2 * tags.filter((other) => crosses(rect, other)).length;
      if (hits < least) {
        best = rect;
        least = hits;
      }
      if (!hits) break;
    }
    if (best && (must || !least)) tags.push({ id, text, ...best });
  }
  return tags;
}

/** The nearest node in the direction of an arrow key. */
export function neighbour(
  key: string,
  from: { x: number; y: number },
  spots: ReadonlyArray<{ id: string; x: number; y: number }>,
): string | null {
  const [vx, vy] =
    key === 'ArrowLeft' ? [-1, 0] : key === 'ArrowRight' ? [1, 0] : key === 'ArrowUp' ? [0, -1] : key === 'ArrowDown' ? [0, 1] : [0, 0];
  if (!vx && !vy) return null;
  let best: string | null = null;
  let least = Infinity;
  for (const { id, x, y } of spots) {
    const ahead = (x - from.x) * vx + (y - from.y) * vy;
    if (ahead <= 1) continue;
    const aside = Math.abs((x - from.x) * vy) + Math.abs((y - from.y) * vx);
    // The arrow goes where it points. What lies more to the side is only for when nothing is ahead.
    const cost = ahead + aside * 2 + (aside > ahead ? 1e6 : 0);
    if (cost < least) {
      best = id;
      least = cost;
    }
  }
  return best;
}
