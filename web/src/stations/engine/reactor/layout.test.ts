import { describe, expect, it } from 'vitest';
import {
  answerOf,
  arrange,
  brightness,
  cellsFor,
  coreOf,
  layoutArcs,
  percentText,
  rateText,
  ringRadius,
  TAU,
  timeText,
} from './layout';
import { parseColor } from './palette';
import { placeLabels } from './placeLabels';
import type { ReactorState, ReactorTool } from './types';

const tool = (id: string, over: Partial<ReactorTool> = {}): ReactorTool => ({
  id,
  name: id.toUpperCase(),
  share: 0.25,
  active: 0,
  eventsPerSecond: 0,
  state: 'idle',
  lastEventAt: null,
  limitLeft: null,
  ...over,
});
const state = (tools: ReactorTool[], over: Partial<ReactorState> = {}): ReactorState => ({
  source: { state: 'sample', asOf: null },
  tools,
  stages: null,
  alive: 0,
  ...over,
});

describe('layoutArcs', () => {
  it('gives a tool its share of the scale', () => {
    const { slots, scale } = layoutArcs([tool('a', { share: 0.5 }), tool('b'), tool('c')]);
    expect(scale).toBeCloseTo(TAU);
    expect((slots[0]!.from + slots[0]!.to) / 2).toBeCloseTo(TAU / 4);
    expect(slots[1]!.from).toBeGreaterThan(slots[0]!.to);
  });

  it('keeps zero and unknown shares off the scale, so a tick stays 1%', () => {
    const { slots, scale } = layoutArcs([
      tool('zero', { share: 0 }),
      tool('all', { share: 1 }),
      tool('none', { share: null }),
    ]);
    const all = slots.find((slot) => slot.id === 'all')!;
    expect(scale).toBeLessThan(TAU);
    expect(all.to).toBeLessThan(scale);
    expect(slots.filter((slot) => slot.from >= scale).map((slot) => slot.id)).toEqual([
      'zero',
      'none',
    ]);
    expect(slots.find((slot) => slot.id === 'none')!.measured).toBe(false);
  });

  it('leaves work that no tool explains as an empty part of the ring', () => {
    const { slots } = layoutArcs([tool('a', { share: 0.5 })]);
    expect(slots[0]!.to).toBeLessThan(TAU / 2);
  });

  it('has no scale when nothing is measured, and never draws more than twelve', () => {
    const many = Array.from({ length: 15 }, (_, i) => tool(`t${i}`, { share: null }));
    const { slots, scale } = layoutArcs(many);
    expect(scale).toBe(0);
    expect(slots).toHaveLength(12);
    expect(layoutArcs([]).slots).toEqual([]);
  });

  it('never overlaps, even when the shares are too large', () => {
    const { slots } = layoutArcs([
      tool('a', { share: 0.9 }),
      tool('b', { share: 0.9 }),
      tool('c', { share: 0.001 }),
    ]);
    slots.reduce((end, slot) => {
      expect(slot.from).toBeGreaterThan(end);
      expect(slot.to).toBeGreaterThan(slot.from);
      return slot.to;
    }, 0);
    expect(slots.at(-1)!.to).toBeLessThan(TAU);
  });
});

describe('words and numbers', () => {
  it('names the worst state', () => {
    const busy = tool('a', { state: 'running', active: 1 });
    expect(coreOf(state([busy], { alive: 1 }))).toMatchObject({ word: 'Running', count: '1' });
    expect(
      coreOf(
        state([busy, tool('b', { state: 'waiting' }), tool('c', { state: 'failed' })], {
          alive: 1,
        }),
      ).word,
    ).toBe('Failed');
    expect(coreOf(state([busy], { alive: null }))).toMatchObject({ word: 'Unknown', count: '—' });
    expect(coreOf(state([tool('a')])).word).toBe('Idle');
    expect(coreOf(state([]))).toMatchObject({ word: 'Idle' });
  });

  it('answers in words', () => {
    const tools = [
      tool('a', { state: 'running', active: 2 }),
      tool('b', { state: 'waiting', active: 1 }),
    ];
    expect(answerOf(state(tools, { alive: 3 }))).toEqual({
      work: 'Working: 3 runs on A and B.',
      wrong: [{ state: 'waiting', text: 'B needs you' }],
    });
    expect(answerOf(state([tool('a')]))).toEqual({
      work: 'Idle. Nothing is running.',
      wrong: [],
    });
    expect(answerOf(state([tool('a', { state: 'unknown' })], { alive: null })).work).toMatch(
      /not known/,
    );
    expect(
      answerOf(state(tools, { alive: 3, source: { state: 'stale', asOf: null } })).work,
    ).toMatch(/^At the last reading: working/);
  });

  it('never turns unknown into 0', () => {
    expect(percentText(null)).toBe('Not known');
    expect(rateText(Number.NaN)).toBe('Not known');
    expect(timeText(null, null)).toBe('Not known');
    expect(percentText(0)).toBe('0%');
    expect(percentText(0.004)).toBe('<1%');
  });

  it('counts in tens and units', () => {
    expect(cellsFor(47)).toEqual({ tens: 4, units: 7 });
    expect(cellsFor(250)).toEqual({ tens: 9, units: 9 });
  });

  it('gets brighter with more events, and stays inside 0 to 1', () => {
    expect(brightness(Number.NaN)).toBe(0);
    expect(brightness(1)).toBeGreaterThan(0);
    expect(brightness(10)).toBeGreaterThan(brightness(1));
    expect(brightness(1e6)).toBe(1);
  });

  it('reads token colours as linear light', () => {
    expect(parseColor('#fff')).toEqual([1, 1, 1]);
    expect(parseColor(' #7fe3ff ')![2]).toBe(1);
    expect(parseColor('rgb(0 0 0 / 50%)')).toEqual([0, 0, 0]);
    expect(parseColor('var(--x)')).toBeNull();
  });
});

describe('placeLabels', () => {
  const frame = { width: 800, height: 600 };
  const ring = (n: number, r = 200) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU + 0.1;
      return { x: 400 + Math.sin(a) * r, y: 300 - Math.cos(a) * r, width: 90, height: 32 };
    });

  it.each([1, 3, 8, 12])('keeps %i labels off the ring and off each other', (n) => {
    const boxes = ring(n);
    const places = placeLabels(boxes, frame, 214);
    places.forEach((a, i) => {
      const { width, height } = boxes[i]!;
      const nearX = Math.max(a.left, Math.min(400, a.left + width));
      const nearY = Math.max(a.top, Math.min(300, a.top + height));
      expect(Math.hypot(nearX - 400, nearY - 300)).toBeGreaterThan(200);
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.top + height).toBeLessThanOrEqual(600);
      places.slice(i + 1).forEach((b) => {
        const apart = Math.abs(a.top - b.top) >= height || Math.abs(a.left - b.left) >= width;
        expect(apart).toBe(true);
      });
    });
  });
});

describe('arrange', () => {
  it('puts the words beside a wide panel and above a tall one', () => {
    expect(arrange(1408, 790).beside).toBe(true);
    expect(arrange(345, 460).beside).toBe(false);
  });

  it('opens the table by itself only when the ring stays as large', () => {
    expect(arrange(3400, 1370)).toEqual({ beside: true, table: true });
    expect(arrange(1530, 1300).table).toBe(false);
    expect(ringRadius(2400, 1370)).toBe(ringRadius(1800, 1370));
  });
});
