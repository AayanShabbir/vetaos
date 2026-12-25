import { describe, expect, it } from 'vitest';
import {
  answerOf,
  arrange,
  brightness,
  cellsFor,
  coreOf,
  coreText,
  layoutArcs,
  percentText,
  rateText,
  ringRadius,
  STAGES,
  TAU,
  timeText,
} from './layout';
import { parseColor } from './palette';
import { needsOneLine, placeLabels, placeMarks } from './placeLabels';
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
    expect(coreOf(state([tool('a')]))).toMatchObject({ state: 'idle', count: '0' });
    expect(coreOf(state([]))).toMatchObject({ state: 'idle', count: '0' });
  });

  it('counts in the core what the word under it names, never the runs of another state', () => {
    const waits = [
      tool('a', { state: 'waiting', active: 1 }),
      tool('b', { state: 'waiting', active: 1 }),
    ];
    const stages = { waiting: 1, running: 0, checking: 0, needsYou: 2, doneToday: 14 };
    const read = (tools: ReactorTool[], over: Partial<ReactorState> = {}) => {
      const { count, word } = coreOf(state(tools, { alive: 2, ...over }));
      return `${count} ${word}`;
    };
    expect(read([...waits, tool('c', { state: 'failed' })], { stages })).toBe('1 Failed');
    expect(read(waits, { stages: { ...stages, needsYou: 5 } })).toBe('5 Waiting');
    expect(read([tool('a', { active: 2, state: 'running' }), tool('b')])).toBe('2 Running');
    expect(read([tool('a', { state: 'signed-out' }), tool('b')])).toBe('1 Sign-in');
    expect(read([tool('a', { state: 'unknown' })])).toBe('1 Unknown');
    expect(read([tool('a', { state: 'unknown' })], { alive: null })).toBe('— Unknown');
    expect(read([tool('a', { state: 'failed' })], { alive: null })).toBe('1 Failed');
    expect(read([tool('a')], { alive: 0 })).toBe('0 Running');
    // "Waiting" in the core is for the owner, so the work that waits for its turn has another word.
    expect(STAGES.map((stage) => stage.label)).not.toContain('Waiting');
  });

  it('answers in words', () => {
    const tools = [
      tool('a', { state: 'running', active: 2 }),
      tool('b', { state: 'waiting', active: 1 }),
    ];
    expect(answerOf(state(tools, { alive: 3 }))).toEqual({
      needs: 'B needs you.',
      work: 'Working: 2 runs on A.',
      wrong: [],
    });
    expect(answerOf(state([tool('a')]))).toEqual({
      needs: null,
      work: 'Idle. Nothing is running.',
      wrong: [],
    });
    expect(answerOf(state([tool('a', { state: 'unknown' })], { alive: null })).work).toMatch(
      /not known/,
    );
    const stale = { alive: 3, source: { state: 'stale', asOf: null } } as const;
    expect(answerOf(state(tools, stale)).needs).toBe('At the last reading: B needs you.');
    expect(answerOf(state(tools.slice(0, 1), stale)).work).toMatch(/^At the last reading: working/);
  });

  it('says who needs the owner first, and does not call a run that waits work', () => {
    const waits = ['claude', 'hermes'].map((id) => tool(id, { state: 'waiting', active: 1 }));
    const stages = { waiting: 1, running: 0, checking: 0, needsYou: 2, doneToday: 14 };
    const say = (tools: ReactorTool[], over: Partial<ReactorState> = {}) => {
      const { needs, work } = answerOf(state(tools, { alive: 2, stages, ...over }));
      return `${needs} ${work}`;
    };
    expect(say(waits)).toBe('CLAUDE and HERMES need you. 2 runs wait.');
    expect(say(waits, { alive: 3 })).toBe('CLAUDE and HERMES need you. 3 runs are alive.');
    expect(say(waits, { stages: null })).toBe('CLAUDE and HERMES need you. 2 runs are alive.');
    expect(say(waits, { alive: null })).toMatch(/need you\. It is not known/);
    expect(say(waits, { alive: 0 })).toMatch(/need you\. Nothing is running\.$/);
    // Asked for by a request that no tool names.
    expect(
      say([tool('a', { state: 'running', active: 1 })], {
        alive: 1,
        stages: { ...stages, needsYou: 1, running: 1 },
      }),
    ).toBe('1 request needs you. Working: 1 run on A.');
    // Said once: not again in the list of what is wrong.
    const { wrong } = answerOf(state([...waits, tool('c', { state: 'failed' })], { stages }));
    expect(wrong).toEqual([{ state: 'failed', text: 'C failed' }]);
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
    const [red, green, blue] = parseColor(' #7fe3ff ')!;
    // Not 0.498 and 0.890, which are the same numbers before they are light.
    expect(red).toBeCloseTo(0.2122, 3);
    expect(green).toBeCloseTo(0.7682, 3);
    expect(blue).toBe(1);
    expect(parseColor('rgb(0 0 0 / 50%)')).toEqual([0, 0, 0]);
    expect(parseColor('var(--x)')).toBeNull();
  });
});

