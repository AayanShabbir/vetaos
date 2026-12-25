import { describe, expect, it } from 'vitest';
import type { Signal } from '../contract';
import { WINDOW_DAYS, dayNumber, dotPath, earlierDays, gaps, linePath, say, sayChange, scaleFor, shortReason, slots, ticks, trendLine } from '../model';

const base: Signal = { id: 'weight', latest: null, baseline: null, state: 'unknown', trend: null, series: [], why: '', broken: false };

describe('the day axis', () => {
  it('puts the last day last and leaves days without a reading empty', () => {
    const got = slots(
      [
        { day: '2026-02-27', value: 1 },
        { day: '2026-03-01', value: 0 },
        { day: '2020-01-01', value: 9 },
      ],
      dayNumber('2026-03-01') - WINDOW_DAYS + 1,
      WINDOW_DAYS,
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
    expect(say('wrist_temp', 35.864)).toBe('35.86 °C');
    expect(sayChange('sleep_hours', -0.5)).toBe('−30 min');
    expect(sayChange('weight', 0.001)).toBe('0.00 kg');
  });

  it('draws the trend over the 28 days that end with the last value, not with the file', () => {
    const series = [
      { day: '2026-01-01', value: 900 },
      { day: '2026-02-01', value: 49 },
      { day: '2026-02-10', value: 51 },
    ];
    const signal: Signal = { ...base, series, latest: series[2]!, trend: 4 };
    const to = dayNumber('2026-02-10');
    expect(trendLine(signal)).toEqual({ from: to - 27, to, low: 48, high: 52 });
    expect(trendLine({ ...signal, trend: null })).toBeNull();
    expect(trendLine({ ...signal, series: [series[2]!] })).toBeNull();
  });

  it('counts the days before the last value, and never counts what is not there', () => {
    const series = ['2026-01-13', '2026-01-14', '2026-02-09', '2026-02-11'].map((day) => ({ day, value: 70 }));
    const signal: Signal = { ...base, series, latest: series[3]! };
    expect(earlierDays(signal)).toBe(2);
    expect(shortReason(signal)).toBe('usual not known, 2 of 14 earlier days');
    expect(earlierDays(base)).toBeNull();
    expect(shortReason(base)).toBe('no readings in this file');
    expect(shortReason({ ...base, broken: true, why: 'The unit is wrong.' })).toBe('The unit is wrong.');
  });
});
