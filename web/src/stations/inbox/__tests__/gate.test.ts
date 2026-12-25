import { describe, expect, it } from 'vitest';
import type { Ask } from '../asks';
import { gateLayout } from '../gate';

const held = (id: string, after: string[], depth: number) => ({
  id,
  title: id,
  who: null,
  after,
  depth,
});
const ask = (id: string, holds: Ask['holds'] = []) => ({ id, holds }) as unknown as Ask;
const queue = [
  ask('plan:P', [held('A', ['P'], 1), held('B', ['P'], 1), held('C', ['A', 'B'], 2)]),
  ask('gate:G', [held('D', ['G'], 1)]),
  ask('pull:x#1'),
];

describe('gateLayout', () => {
  it.each([
    [600, 300],
    [830, 520],
    [2100, 1200],
  ])('keeps everything inside %i by %i, without overlap', (width, height) => {
    const layout = gateLayout(queue, width, height);
    const nodes = layout.rows.flatMap((row) => row.nodes);
    expect(nodes).toHaveLength(4);
    for (const node of nodes) expect(node.x + node.width).toBeLessThanOrEqual(width);
    layout.rows.reduce((end, row) => {
      expect(row.top).toBeGreaterThanOrEqual(end);
      for (const node of row.nodes) {
        expect(node.y).toBeGreaterThanOrEqual(row.top);
        expect(node.y + node.height).toBeLessThanOrEqual(row.top + row.height);
      }
      return row.top + row.height;
    }, 0);
  });

  it('draws no band back in a loop, and finds an ask whose id has a colon', () => {
    const loop = [ask('gate:x:1', [held('A', ['x:1', 'B'], 1), held('B', ['A'], 2)])];
    const { rows } = gateLayout(loop, 830, 520);
    expect(rows[0]!.bands.map((item) => item.key)).toEqual(['ask', 'gate-A', 'A-B']);
  });

  it('draws the answer itself where no held work is known', () => {
    const { rows } = gateLayout([...queue, ask('request:r', null)], 830, 520);
    expect(rows.map((row) => row.self !== null)).toEqual([false, false, true, true]);
  });

  it('draws a band to each held task, and none for an ask that holds nothing', () => {
    const { rows } = gateLayout(queue, 830, 520);
    expect(rows[0]!.bands.map((item) => item.key)).toEqual([
      'ask',
      'gate-A',
      'gate-B',
      'A-C',
      'B-C',
    ]);
    expect(rows[2]!.bands).toHaveLength(0);
  });

  it('gives a scroll height instead of squeezing a long queue', () => {
    const many = Array.from({ length: 30 }, (_, index) => ask(`request:${index}`));
    expect(gateLayout(many, 830, 520).height).toBe(30 * 64);
  });
});
