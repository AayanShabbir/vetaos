import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { targetBytes } from './bloom';
import { createReactorScene, MAX_SIDE, type ReactorPalette } from './reactorScene';
import type { ReactorThree } from './three';

/**
 * The budget, measured on the real vendored three.js: it runs against a WebGL2 that draws nothing and writes
 * down what is allocated. A sum of our own could leave out what three.js adds by itself, as it once did.
 */
const FILE = '../../../../public/vendor/three.module.min.js';
/** Bytes of one pixel. A 24-bit depth takes four. A format that is not here makes the sum NaN, and the test red. */
const PIXEL: Record<string, number> = { RGBA16F: 8, RG8: 2, R8: 1, RGBA8: 4, DEPTH_COMPONENT24: 4 };

/** The one constant that three.js knows by its number. */
const SAMPLER_2D = 0x8b5e;

/** A WebGL2 whose constants are their own names, so the formats can be read. */
function recorder(canvas: HTMLCanvasElement) {
  const held = new Map<object, Map<number, number>>();
  const kinds = new Set<string>();
  const bound: Record<string, object | null> = {};
  const count = { draws: 0 };
  let unit = '';
  // three.js uploads a texture when a program asks for it, so each program must name its own.
  const source = new Map<object, string>();
  const samplers = new Map<object, string[]>();
  const put = (item: object | null | undefined, level: number, bytes: number, kind: string) => {
    // Without an object of ours it is one of the 1 px textures three.js binds for itself.
    if (!item) return;
    kinds.add(kind);
    held.set(item, (held.get(item) ?? new Map<number, number>()).set(level, bytes));
  };
  const parameters: Record<string, unknown> = {
    VERSION: 'WebGL 2.0',
    SCISSOR_BOX: [0, 0, 4, 4],
    VIEWPORT: [0, 0, 4, 4],
    MAX_SAMPLES: 4,
  };
  const free = (item: object) => void held.delete(item);
  const own: Record<string, unknown> = {
    canvas,
    isContextLost: () => false,
    getContextAttributes: () => ({}),
    // What a desktop browser has. The mobile way to smooth edges would allocate something else.
    getExtension: (name: string) =>
      name === 'WEBGL_lose_context'
        ? { loseContext: () => undefined }
        : name.startsWith('EXT_color_buffer')
          ? {}
          : null,
    getSupportedExtensions: () => [],
    getParameter: (name: string) => parameters[name] ?? 4096,
    getShaderPrecisionFormat: () => ({ precision: 23 }),
    shaderSource: (shader: object, text: string) => void source.set(shader, text),
    attachShader: (program: object, shader: object) => {
      const names = [...source.get(shader)!.matchAll(/uniform sampler2D (\w+)/g)].map((m) => m[1]!);
      samplers.set(program, [...new Set([...(samplers.get(program) ?? []), ...names])]);
    },
    getProgramParameter: (program: object, name: string) =>
      name === 'ACTIVE_UNIFORMS' ? samplers.get(program)!.length : !name.startsWith('ACTIVE'),
    getActiveUniform: (program: object, i: number) => ({
      name: samplers.get(program)![i]!,
      size: 1,
      type: SAMPLER_2D,
    }),
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getAttribLocation: () => 0,
    activeTexture: (next: string) => void (unit = next),
    bindTexture: (kind: string, item: object | null) => void (bound[unit + kind] = item),
    bindRenderbuffer: (_: string, item: object | null) => void (bound.buffer = item),
    texStorage2D: (kind: string, levels: number, format: string, w: number, h: number) => {
      for (let i = 0; i < levels; i += 1)
        put(
          bound[unit + kind],
          i,
          Math.max(1, w >> i) * Math.max(1, h >> i) * PIXEL[format]!,
          format,
        );
    },
    texImage2D: (kind: string, level: number, format: string, w: number, h: number) =>
      put(bound[unit + kind], level, w * h * PIXEL[format]!, format),
    renderbufferStorage: (_: string, format: string, w: number, h: number) =>
      put(bound.buffer, 0, w * h * PIXEL[format]!, format),
    renderbufferStorageMultisample: (
      _: string,
      samples: number,
      format: string,
      w: number,
      h: number,
    ) => put(bound.buffer, 0, samples * w * h * PIXEL[format]!, `${format} x${samples}`),
    deleteTexture: free,
    deleteRenderbuffer: free,
    drawArrays: () => void (count.draws += 1),
    drawElements: () => void (count.draws += 1),
    drawArraysInstanced: () => void (count.draws += 1),
    drawElementsInstanced: () => void (count.draws += 1),
  };
  const gl = new Proxy(own, {
    get: (all, key: string) =>
      key in all
        ? all[key]
        : /^[A-Z][A-Z0-9_]*$/.test(key)
          ? key
          : key.startsWith('create')
            ? () => ({})
            : () => undefined,
  });
  const bytes = () =>
    [...held.values()].flatMap((levels) => [...levels.values()]).reduce((a, b) => a + b, 0);
  return { gl, bytes, count, kinds };
}

