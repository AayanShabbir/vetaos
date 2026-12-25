import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Wire, type WireHandle } from './Wire';
import { crew } from '../../lab/parts/samples';
import { layoutWire, markPoint, pathLength, pointAt, rankNodes } from './wireLayout';

const link = (from: string, to: string) => ({ id: `${from}-${to}`, from, to });
const ids = ['a', 'b', 'c', 'd'];
const links = [link('a', 'b'), link('b', 'c'), link('a', 'c'), link('c', 'd'), link('d', 'a')];

describe('wire layout', () => {
  it('ranks by the longest way and finds the link that closes a loop', () => {
    const { rank, loops } = rankNodes(ids, links);
    expect(ids.map((id) => rank.get(id))).toEqual([0, 1, 2, 3]);
    expect([...loops]).toEqual(['d-a']);
  });

  it.each([140, 360, 700, 1600, 3400])('keeps nodes apart and inside, at %i px', (width) => {
    const { boxes, paths, height } = layoutWire(ids, links, width, 112);
    const all = [...boxes.values()];
    expect(all).toHaveLength(4);
    for (const [index, box] of all.entries()) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(width);
      expect(box.y + box.h).toBeLessThanOrEqual(height);
      for (const other of all.slice(index + 1)) {
        const apart =
          box.x + box.w <= other.x ||
          other.x + other.w <= box.x ||
          box.y + box.h <= other.y ||
          other.y + other.h <= box.y;
        expect(apart).toBe(true);
      }
    }
    expect(paths.size).toBe(links.length);
    for (const path of paths.values()) {
      for (const [index, point] of path.entries()) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(width);
        expect(point.y).toBeLessThanOrEqual(height);
        const before = path[index - 1];
        if (before) expect(before.x === point.x || before.y === point.y).toBe(true);
      }
    }
  });

  it('goes from ranks beside each other to ranks below each other to one node on each line', () => {
    expect([900, 360, 140].map((width) => layoutWire(ids, links, width).mode)).toEqual([
      'flow',
      'stack',
      'rail',
    ]);
  });

  it('never leads a wire through a node or with a kink, also in a dense graph', () => {
    const names = crew.nodes.map((node) => node.id);
    for (let width = 320; width < 3400; width += 40) {
      const { boxes, paths, mode } = layoutWire(names, crew.edges, width, 112);
      if (mode === 'rail') continue;
      for (const [edge, path] of paths) {
        for (let i = 1; i < path.length; i += 1) {
          const [a, b] = [path[i - 1]!, path[i]!];
          expect(pathLength([a, b]), `kink in ${edge} at ${width}px`).toBeGreaterThan(1);
          for (const [id, box] of boxes) {
            const inside =
              Math.max(a.x, b.x) > box.x &&
              Math.min(a.x, b.x) < box.x + box.w &&
              Math.max(a.y, b.y) > box.y &&
              Math.min(a.y, b.y) < box.y + box.h;
            expect(inside, `${edge} through ${id} at ${width}px`).toBe(false);
          }
        }
      }
    }
  });

  it('puts the mark of a broken wire on its longest piece', () => {
    expect(
      markPoint([
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 40 },
        { x: 12, y: 40 },
      ]),
    ).toEqual({ x: 6, y: 20 });
  });

  it('leaves out links to nodes that are not there', () => {
    expect(layoutWire(['a'], [link('a', 'ghost'), link('ghost', 'a')], 500).paths.size).toBe(0);
    expect(layoutWire([], links, 500).height).toBe(0);
  });

  it('walks along a path', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    expect(pathLength(path)).toBe(20);
    expect(pointAt(path, 15)).toEqual({ x: 10, y: 5 });
    expect(pointAt(path, 99)).toEqual({ x: 10, y: 10 });
  });
});

describe('Wire', () => {
  afterEach(() => vi.restoreAllMocks());

  const nodes = ids.map((id) => ({ id, label: `node ${id}` }));

  it('lists its links in words', () => {
    render(
      <Wire
        label="Agents"
        nodes={nodes}
        edges={[
          link('a', 'b'),
          { ...link('b', 'c'), signal: { tone: 'fail', word: 'link broken' } },
        ]}
      />,
    );
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'node a to node b',
      'node b to node c: link broken',
    ]);
  });

  it('sends nothing by itself, and a packet only for an edge that exists', () => {
    const frame = vi.spyOn(window, 'requestAnimationFrame');
    const ref = createRef<WireHandle>();
    render(<Wire ref={ref} label="Agents" nodes={nodes} edges={links} />);
    expect(frame).not.toHaveBeenCalled();
    expect(ref.current!.pulse('nowhere')).toBe(false);
    expect(frame).not.toHaveBeenCalled();
    expect(ref.current!.pulse('a-b')).toBe(true);
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it('has buttons only when nodes can be picked', () => {
    const onPick = vi.fn();
    const { rerender } = render(<Wire label="Agents" nodes={nodes} edges={links} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<Wire label="Agents" nodes={nodes} edges={links} onPick={onPick} picked="b" />);
    fireEvent.click(screen.getByRole('button', { name: /node a/ }));
    expect(onPick).toHaveBeenCalledWith('a');
    expect(screen.getByRole('button', { name: /node b/ })).toHaveAttribute('aria-pressed', 'true');
  });
});
