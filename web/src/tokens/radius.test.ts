import { describe, expect, it } from 'vitest';
import { effectiveRadius, innerChamfer, innerRadius, RADII } from './radius';

describe('radius helpers (Ariakit 4-zone concentric rule)', () => {
  it('clamps effectiveRadius to half of the shorter box edge', () => {
    expect(effectiveRadius(999, 120, 32)).toBe(16);
    expect(effectiveRadius(12, 200, 100)).toBe(12);
    expect(effectiveRadius(-4, 100, 100)).toBe(0);
  });

  it('computes innerRadius across all 4 concentric zones', () => {
    // Zone 1: gap <= R/2 -> R - gap
    expect(innerRadius(16, 4)).toBe(12);
    expect(innerRadius(16, 8)).toBe(8);

    // Zone 2: R/2 < gap <= R -> max(R/2, ownRadius ?? R/2)
    expect(innerRadius(16, 12)).toBe(8);
    expect(innerRadius(16, 12, 10)).toBe(10);
    expect(innerRadius(16, 12, 4)).toBe(8);

    // Zone 3: R < gap < 2*R -> ownRadius ?? R/2
    expect(innerRadius(16, 20)).toBe(8);
    expect(innerRadius(16, 20, 6)).toBe(6);

    // Zone 4: gap >= 2*R -> ownRadius ?? R
    expect(innerRadius(16, 32)).toBe(16);
    expect(innerRadius(16, 40, 10)).toBe(10);
  });

  it('keeps every RADII constant square', () => {
    for (const [name, value] of Object.entries(RADII)) expect(value, name).toBe(0);
  });

  it('computes innerChamfer with no minimum cut', () => {
    expect(innerChamfer(14, 6)).toBe(8);
    expect(innerChamfer(12, 6)).toBe(6);
    expect(innerChamfer(14, 16)).toBe(0);
    expect(innerChamfer(8, 8)).toBe(0);
    expect(innerChamfer(6, 12)).toBe(0);
  });
});
