import { describe, expect, it } from 'vitest';
import type { Skin } from '../bodyAsset';
import { findEmitters, shine } from '../bodyLight';
import type { Vec3 } from '../bodyMotion';
import { slopeRows } from '../bodyRelief';

const COLORS = { ember: [1, 0.5, 0.2] as Vec3, emberHot: [1, 0.8, 0.6] as Vec3, red: [1, 0, 0] as Vec3 };

const dots = (points: [number, number, number, number][]): Skin => {
  const place = new Int16Array(points.length * 4);
  const region = new Uint8Array(points.length * 4);
  points.forEach(([x, y, z, id], i) => {
    place.set([x * 32767, y * 32767, z * 32767, 0], i * 4);
    region[i * 4] = id;
  });
  return { count: points.length, place, region } as Skin;
};

describe('light from hot muscles', () => {
  const spots = findEmitters(
    dots([
      [0.1, 0.2, 0, 3],
      [0.1, 0.4, 0, 3],
      [0.2, 0, 0, 5],
      [-0.1, 0.9, 0, 3], // the other side is the mirror picture
    ]),
    10,
    -1,
  );

  it('puts two spots along the longest side of a muscle, above the ground', () => {
    const mine = spots.filter(({ region }) => region === 3);
    expect(mine).toHaveLength(2);
    expect(mine[0]!.at[1]).toBeCloseTo(3, 2);
    expect(mine[1]!.at[1]).toBeCloseTo(5, 2);
    expect(mine[0]!.at[0]).toBeCloseTo(1, 2);
  });

  const lit = (strain: (region: number) => number, injured = 0, room = 2) => {
    const [out, tints] = [new Float32Array(room * 4).fill(9), new Float32Array(room * 3)];
    shine(spots, (region) => ({ strain: strain(region), injured }), COLORS, out, tints);
    return { power: Array.from({ length: room }, (_, i) => out[i * 4 + 3]!), tints };
  };

  it('is dark when nothing is hot', () => {
    expect(lit(() => 0).power).toEqual([0, 0]);
    expect(lit(() => 0.25).power).toEqual([0, 0]);
  });

  it('gives the few places to the strongest', () => {
    const { power } = lit((region) => (region === 3 ? 1 : 0.6));
    expect(power[0]).toBeGreaterThan(0);
    expect(power[1]).toBeCloseTo(power[0]!);
  });

  it('is red only for an injury', () => {
    expect([...lit(() => 0, 1).tints.slice(0, 3)]).toEqual([1, 0, 0]);
    expect(lit(() => 1).tints[1]).toBeGreaterThan(0.4);
  });
});

describe('slopes from the relief picture', () => {
  const size = { width: 6, height: 5, density: 128, span: 0.032 };
  const slopes = (grey: (x: number, y: number) => number) => {
    const picture = Uint8Array.from({ length: 30 }, (_, i) => grey(i % 6, Math.floor(i / 6)));
    const out = new Uint8Array(30 * 4);
    slopeRows(picture, 1, size, out, 0, 2);
    slopeRows(picture, 1, size, out, 2);
    return [...out.slice((2 * 6 + 3) * 4, (2 * 6 + 3) * 4 + 3)];
  };

  it('is level on flat ground', () => {
    expect(slopes(() => 90)).toEqual([128, 128, 90]);
  });

  it('knows right from left and up from down', () => {
    const right = slopes((x) => 100 + x * 4);
    expect(right[0]).toBeGreaterThan(140);
    expect(right[1]).toBe(128);
    const up = slopes((_, y) => 140 - y * 4);
    expect(up[0]).toBe(128);
    expect(up[1]).toBeGreaterThan(140);
    // One grey step for each texel is a slope of 2 * span / 255 * density.
    expect(right[0]! - 128).toBeCloseTo(((4 * 2 * 0.032 * 128) / 255 / 0.6) * 127, -1);
  });
});
