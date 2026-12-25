import { describe, expect, it } from 'vitest';
import { ago, overallText, percent, sourceLine, strainWord } from '../bodyFacts';
import { bodyLayout, hudSize, rungs } from '../bodyLayout';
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
    expect(strainWord({ strain: Number.NaN, recovery: 0.5, lastTrained: null })).toBe('Unknown');
    expect(strainWord({ strain: Infinity, recovery: 0.5, lastTrained: null })).toBe('Unknown');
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

  it('writes the age of a stale source, and says so when there is none', () => {
    expect(sourceLine({ state: 'stale', asOf: '2026-12-24T10:00:00Z' }, NOW)).toBe('STALE · 26 h');
    expect(sourceLine({ state: 'stale', asOf: '2026-12-25T11:58:00Z' }, NOW)).toBe('STALE · 2 min');
    expect(sourceLine({ state: 'stale', asOf: null }, NOW)).toBe('STALE · age unknown');
    expect(sourceLine({ state: 'sample', asOf: null }, NOW)).toBe('SAMPLE');
  });

  it('has one word for one shown number', () => {
    const word = (strain: number) => strainWord({ strain, recovery: null, lastTrained: null });
    expect([word(0.496), word(0.5), word(0.504)]).toEqual(['Loaded', 'Loaded', 'Loaded']);
    expect([word(0.494), word(0.196), word(0.746)]).toEqual(['Light', 'Light', 'High']);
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
    [500, 760],
    [640, 760],
    [900, 520],
    [700, 330],
  ])('keeps both ladders on a %i x %i stage', (width, height) => {
    const { recovered, strain } = bodyLayout(width, height);
    expect(recovered.x).toBeGreaterThanOrEqual(0);
    // 24 px beside the strain ladder belong to the bracket of the usual range.
    expect(strain.x + strain.width).toBeLessThanOrEqual(width - 24);
    expect(recovered.x + recovered.width).toBeLessThan(strain.x);
    expect(recovered.y + recovered.height).toBeLessThan(height);
    // Above it, 12 px away: the name, the number and the usual range, and over them the row of buttons.
    const words = hudSize(height) * 1.35 * 2 + Math.max(28, height * 0.03) * 1.15;
    expect(recovered.y - 12 - words).toBeGreaterThanOrEqual(36);
  });

  it('never makes text smaller than 12 px', () => {
    for (let height = 100; height <= 2000; height += 50) expect(hudSize(height)).toBeGreaterThanOrEqual(12);
    expect(hudSize(1300)).toBeGreaterThan(17);
  });

  it('puts the label under the feet only when there is no room beside the figure', () => {
    expect(bodyLayout(500, 760).dock).toBeGreaterThan(50);
    expect(bodyLayout(640, 760).dock).toBeGreaterThan(50);
    expect(bodyLayout(1060, 760).dock).toBe(0);
    // With the strip, the ladders still end above it.
    for (const [width, height] of [
      [482, 672],
      [696, 710],
      [500, 760],
    ] as const) {
      const { strain, dock } = bodyLayout(width, height);
      expect(strain.y + strain.height + 12).toBeLessThan(height - dock);
    }
  });

  it('keeps the head clear of the words at the top, whatever the height', () => {
    for (const height of [330, 470, 720, 790, 1355]) {
      const { dock, crown } = bodyLayout(640, height);
      // The camera leaves 5 % of its height above the head.
      expect(crown + (height - dock - crown) * 0.05).toBeGreaterThan(hudSize(height) * 1.6 + 8);
    }
    expect(bodyLayout(1060, 790).crown).toBe(0);
  });

  it('puts the head under the buttons only where it does not fit between them, or where the pulse is there too', () => {
    expect(bodyLayout(482, 672).crown).toBeLessThan(10);
    expect(bodyLayout(440, 672).crown + 672 * 0.05).toBeGreaterThan(36);
    expect(bodyLayout(640, 672, true).crown + 672 * 0.05).toBeGreaterThan(36 + 16);
    expect(bodyLayout(1060, 790, true).crown).toBe(0);
  });

  it('draws fewer rungs on a short ladder, well apart', () => {
    for (const height of [330, 520, 760, 1300]) {
      const { rungs: count, recovered } = bodyLayout(640, height);
      expect(count % 8).toBe(0);
      expect(recovered.height / count).toBeGreaterThan(3);
    }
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
    expect(stanceAt(null)).toEqual({ shift: 0.7, breath: 0.4 });
    expect(stanceAt(2)).not.toEqual(stanceAt(5));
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
