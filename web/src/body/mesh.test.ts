import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expand, pick, unpack } from './mesh';
import { emptyBody, percent, regions } from './model';

function bytes(level: string) {
  return new Uint8Array(readFileSync('public/assets/body/' + level + '.bin')).buffer;
}

describe('shipped muscle maps', () => {
  it('provides three increasing quad budgets inside 3 MB', () => {
    const sizes = ['low', 'mid', 'high'].map((l) => bytes(l).byteLength);
    expect(sizes[0]!).toBeLessThan(sizes[1]!);
    expect(sizes[1]!).toBeLessThan(sizes[2]!);
    expect(sizes.reduce((sum, n) => sum + n, 0)).toBeLessThanOrEqual(3000000);
  });
  it.each(['low', 'mid', 'high'])(
    '%s: every vertex has normalized paint and all 24 regions have bilateral support',
    (level) => {
      const file = bytes(level);
      const { xyz, paint, quads, vertices } = unpack(file);
      const sides = [new Set<number>(), new Set<number>()];
      const none = 24;
      expect(regions).toHaveLength(none);
      const referenced = new Set(quads);
      expect(referenced.size).toBe(vertices);
      for (let i = 0; i < vertices; i++) {
        const k = i * 6;
        const total = paint[k + 3]! + paint[k + 4]! + paint[k + 5]!;
        if (
          !referenced.has(i) ||
          paint[k]! > none ||
          paint[k + 1]! > none ||
          paint[k + 2]! > none ||
          total !== 255 ||
          !paint[k + 3]
        )
          throw new Error('Invalid influence at vertex ' + i);
        if (xyz[3 * i] !== 0) sides[Number(xyz[3 * i]! > 0)]!.add(paint[k]!);
      }
      const expected = new Set([...regions.keys(), none]);
      expect(sides).toEqual([expected, expected]);
      const surface = expand(file);
      expect(surface.pins.flat().every(Number.isFinite)).toBe(true);
      const front = (x: number, y: number, z: number) => [x, y, z];
      expect(pick(surface, front, 6, 41)).toBe('quads');
      expect(pick(surface, front, -6, 41)).toBe('quads');
      expect(pick(surface, front, 0, 94)).toBeUndefined();
    },
  );
  it('distinguishes a measured zero from missing input', () => {
    expect(percent(0)).toBe('0%');
    expect(percent(emptyBody.regions.biceps.strain)).toBe('Unknown');
  });
});
