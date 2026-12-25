// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { destinations, modules, portrait, readPose, states, tick } from './model';

describe('Veta portrait', () => {
  it('decodes the shipping bake and preserves its bounded, finite instance buffers', () => {
    const bytes = readFileSync(
      new URL('../../../public/assets/veta/portrait.bin', import.meta.url),
    );
    expect(bytes.byteLength).toBeLessThanOrEqual(600000);
    const { fine, coarse } = portrait(Uint8Array.from(bytes).buffer);
    for (const batch of [fine, coarse]) {
      expect(batch.centres.length).toBeGreaterThan(0);
      for (const values of Object.values(batch)) {
        expect(values).toHaveLength(batch.centres.length);
        expect(values.every(Number.isFinite)).toBe(true);
      }
    }
    expect(fine.centres.filter((k, i) => i % 4 === 3 && k === 0)).toHaveLength(58400);
    expect(() => portrait(new ArrayBuffer(5))).toThrow('Invalid portrait length');
  });
  it('uses one unique tick per module, matching the shader mask order', () => {
    expect(new Set(modules.map((_, i) => tick(i))).size).toBe(7);
    for (const state of states) {
      const pose = readPose({ state, modules: ['school', 'life'] });
      expect(pose[states.indexOf(state)]).toBe(1);
      expect(pose.slice(10)).toEqual([1, 1, 0, 0, 0, 0, 0]);
    }
  });
  it('bounds speech input and falls back to level without visemes', () => {
    expect(readPose({ state: 'speaking', level: 0.7 }).slice(6, 10)).toEqual([0.7, 0.7, 0, 0]);
    expect(
      readPose({ state: 'speaking', visemes: { open: 2, wide: -1, round: NaN } }).slice(7, 10),
    ).toEqual([1, 0, 0]);
  });
  it('routes one stream per call in input order and does not invent unknown destinations', () => {
    expect(destinations({ state: 'thinking', toolCalls: 3, modules: ['money', 'life'] })).toEqual([
      'money',
      'life',
      'money',
    ]);
    expect(destinations({ state: 'thinking', toolCalls: 1 })).toEqual([]);
    expect(destinations({ state: 'idle', modules: ['engine'], toolCalls: 1 })).toEqual([]);
  });
});