type Box = { left: number; top: number; width: number; height: number };
const meet = (a: Box, b: Box) =>
  a.left < b.left + b.width - 0.01 &&
  b.left < a.left + a.width - 0.01 &&
  a.top < b.top + b.height - 0.01 &&
  b.top < a.top + a.height - 0.01;
const distance = (box: Box, cx: number, cy: number) =>
  Math.hypot(
    Math.max(box.left, Math.min(cx, box.left + box.width)) - cx,
    Math.max(box.top, Math.min(cy, box.top + box.height)) - cy,
  );
/** Twelve tools, from evenly shared work to no work at all, so that they stand close together. */
const crowds = [12, 9, 6, 3, 1, 0].map((busy) =>
  layoutArcs(
    Array.from({ length: 12 }, (_, i) => tool(`t${i}`, { share: i < busy ? 1 / busy : 0 })),
  ).slots.map((slot) => (slot.from + slot.to) / 2),
);
const around = (
  angles: number[],
  frame: { width: number; height: number },
  r: number,
  box: object,
) =>
  angles.map((a) => ({
    x: frame.width / 2 + Math.sin(a) * r,
    y: frame.height / 2 - Math.cos(a) * r,
    ...(box as { width: number; height: number }),
  }));

describe('the names around the ring', () => {
  it('never touch each other, the ring or the edge, with 12 tools in a panel of 900 px', () => {
    for (let height = 400; height <= 1000; height += 20) {
      const { beside, marks } = arrange(900, height);
      expect(marks).toBe(false);
      const frame = beside ? { width: 900 - 288, height } : { width: 900, height: height - 148 };
      const ring = ringRadius(frame.width, frame.height);
      for (const angles of crowds) {
        // The style sheet's largest label: 118 px wide, and two lines of 16 px or one.
        const label = { width: 118, height: needsOneLine(12, frame.height, 32) ? 16 : 32 };
        const boxes = around(angles, frame, ring, label);
        const places = placeLabels(boxes, frame, ring * 1.025 + 16).map((at) => ({
          ...at,
          ...label,
        }));
        places.forEach((a, i) => {
          expect(distance(a, frame.width / 2, frame.height / 2)).toBeGreaterThan(ring);
          expect(Math.min(a.left, a.top)).toBeGreaterThanOrEqual(0);
          expect(a.left + a.width).toBeLessThanOrEqual(frame.width);
          expect(a.top + a.height).toBeLessThanOrEqual(frame.height + 0.01);
          for (const b of places.slice(i + 1)) expect(meet(a, b)).toBe(false);
        });
      }
    }
  });

  it('become marks in a small panel, and those do not touch either', () => {
    for (const size of [200, 240, 360, 560]) {
      const frame = { width: size, height: size - 28 };
      const ring = ringRadius(frame.width, frame.height, true);
      const label = { width: 12, height: 12 };
      for (const angles of crowds) {
        const places = placeMarks(around(angles, frame, ring, label), frame, ring * 1.025 + 10).map(
          (at) => ({ ...at, ...label }),
        );
        places.forEach((a, i) => {
          expect(distance(a, frame.width / 2, frame.height / 2)).toBeGreaterThan(ring);
          expect(Math.min(a.left, a.top)).toBeGreaterThanOrEqual(0);
          for (const b of places.slice(i + 1)) expect(meet(a, b)).toBe(false);
        });
      }
    }
  });
});

describe('arrange', () => {
  it('puts the words beside a wide panel and above a tall one', () => {
    expect(arrange(1408, 790).beside).toBe(true);
    expect(arrange(345, 460).beside).toBe(false);
  });

  it('opens the table by itself only when the ring stays as large and keeps its names', () => {
    expect(arrange(3400, 1370)).toMatchObject({ beside: true, table: true, stacked: false });
    expect(arrange(1530, 1300).table).toBe(false);
    expect(arrange(1400, 500)).toMatchObject({ beside: true, table: false, marks: false });
    for (let width = 300; width < 3500; width += 7)
      for (const height of [300, 500, 800, 1300]) {
        const own = arrange(width, height);
        if (own.table) expect(own).toMatchObject({ stacked: false, marks: false });
      }
  });

  it('puts the table under the machine when the owner opens it in a panel with no room beside', () => {
    expect(arrange(1400, 500, true)).toMatchObject({ table: true, stacked: true, marks: false });
    expect(arrange(2400, 900, true)).toMatchObject({ table: true, stacked: false });
  });

  it('leaves only the machine in `compact`', () => {
    expect(arrange(560, 400, true, true)).toMatchObject({ table: false, marks: true });
  });
});

describe('coreText', () => {
  it('keeps 12 px: the mark and the word, then the word, then the mark', () => {
    expect(coreText('Failed', 300).text).toBe('both');
    expect(coreText('Failed', 60).text).toBe('mark');
    for (const radius of [40, 80, 120, 200, 400]) {
      const { letter, text } = coreText('Running', radius);
      expect((letter / 2048) * radius).toBeGreaterThanOrEqual(12);
      if (text !== 'mark') expect(7 * letter * 0.6).toBeLessThan(940);
    }
  });
});