const color = (value: number): [number, number, number] => [value, value, value];
const palette: ReactorPalette = {
  ground: color(0),
  hot: color(1),
  ice: color(0.8),
  amber: color(0.7),
  red: color(0.6),
  steel: color(0.5),
  gun: color(0.2),
  ink: color(0.4),
};

let gpu: ReturnType<typeof recorder>;
beforeEach(() => {
  const words = new Proxy(
    { measureText: () => ({ width: 100 }) },
    { get: (own, key) => Reflect.get(own, key) ?? (() => undefined), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
  ) {
    return kind === 'webgl2' ? (gpu ??= recorder(this)).gl : words;
  } as never);
  vi.useFakeTimers({
    toFake: [
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'setTimeout',
      'clearTimeout',
      'performance',
    ],
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what three.js really allocates for the reactor', () => {
  it('is what the scene reports, under 60 MB and under 60 draw calls at every size', async () => {
    const three = (await import(/* @vite-ignore */ FILE)) as ReactorThree;
    const scene = createReactorScene(three, document.createElement('canvas'), { palette });
    // Twelve tools, each with a light on its way: everything the scene can draw is drawn.
    const tools = Array.from({ length: 12 }, (_, i) => ({
      id: `t${i}`,
      name: `T${i}`,
      share: 1 / 12,
      active: 2,
      eventsPerSecond: 4,
      state: 'running' as const,
      lastEventAt: null,
      limitLeft: null,
    }));
    scene.update({ source: { state: 'sample', asOf: null }, tools, stages: null, alive: 24 });
    // Each side of a change in the tiles, the largest side, and a panel that asks for more than that.
    for (const side of [120, 361, 900, 901, 1394, 1440, 1441, MAX_SIDE, 2400]) {
      scene.resize(side, side, 1);
      for (const { id } of tools) scene.pulse(id, 'event');
      vi.advanceTimersByTime(40);
      gpu.count.draws = 0;
      const { calls } = (vi.advanceTimersToNextFrame(), scene.stats());
      expect(gpu.count.draws).toBeGreaterThan(10);
      expect(gpu.count.draws).toBeLessThan(60);
      expect(calls).toBe(gpu.count.draws);
      expect(gpu.bytes()).toBeLessThan(60e6);
      expect(Math.abs(scene.stats().textureBytes / gpu.bytes() - 1), `${side} px`).toBeLessThan(
        0.005,
      );
    }
    expect([...gpu.kinds]).toEqual(
      expect.arrayContaining(['RGBA16F x4', 'DEPTH_COMPONENT24 x4', 'DEPTH_COMPONENT24', 'R8']),
    );
    scene.dispose();
    expect(gpu.bytes()).toBe(0);
  });

  it('stays under 60 MB at the sizes between those too', () => {
    const words = (4096 * 256 + 1024 * 768 * 2) * 1.334 + 16384;
    for (let side = 100; side <= MAX_SIDE; side += 1)
      expect(targetBytes(side, side) + words, `${side} px`).toBeLessThan(60e6);
  });
});
