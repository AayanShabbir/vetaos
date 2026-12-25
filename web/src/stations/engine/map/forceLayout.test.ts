import { describe, expect, it } from 'vitest';
import { entryOf, layoutTopology, neighbour, placeTags, type Spot } from './forceLayout';
import { buildAgents } from './mapModel';
import { buildCalls, buildNodes } from './topologyModel';

const agents = buildAgents();
const nodes = buildNodes(agents).map((node) => ({ ...node, words: node.agent ? [node.agent.stateLabel] : [] }));
const links = buildCalls(new Set());

describe('the force layout', () => {
  it.each([
    [688, 584],
    [696, 560],
    [1424, 560],
    [1480, 560],
    [784, 632],
    [880, 720],
    [1040, 800],
    [1264, 792],
    [1784, 1160],
  ])('at %i by %i keeps each node on its own machine and lays no two on top of each other', (width, height) => {
    const { places, spots } = layoutTopology(nodes, links, width, height);
    expect(spots.size).toBe(nodes.length);
    for (const node of nodes) {
      const { left, top, w, h } = spots.get(node.id)!;
      const room = places[node.place];
      expect(left).toBeGreaterThanOrEqual(room.x);
      expect(top).toBeGreaterThanOrEqual(room.y);
      expect(left + w).toBeLessThanOrEqual(room.x + room.w);
      expect(top + h).toBeLessThanOrEqual(room.y + room.h);
    }
    const all = [...spots.entries()];
    const hits = all.flatMap(([a, p], i) =>
      all
        .slice(i + 1)
        .filter(([, q]) => p.left < q.left + q.w && p.left + p.w > q.left && p.top < q.top + q.h && p.top + p.h > q.top)
        .map(([b]) => `${a} on ${b}`),
    );
    expect(hits).toEqual([]);
  });

  it('gives the same picture for the same data and size', () => {
    const first = layoutTopology(nodes, links, 784, 632);
    expect(layoutTopology(nodes, links, 784, 632)).toBe(first);
    // Enough other sizes to push the first one out, so it is worked out again.
    for (let width = 800; width < 880; width += 8) layoutTopology(nodes, links, width, 632);
    const again = layoutTopology(nodes, links, 784, 632);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });
});

describe('the words on a link', () => {
  const spot = (x: number, y: number): Spot => ({ x, y, left: x - 12, top: y - 12, w: 24, h: 24, mark: 24 });
  const wall = [{ x: 0, y: 0, w: 400, h: 400 }];

  it('leaves out words that would lie under a node, but never a fault', () => {
    const line = { from: spot(0, 100), to: spot(300, 100), text: '14 ms' };
    expect(placeTags([{ ...line, id: 'a', must: false }], [])).toHaveLength(1);
    expect(placeTags([{ ...line, id: 'a', must: false }], wall)).toHaveLength(0);
    expect(placeTags([{ ...line, id: 'a', must: true }], wall)).toHaveLength(1);
  });
});

describe('the arrow of a link', () => {
  const spot = (x: number, y: number): Spot => ({ x, y, left: x - 30, top: y - 12, w: 60, h: 40, mark: 24 });

  it('stops before the box of the node that is called, words included', () => {
    expect(entryOf(spot(0, 0), spot(300, 0), 3)).toEqual({ x: 267, y: 0, angle: 0 });
    // From below it stops under the words, not under the mark.
    expect(entryOf(spot(0, 300), spot(0, 0), 3)).toEqual({ x: 0, y: 31, angle: -90 });
    expect(entryOf(spot(0, 0), spot(20, 0), 3)).toBeNull();
  });
});

describe('the arrow keys', () => {
  const spots = [
    { id: 'left', x: 0, y: 100 },
    { id: 'middle', x: 100, y: 100 },
    { id: 'far', x: 300, y: 110 },
    { id: 'below', x: 110, y: 200 },
  ];

  it('go to the nearest node in that direction, and nowhere at the edge', () => {
    const from = { x: 100, y: 100 };
    expect(neighbour('ArrowLeft', from, spots)).toBe('left');
    expect(neighbour('ArrowRight', from, spots)).toBe('far');
    expect(neighbour('ArrowDown', from, spots)).toBe('below');
    expect(neighbour('ArrowUp', from, spots)).toBeNull();
    expect(neighbour('Enter', from, spots)).toBeNull();
  });
});
