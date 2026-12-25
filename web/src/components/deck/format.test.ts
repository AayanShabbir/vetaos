import { describe, expect, it } from 'vitest';
import { ageText, decimals, roundUp, say, share, spanText } from './format';

describe('format', () => {
  it('writes units, and null as words', () => {
    expect(say(1234.4, 'ms')).toBe('1,234 ms');
    expect(say(42, '%')).toBe('42%');
    expect(say(-3)).toBe('−3');
    expect(say(-0)).toBe('0');
    expect(say(1.25, 's', decimals(2))).toBe('1.25 s');
    for (const missing of [null, undefined, NaN, Infinity])
      expect(say(missing, 'ms')).toBe('not known');
  });

  it('writes ages in one unit', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const ago = (seconds: number) => ageText(new Date(now - seconds * 1000).toISOString(), now);
    expect([ago(0), ago(59), ago(60), ago(3600), ago(90_000)]).toEqual([
      '0s',
      '59s',
      '1m',
      '1h',
      '1d',
    ]);
    expect(ago(-3)).toBe('0s');
    expect(ago(-60)).toBeNull();
  });

  it('ends a scale at a round number', () => {
    expect([0, 0.07, 1, 46, 88, 101, 9999].map(roundUp)).toEqual([
      1, 0.08, 1, 50, 100, 120, 10_000,
    ]);
  });

  it('keeps a share inside the scale', () => {
    expect([share(-5, 0, 10), share(5, 0, 10), share(50, 0, 10), share(5, 3, 3)]).toEqual([
      0, 0.5, 1, 0,
    ]);
  });

  it('writes spans', () => {
    expect([500, 5000, 90_000, 7_200_000].map(spanText)).toEqual([
      '500 ms',
      '5 s',
      '1.5 min',
      '2 h',
    ]);
  });
});
