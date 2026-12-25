import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleBody } from '../bodySample';
import { createBodyScene, type BodyFrame, type BodyScene, type BodySceneOptions } from '../bodyScene';
import { REGION_IDS, type BodyState, type RegionId } from '../bodyTypes';
import type { ThreeLike } from '../threeLike';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const folder = path.resolve(import.meta.dirname, '../../../public/assets/body');

/** Just enough of three.js to run the scene without a GPU: it keeps the uniforms and counts the pictures. */
function fakeThree() {
  const seen = { pictures: 0, uniforms: {} as Record<string, { value: unknown }> };
  const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  class Thing {
    texture = {};
    position = { set() {} };
    matrixWorldInverse = { elements: identity() };
    projectionMatrix = { elements: identity() };
    add() {}
    lookAt() {}
    updateProjectionMatrix() {}
    updateMatrixWorld() {}
    setAttribute() {}
    setIndex() {}
    setSize() {}
    dispose() {}
  }
  class Renderer extends Thing {
    info = { autoReset: true, reset() {}, render: { calls: 0, triangles: 0, points: 0 } };
    target: unknown = null;
    setPixelRatio() {}
    setRenderTarget(target: unknown) {
      this.target = target;
    }
    clear() {}
    clearDepth() {}
    render() {
      if (this.target === null) seen.pictures += 1;
    }
    getContext() {
      return { isContextLost: () => true };
    }
  }
  class Shader extends Thing {
    uniforms: Record<string, { value: unknown }>;
    constructor(options: { uniforms: Record<string, { value: unknown }> }) {
      super();
      this.uniforms = options.uniforms;
      Object.assign(seen.uniforms, options.uniforms);
    }
  }
  const three = new Proxy({ WebGLRenderer: Renderer, RawShaderMaterial: Shader } as Record<string, unknown>, {
    get: (own, name: string) => own[name] ?? Thing,
  });
  return { three: three as unknown as ThreeLike, seen };
}

let frames: FrameRequestCallback[] = [];
let time = 0;
let asked: string[] = [];
let broken: string | null = null;
let cut: string | null = null;
let scene: BodyScene | null = null;

/** Runs the frames that were asked for, and lets the files arrive between them. */
async function run(count: number) {
  for (let i = 0; i < count; i += 1) {
    const mine = frames;
    frames = [];
    time += 50;
    mine.forEach((frame) => frame(time));
    await new Promise((next) => setTimeout(next));
  }
}

beforeEach(() => {
  [frames, time, asked, broken, cut] = [[], 0, [], null, null];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('fetch', async (url: string) => {
    const name = path.basename(url);
    asked.push(name);
    if (name === broken) return { ok: false, status: 404 };
    const whole = new Uint8Array(fs.readFileSync(path.join(folder, name)));
    const bytes = name === cut ? whole.slice(0, 1000) : whole;
    return {
      ok: true,
      json: async () => JSON.parse(new TextDecoder().decode(bytes)),
      arrayBuffer: async () => bytes.buffer,
    };
  });
  // The relief picture needs a real browser. The scene must go on without it.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  scene?.dispose();
  scene = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function start(options: BodySceneOptions, height: number) {
  const { three, seen } = fakeThree();
  scene = createBodyScene(three, document.createElement('canvas'), options);
  scene.resize(640, height, 1);
  return { made: scene, seen };
}

const change = (state: BodyState, id: RegionId, part: Partial<BodyState['regions'][RegionId]>): BodyState => ({
  ...state,
  regions: { ...state.regions, [id]: { ...state.regions[id], ...part } },
});

describe('body scene', () => {
  it('keeps "strain unknown" and "recovery unknown" apart', async () => {
    const { made, seen } = start({ reducedMotion: true }, 200);
    const base = sampleBody('push', NOW);
    made.update(
      change(
        change(change(base, 'quads', { strain: null, recovery: 0.8 }), 'lats', { strain: 0.7, recovery: null }),
        'neck',
        {
          strain: Number.NaN,
          recovery: Number.NaN,
          injured: true,
        },
      ),
    );
    const at = (id: RegionId) =>
      [...(seen.uniforms.uNow!.value as Float32Array)]
        .slice(REGION_IDS.indexOf(id) * 4)
        .slice(0, 4)
        .map((v) => Math.round(v * 100) / 100);
    // strain, recovery, strain known, recovery known
    expect(at('quads')).toEqual([0, 0.8, 0, 1]);
    expect(at('lats')).toEqual([0.7, 0, 1, 0]);
    expect(at('neck')).toEqual([0, 0, 0, 0]);
    expect(at('biceps')).toEqual([0.3, 0.74, 1, 1]);
    expect((seen.uniforms.uHurt!.value as Float32Array)[REGION_IDS.indexOf('neck') * 2]).toBe(1);
  });

  it('draws a new usual range and a new pulse while motion is reduced', async () => {
    const { made, seen } = start({ reducedMotion: true }, 200);
    const first = sampleBody('push', NOW);
    made.update(first);
    await run(6);
    const settled = seen.pictures;
    await run(3);
    expect(seen.pictures).toBe(settled); // nothing new, nothing drawn
    made.update({ ...first, overall: { ...first.overall, usual: [0.2, 0.4] } });
    await run(2);
    expect(seen.pictures).toBe(settled + 1);
    made.update({ ...first, heart: undefined });
    await run(2);
    expect(seen.pictures).toBe(settled + 2);
    expect(seen.uniforms.uPulse!.value).toBe(0);
  });

  it('keeps the coarser body, and says nothing failed, when a finer one cannot be read', async () => {
    broken = 'body-high.bin';
    const onFail = vi.fn();
    const { made, seen } = start({ onFail }, 200);
    made.update(sampleBody('push', NOW));
    await run(6);
    expect(made.stats().level).toBe('low');
    made.resize(640, 900, 1);
    await run(20);
    expect(onFail).not.toHaveBeenCalled();
    expect(asked.filter((name) => name === broken)).toHaveLength(1);
    const before = seen.pictures;
    await run(2);
    expect(seen.pictures).toBeGreaterThan(before);
  });

  it.each(['missing', 'cut'])(
    'starts with the coarser body when the finest file is %s on a cold start',
    async (how) => {
      if (how === 'missing') broken = 'body-high.bin';
      else cut = 'body-high.bin';
      const [onFail, onReady] = [vi.fn(), vi.fn()];
      const { made, seen } = start({ onFail, onReady }, 900);
      made.update(sampleBody('push', NOW));
      await run(12);
      expect(onFail).not.toHaveBeenCalled();
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(made.stats().level).toBe('mid');
      expect(made.stats().meshBytes).toBeGreaterThan(0);
      expect(asked.filter((name) => name === 'body-high.bin')).toHaveLength(1);
      const before = seen.pictures;
      await run(2);
      expect(seen.pictures).toBeGreaterThan(before);
    },
  );

  it('fails once when there is no body at all', async () => {
    broken = 'body-low.bin';
    const onFail = vi.fn();
    start({ onFail }, 200);
    await run(6);
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  it('takes no name it does not know', async () => {
    const last: { frame: BodyFrame | null } = { frame: null };
    const { made } = start({ reducedMotion: true, onFrame: (frame) => (last.frame = frame) }, 200);
    made.update(sampleBody('push', NOW));
    await run(6);
    made.select('foo' as RegionId);
    await run(2);
    expect(last.frame?.pick).toBeNull();
    made.select('quads');
    await run(2);
    expect(last.frame?.pick).not.toBeNull();
  });
});
