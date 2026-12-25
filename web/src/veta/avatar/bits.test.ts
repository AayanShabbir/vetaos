// @vitest-environment node
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeBits, KIND, type BitSet, type Level, type VetaBits } from './bits';
import { growFibres, growHair } from './hair';
import { SHAPE_NAMES } from './model';

const packed = readFileSync('public/assets/veta/veta.bin');

describe('veta.bin', () => {
  let bits: VetaBits;
  const sets = {} as Record<Level, BitSet>;
  beforeAll(() => {
    const raw = inflateSync(packed);
    bits = decodeBits(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
    for (const level of ['full', 'dock'] as const) sets[level] = bits.set(level);
  });

  it('stays under 600 kB', () => {
    expect(packed.byteLength).toBeLessThanOrEqual(600_000);
  });

  it('holds a set for a page and a lighter one for the dock', () => {
    expect(sets.full.count).toBeGreaterThan(60_000);
    expect(sets.dock.count).toBeGreaterThan(20_000);
    expect(sets.dock.count).toBeLessThanOrEqual(40_000);
  });

  describe.each(['full', 'dock'] as const)('%s', (level) => {
    it('keeps every bit inside her box', () => {
      const worst = sets[level].position.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
      expect(worst).toBeLessThan(2.4);
    });

    it('has a shape for every name the scene drives', () => {
      expect(sets[level].morphs).toHaveLength(SHAPE_NAMES.length);
      for (const morph of sets[level].morphs) expect(morph.some((v) => v !== 0)).toBe(true);
    });

    it('is fine where she shows expression and coarse on open skin', () => {
      const sizes = (kind: number) =>
        Array.from(sets[level].data.filter((_, i) => i % 4 === 0 && sets[level].data[i + 1] === kind)).sort((a, b) => a - b);
      const mean = (kind: number) => sizes(kind).reduce((sum, v, _, all) => sum + v / all.length, 0);
      expect(mean(KIND.lip)).toBeLessThan(mean(KIND.skin));
      expect(mean(KIND.lid)).toBeLessThan(mean(KIND.skin));
      expect(mean(KIND.skin)).toBeLessThan(mean(KIND.cloth));
      // Not one size with noise: the largest cubes are several times the fine grains.
      const skin = sizes(KIND.skin);
      expect(skin[Math.floor(skin.length * 0.95)]! / mean(KIND.lip)).toBeGreaterThan(2);
    });

    it('grows hair, brows and lashes without a broken strand', () => {
      const hair = growHair(bits.guides, level);
      expect(hair.strands).toBeGreaterThan(level === 'full' ? 3000 : 1500);
      expect(hair.position.every(Number.isFinite)).toBe(true);
      // Every strand has a direction: a broken one would be packed as zero.
      for (let v = 0; v < hair.tangent.length; v += 4) {
        const length = Math.hypot(hair.tangent[v]!, hair.tangent[v + 1]!, hair.tangent[v + 2]!);
        if (length < 120) throw new Error(`strand point ${v / 4} has no direction`);
      }
      const fine = growFibres(sets[level], bits.eyes, level);
      expect(fine.strands).toBeGreaterThan(300);
      expect(fine.root.every(Number.isFinite)).toBe(true);
      expect(Math.max(...fine.index)).toBeLessThan(fine.bit.length);
      expect(fine.bit.length).toBeLessThan(65_536);
    });
  });

  it('smiles with one corner at a time', () => {
    const reach = (name: 'smileL' | 'smileR', side: number) => {
      const morph = bits.solid.morphs[SHAPE_NAMES.indexOf(name)]!;
      return morph.reduce((most, v, i) => (bits.solid.position[i - (i % 3)]! * side > 0.1 ? Math.max(most, Math.abs(v)) : most), 0);
    };
    expect(reach('smileL', 1)).toBeGreaterThan(5 * reach('smileL', -1));
    expect(reach('smileR', -1)).toBeGreaterThan(5 * reach('smileR', 1));
  });

  it('refuses a file that is not hers', () => {
    expect(() => decodeBits(new ArrayBuffer(64))).toThrow('not a Veta file');
  });
});
