import type { Ask, Held } from './asks';

/* Where everything sits in the gate graphic. Pure numbers, so it can be tested without a screen. */

/** A row has a title and two lines. Where the title is set larger, it needs more. */
const ROW = 64;
const WIDE_ROW = 80;
const WIDE = 1200;
const NODE = 40;
const NODE_GAP = 8;
/** Thickness of the band for one held piece of work, in the smallest layout. */
const BAND = 12;

export interface GateNode {
  held: Held;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface GateBand {
  key: string;
  path: string;
  side: 'before' | 'behind';
}
export interface GateRow {
  /** The answer itself, for an ask that is not known to hold other work. */
  self: Omit<GateNode, 'held'> | null;
  ask: Ask;
  top: number;
  height: number;
  middle: number;
  nodes: GateNode[];
  bands: GateBand[];
}
export interface GateLayout {
  rowWidth: number;
  gate: number;
  /** Left edges of the steps behind the gate. */
  steps: number[];
  height: number;
  rows: GateRow[];
}

const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

/** A band that keeps its thickness at both ends and bends between them. */
export function band(
  [x1, y1, h1]: readonly [number, number, number],
  [x2, y2, h2]: readonly [number, number, number],
): string {
  const bend = (x1 + x2) / 2;
  const n = (value: number) => Math.round(value * 10) / 10;
  return (
    `M${n(x1)} ${n(y1)}C${n(bend)} ${n(y1)} ${n(bend)} ${n(y2)} ${n(x2)} ${n(y2)}` +
    `V${n(y2 + h2)}C${n(bend)} ${n(y2 + h2)} ${n(bend)} ${n(y1 + h1)} ${n(x1)} ${n(y1 + h1)}Z`
  );
}

export function gateLayout(asks: readonly Ask[], width: number, height: number): GateLayout {
  const rowWidth = Math.round(between(264, width * 0.42, 600));
  const gate = Math.round(rowWidth + between(40, width * 0.08, 160));
  const depth = Math.max(1, ...asks.flatMap((ask) => ask.holds?.map((item) => item.depth) ?? []));
  const lead = between(32, width * 0.05, 120);
  const step = (width - gate) / depth;
  const nodeWidth = Math.max(80, step - lead);
  const steps = Array.from({ length: depth }, (_, index) => Math.round(gate + index * step + lead));

  const needs = asks.map((ask) => {
    const most = steps.map(
      (_, i) => (ask.holds ?? []).filter((item) => item.depth === i + 1).length,
    );
    return Math.max(
      width >= WIDE ? WIDE_ROW : ROW,
      Math.max(0, ...most) * (NODE + NODE_GAP) + NODE_GAP,
    );
  });
  const need = needs.reduce((sum, value) => sum + value, 0);
  // A tall screen draws the whole graphic larger, so the bands stay comparable.
  const grow = between(1, height / Math.max(1, need), 3);
  const [nodeHigh, gap, thick] = [NODE, NODE_GAP, BAND].map((size) => Math.round(size * grow)) as [
    number,
    number,
    number,
  ];

  let top = 0;
  const rows = asks.map((ask, index): GateRow => {
    const high = Math.floor(needs[index]! * grow);
    const middle = top + high / 2;
    const nodes = steps.flatMap((x, at) => {
      const here = (ask.holds ?? []).filter((item) => item.depth === at + 1);
      const pile = here.length * (nodeHigh + gap) - gap;
      return here.map((held, i): GateNode => ({
        held,
        x,
        y: middle - pile / 2 + i * (nodeHigh + gap),
        width: nodeWidth,
        height: nodeHigh,
      }));
    });
    const find = new Map(nodes.map((node) => [node.held.id, node]));
    const all = (ask.holds ?? []).length * thick;
    const bands: GateBand[] = [];
    if (all) {
      const start = middle - all / 2;
      bands.push({
        key: 'ask',
        side: 'before',
        path: band([rowWidth, start, all], [gate, start, all]),
      });
      const first = nodes.filter((node) =>
        node.held.after.includes(ask.id.slice(ask.id.indexOf(':') + 1)),
      );
      const share = all / Math.max(1, first.length);
      first.forEach((node, i) =>
        bands.push({
          key: `gate-${node.held.id}`,
          side: 'behind',
          path: band([gate, start + i * share, share], [node.x, node.y, node.height]),
        }),
      );
      for (const node of nodes) {
        const from = node.held.after
          .map((id) => find.get(id))
          // A loop in the data would draw a band back to where it came from.
          .filter((item) => item !== undefined && item.held.depth < node.held.depth) as GateNode[];
        from.forEach((parent, i) => {
          const part = node.height / from.length;
          bands.push({
            key: `${parent.held.id}-${node.held.id}`,
            side: 'behind',
            path: band(
              [parent.x + parent.width, parent.y + (parent.height - thick) / 2, thick],
              [node.x, node.y + i * part, part],
            ),
          });
        });
      }
    }
    const self = all
      ? null
      : { x: steps[0]!, y: middle - nodeHigh / 2, width: nodeWidth, height: nodeHigh };
    const row = { ask, top, height: high, middle, nodes, bands, self };
    top += high;
    return row;
  });
  return { rowWidth, gate, steps, height: Math.max(top, rows.length ? 0 : height), rows };
}
