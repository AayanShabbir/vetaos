import {
  COL_GAP,
  CONSTELLATION_COL_GAP,
  NODE_H,
  NODE_W,
  NODES_TOP_Y,
  ROW_GAP,
  WORLD_PAD,
  type PipelineLayoutResult,
} from '../../../../data/savant';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export const HEADER_HEIGHT = 40;
const HEADER_GAP = 16;
const CARD_LEAST = 120;
const CARD_MOST = 288;
/** The tallest card also shows the last lines the task wrote. */
export const CARD_TALL = 256;
const CARD_HIGH = 144;
const CARD_LOW = 128;
const GAP_LEAST = 20;
const PITCH_MOST = 480;
const ROW_PITCH_MOST = 384;

/**
 * The store lays tasks out on a fixed grid. This maps that grid onto the room there is, so the cards
 * change their width and not the size of their text.
 */
export interface Projection {
  cardW: number;
  cardH: number;
  width: number;
  height: number;
  left: (layoutX: number) => number;
  top: (layoutY: number) => number;
  /** Back to the store's grid, for a card that was moved by hand. */
  toLayout: (x: number, y: number) => Point;
}

export function project(
  layout: PipelineLayoutResult,
  room: { width: number; height: number },
): Projection {
  const step = NODE_W + (layout.layoutMode === 'constellation' ? CONSTELLATION_COL_GAP : COL_GAP);
  const rowStep = NODE_H + ROW_GAP;
  const columns = Math.max(1, layout.colHeaders.length);
  const lowest = Math.max(NODES_TOP_Y, ...layout.nodes.map((node) => node.y));
  const rows = Math.max(1, Math.ceil((lowest - NODES_TOP_Y) / rowStep - 0.01) + 1);

  const even = (room.width + GAP_LEAST) / columns;
  const pitch = Math.min(PITCH_MOST, Math.max(CARD_LEAST + GAP_LEAST, even));
  const cardW = Math.round(Math.min(CARD_MOST, pitch - GAP_LEAST, Math.max(pitch * 0.74, 208)));
  const body = room.height - HEADER_HEIGHT - HEADER_GAP;
  const high = [CARD_TALL, CARD_HIGH].find((size) => body >= rows * (size + 24));
  const cardH = high === CARD_TALL && cardW < 232 ? CARD_HIGH : (high ?? CARD_LOW);
  const rowPitch = Math.min(ROW_PITCH_MOST, Math.max(cardH + 12, (body + 24) / rows));
  const kx = pitch / step;
  const ky = rowPitch / rowStep;
  const spareY = Math.max(0, body - (rows - 1) * rowPitch - cardH);
  const head = HEADER_HEIGHT + HEADER_GAP + spareY * 0.4;
  return {
    cardW,
    cardH,
    width: (columns - 1) * pitch + cardW,
    height: head + (rows - 1) * rowPitch + cardH,
    left: (x) => Math.round((x - WORLD_PAD) * kx),
    top: (y) => Math.round((y - NODES_TOP_Y) * ky + head),
    toLayout: (x, y) => ({
      x: Math.round(x / kx + WORLD_PAD),
      y: Math.round((y - head) / ky + NODES_TOP_Y),
    }),
  };
}

/** Level and upright lines only: out at the right, in at the left. A link that goes back runs above. */
export function edgePoints(from: Box, to: Box): Point[] {
  const start = { x: from.x + from.w, y: from.y + from.h / 2 };
  const end = { x: to.x, y: to.y + to.h / 2 };
  if (end.x > start.x + 8) {
    if (Math.abs(end.y - start.y) < 1) return [start, { x: end.x, y: start.y }];
    // A wide gap turns close to the target, so that the time of the wait has a level line to stand on.
    const gap = end.x - start.x;
    const middle = Math.round(gap >= 80 ? end.x - 32 : start.x + gap / 2);
    return [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
  }
  const over = Math.min(from.y, to.y) - 12;
  const out = from.x + from.w / 2;
  const into = to.x + to.w / 2;
  return [
    { x: out, y: from.y },
    { x: out, y: over },
    { x: into, y: over },
    { x: into, y: to.y },
  ];
}

export const pathOf = (points: readonly Point[]) =>
  points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join('');

export function lengthOf(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += Math.abs(points[i]!.x - points[i - 1]!.x) + Math.abs(points[i]!.y - points[i - 1]!.y);
  }
  return sum;
}

/** The stretch of a path between two distances, for a packet and its tail. */
export function stretch(points: readonly Point[], from: number, to: number): Point[] {
  const out: Point[] = [];
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const size = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const at = (distance: number) => {
      const share = size ? (distance - walked) / size : 0;
      return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
    };
    if (walked + size >= from && walked <= to) {
      if (!out.length) out.push(at(Math.max(from, walked)));
      out.push(at(Math.min(to, walked + size)));
    }
    walked += size;
  }
  return out;
}
