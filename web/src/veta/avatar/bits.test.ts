// @vitest-environment node
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeBits, KIND, type VetaBits } from './bits';
import { growHair } from './hair';
import { SHAPE_NAMES } from './model';

const packed = readFileSync('public/assets/veta/veta.bin');

describe('veta.bin', () => {
  let bits: VetaBits;
  beforeAll(() => {
    const raw = inflateSync(packed);
    bits = decodeBits(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  });

  it('stays under 600 kB', () => {
    expect(packed.byteLength).toBeLessThanOrEqual(600_000);
  });

  it('holds tens of thousands of bits, all of them inside her box', () => {
    expect(bits.bits.count).toBeGreaterThan(60_000);
    const worst = bits.bits.position.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    expect(worst).toBeLessThan(2.4);
  });

  it('has a shape for every name the scene drives', () => {
    expect(bits.bits.morphs).toHaveLength(SHAPE_NAMES.length);
    for (const morph of bits.bits.morphs) expect(morph.some((v) => v !== 0)).toBe(true);
  });

  it('is finest where she shows expression', () => {
    const mean = (kind: number) => {
      let [sum, n] = [0, 0];
      for (let i = 0; i < bits.bits.count; i += 1) {
        if (bits.bits.data[i * 4 + 1] !== kind) continue;
        sum += bits.bits.data[i * 4]!;
        n += 1;
      }
      return sum / n;
    };
    expect(mean(KIND.lip)).toBeLessThan(mean(KIND.skin));
    expect(mean(KIND.lid)).toBeLessThan(mean(KIND.skin));
    expect(mean(KIND.skin)).toBeLessThan(mean(KIND.cloth));
  });

  it('grows hair without a broken strand', () => {
    const hair = growHair(bits.guides);
    expect(hair.strands).toBeGreaterThan(3000);
    expect(hair.position.every(Number.isFinite)).toBe(true);
    expect(hair.tangent.every(Number.isFinite)).toBe(true);
  });

  it('refuses a file that is not hers', () => {
    expect(() => decodeBits(new ArrayBuffer(64))).toThrow('not a Veta file');
  });
});
