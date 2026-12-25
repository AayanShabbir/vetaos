import { describe, expect, it } from 'vitest';
import { ago, overallText, percent, strainWord } from '../bodyFacts';
import { bodyLayout, rungs } from '../bodyLayout';
import { beatAt, stanceAt, stand } from '../bodyMotion';
import { nearestTurn } from '../bodyScene';
import { sampleBody } from '../bodySample';

const NOW = Date.parse('2026-12-25T12:00:00Z');

describe('body facts', () => {
  it('never shows unknown as 0', () => {
    expect(percent(null)).toBe('Unknown');
    expect(percent(Number.NaN)).toBe('Unknown');
    expect(percent(0)).toBe('0%');
    expect(strainWord({ strain: null, recovery: null, lastTrained: null })).toBe('Unknown');
    expect(overallText(sampleBody('unknown', NOW))).toBe('Recovered Unknown. Strain Unknown. Estimate.');
  });

  it('writes ages in the largest whole unit', () => {
    expect(ago('2026-12-25T11:59:20Z', NOW)).toBe('40 s ago');
    expect(ago('2026-12-25T11:18:00Z', NOW)).toBe('42 min ago');
    expect(ago('2026-12-23T20:00:00Z', NOW)).toBe('40 h ago');
    expect(ago('2026-12-20T12:00:00Z', NOW)).toBe('5 days ago');
    expect(ago(null, NOW)).toBe('Unknown');
    expect(ago('not a time', NOW)).toBe('Unknown');
  });

  it('says injured before anything else', () => {
    expect(strainWord({ strain: 0.1, recovery: 0.9, lastTrained: null, injured: true })).toBe('Injured');
  });
});

describe('body layout', () => {
  it.each([
    [960, 740],
    [2700, 1300],
    [420, 600],
  ])('keeps both ladders on a %i x %i stage', (width, height) => {
    const { recovered, strain } = bodyLayout(width, height);
    expect(recovered.x).toBeGreaterThanOrEqual(0);
    // 24 px beside the strain ladder belong to the bracket of the usual range.
    expect(strain.x + strain.width).toBeLessThanOrEqual(width - 24);
    expect(recovered.x + recovered.width).toBeLessThan(strain.x);
    expect(recovered.y + recovered.height).toBeLessThan(height);
  });

  it('packs the rungs closer toward the bottom', () => {
    const all = rungs();
    expect(all[0]).toBe(0);
    expect(all.at(-1)).toBe(1);
    const gaps = all.slice(1).map((v, i) => v - all[i]!);
    expect(gaps.every((gap, i) => i === 0 || gap > gaps[i - 1]!)).toBe(true);
  });
});

describe('body motion', () => {
  it('keeps the feet still and the whole move small', () => {
    for (let t = 0; t < 60; t += 0.7) {
      const pose = stanceAt(t);
      expect(stand([1, 0, 0], [0, 1, 0], pose)[0]).toBeCloseTo(1, 2);
      const [x] = stand([0, 9, 0], [0, 0, 1], pose);
      expect(Math.abs(x)).toBeLessThan(0.3);
    }
  });
  it('is one fixed pose when motion is reduced', () => {
    expect(stanceAt(null)).toEqual(stanceAt(null));
  });
  it('beats at the given rate', () => {
    expect(beatAt(0.06, 60).light).toBeGreaterThan(1);
    expect(beatAt(1.06, 60).light).toBeCloseTo(beatAt(0.06, 60).light, 5);
  });
  it('turns the short way round', () => {
    expect(nearestTurn(0.1, 2 * Math.PI)).toBeCloseTo(0);
    expect(nearestTurn(7, 0)).toBeCloseTo(2 * Math.PI);
  });
});
