import { describe, expect, it } from 'vitest';
import { slopeRows } from '../bodyRelief';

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
