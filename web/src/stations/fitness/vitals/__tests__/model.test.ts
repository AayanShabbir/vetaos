import { describe, expect, it } from 'vitest';
import type { Signal } from '../contract';
import { WINDOW_DAYS, dotPath, gaps, linePath, say, sayChange, scaleFor, slots, ticks, trendLine } from '../model';

const base: Signal = { id: 'weight', latest: null, baseline: null, state: 'unknown', trend: null, series: [], why: '' };

describe('the day axis', () => {
  it('puts the last day last and leaves days without a reading empty', () => {
    const got = slots(
      [
        { day: '2026-02-27', value: 1 },
        { day: '2026-03-01', value: 0 },
        { day: '2020-01-01', value: 9 },
      ],
      '2026-03-01',
    );
    expect(got).toHaveLength(WINDOW_DAYS);
    expect(got.slice(-3)).toEqual([1, null, 0]);
    expect(got.filter((v) => v !== null)).toHaveLength(2);
  });

  it('never joins a line over a missing day', () => {
    const y = (v: number) => v;
    expect(linePath([1, 2, null, 3, null, 4, 5], y)).toBe('M0.5 1.00L1.5 2.00M5.5 4.00L6.5 5.00');
    expect(dotPath([1, 2, null, 3, null, 4, 5], y)).toBe('M3.5 3.00h0.01');
  });

  it('names long gaps only, and knows a weekly signal is not full of holes', () => {
    const daily = Array.from({ length: 30 }, (_, i) => (i >= 10 && i < 15 ? null : 1));
    expect(gaps(daily)).toEqual([{ from: 10, length: 5 }]);
    expect(gaps(Array.from({ length: 30 }, (_, i) => (i % 7 === 1 ? 1 : null)))).toEqual([]);
    expect(gaps([null, null, null])).toEqual([{ from: 0, length: 3 }]);
  });
});

describe('scales and words', () => {
  it('holds one flat value without dividing by zero', () => {
    const scale = scaleFor(base, [0, 0]);
    expect(Number.isFinite(scale.y(0))).toBe(true);
    expect(ticks(scale.low, scale.high).length).toBeGreaterThan(1);
  });

  it('writes values with their unit', () => {
    expect(say('sleep_hours', 6.999)).toBe('7 h 00 min');
    expect(say('steps', 8412)).toBe('8,412 steps');
    expect(say('wrist_temp', 35.86)).toBe('35.9 °C');
    expect(sayChange('sleep_hours', -0.5)).toBe('−30 min');
    expect(sayChange('weight', 0.001)).toBe('0.00 kg');
  });

  it('draws the trend through the middle of the last 28 days', () => {
    const values = Array.from({ length: WINDOW_DAYS }, () => 50);
    expect(trendLine({ ...base, trend: 4 }, values)).toEqual({ from: 48, to: 52 });
    expect(trendLine(base, values)).toBeNull();
  });
});
