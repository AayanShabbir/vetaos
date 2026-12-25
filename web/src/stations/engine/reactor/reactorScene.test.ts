import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { targetBytes, tilesFor } from './bloom';
import { createReactorScene, GLITCH_SECONDS, MAX_SIDE, type ReactorPalette } from './reactorScene';
import type { ReactorThree } from './three';
import type { ReactorState, ReactorTool } from './types';

/** A three.js that draws nothing and remembers what was made and freed. */
function fakeThree() {
  const alive = new Set<object>();
  const attributes: Record<string, Float32Array> = {};
  const uniforms: Record<string, { value: unknown }> = {};
  const counts = { renders: 0, tiles: new Set<string>() };
  class Thing {
    [key: string]: unknown;
    constructor() {
      alive.add(this);
    }
    dispose() {
      alive.delete(this);
    }
  }
  class Node {
    rotation = { set: vi.fn() };
    position = { set: vi.fn() };
    add = vi.fn();
  }
  class Buffers extends Thing {
    setAttribute(name: string, attribute: { array: Float32Array }) {
      attributes[name] = attribute.array;
    }
    setIndex = vi.fn();
  }
  class Attribute {
    constructor(public array: Float32Array) {}
  }
  class Picture extends Thing {
    texture = {};
    viewport = { set: vi.fn() };
    setSize = vi.fn();
  }
  class Material extends Thing {
    uniforms: Record<string, { value: unknown }>;
    constructor(options: { uniforms: Record<string, { value: unknown }> }) {
      super();
      this.uniforms = options.uniforms;
      Object.assign(uniforms, options.uniforms);
    }
  }
  class Renderer extends Thing {
    info = {
      reset: vi.fn(),
      render: { calls: 0, triangles: 0 },
      memory: { geometries: 0, textures: 0 },
      programs: [],
    };
    capabilities = { getMaxAnisotropy: () => 1 };
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    setClearColor = vi.fn();
    setRenderTarget = vi.fn();
    clear = vi.fn();
    render = () => {
      counts.renders += 1;
    };
  }
  class Camera extends Node {
    setViewOffset = (...at: number[]) => counts.tiles.add(at.join());
    clearViewOffset = vi.fn();
  }
  const three = {
    WebGLRenderer: Renderer,
    WebGLRenderTarget: Picture,
    Scene: Node,
    Group: Node,
    Mesh: Node,
    PerspectiveCamera: Camera,
    BufferGeometry: Buffers,
    InstancedBufferGeometry: Buffers,
    BufferAttribute: Attribute,
    InstancedBufferAttribute: Attribute,
    RawShaderMaterial: Material,
    DataTexture: Thing,
    CanvasTexture: Thing,
    DataUtils: { toHalfFloat: (value: number) => value },
  } as unknown as ReactorThree;
  return { three, alive, attributes, uniforms, counts };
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
const tool = (over: Partial<ReactorTool> = {}): ReactorTool => ({
  id: 'a',
  name: 'A',
  share: 1,
  active: 1,
  eventsPerSecond: 1,
  state: 'running',
  lastEventAt: null,
  limitLeft: null,
  ...over,
});
const state = (over: Partial<ReactorTool> = {}, alive = 1): ReactorState => ({
  source: { state: 'sample', asOf: null },
  tools: [tool(over)],
  stages: null,
  alive,
});

const loseContext = vi.fn();
let words: object | null;
beforeEach(() => {
  loseContext.mockClear();
  words = new Proxy(
    { measureText: () => ({ width: 100 }) },
    { get: (own, key) => Reflect.get(own, key) ?? (() => undefined), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgl2'
      ? { isContextLost: () => false, getExtension: () => ({ loseContext }) }
      : words) as never);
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

function start(data = state(), reducedMotion = false) {
  const fake = fakeThree();
  const scene = createReactorScene(fake.three, document.createElement('canvas'), {
    palette,
    reducedMotion,
  });
  scene.resize(400, 400, 1);
  scene.update(data);
  return { ...fake, scene };
}
const seconds = (n: number) => vi.advanceTimersByTime(n * 1000);
/** How many events are on their way to the core. */
const onTheWay = (uniforms: Record<string, { value: unknown }>) => {
  const rows = uniforms.uPulse!.value as number[];
  return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => rows[i * 4 + 3]! > 0).length;
};

describe('what the scene holds', () => {
  it('frees everything, the context too, when it cannot finish', () => {
    const { three, alive } = fakeThree();
    words = null;
    expect(() => createReactorScene(three, document.createElement('canvas'), { palette })).toThrow(
      /No 2D canvas/,
    );
    expect(alive.size).toBe(0);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('frees everything once when it is disposed', () => {
    const { scene, alive } = start();
    expect(alive.size).toBeGreaterThan(10);
    scene.dispose();
    scene.dispose();
    expect(alive.size).toBe(0);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('stays under 60 MB at every size, and under 60 draw calls', () => {
    const words2 = (4096 * 256 + 1024 * 768 * 2) * 1.34 + 8192;
    for (let side = 100; side <= MAX_SIDE; side += 1) {
      expect(targetBytes(side, side) + words2).toBeLessThan(60e6);
      const [across, down] = tilesFor(side);
      // Six meshes and a copy for each tile, then the glow and the screen.
      expect(across * down * 7 + 10).toBeLessThan(60);
    }
  });

  it('draws a large picture in tiles that cover all of it', () => {
    const { scene, counts } = start();
    scene.resize(1300, 1300, 1);
    seconds(0.1);
    expect([...counts.tiles]).toEqual([
      '1300,1300,0,650,650,650',
      '1300,1300,650,650,650,650',
      '1300,1300,0,0,650,650',
      '1300,1300,650,0,650,650',
    ]);
  });
});

describe('events', () => {
  it('is felt in the core when it lands, where it came in, and then it fades', () => {
    const { scene, uniforms } = start();
    seconds(6);
    const core = () => uniforms.uCore!.value as number;
    const hit = () => uniforms.uHit!.value as number[];
    const calm = core();
    expect(hit()[2]).toBe(0);
    scene.pulse('a', 'event');
    seconds(1);
    expect(core()).toBeCloseTo(calm);
    seconds(0.35);
    expect(core()).toBeGreaterThan(calm * 1.15);
    expect(hit()[0]).toBeCloseTo(Math.PI);
    expect(hit()[2]).toBe(1);
    seconds(3);
    expect(core()).toBeCloseTo(calm);
    expect(hit()[2]).toBe(0);
  });

  it('swells in a rush of events, but never more than a little', () => {
    const { scene, uniforms } = start();
    seconds(6);
    const calm = uniforms.uCore!.value as number;
    let top = 0;
    for (let i = 0; i < 100; i += 1) {
      scene.pulse('a', 'event');
      seconds(0.03);
      top = Math.max(top, uniforms.uCore!.value as number);
    }
    expect(top).toBeGreaterThan(calm);
    expect(top).toBeLessThanOrEqual(calm * 1.6);
  });

  it('lets an event leave on time when reduced motion starts on its way', () => {
    const { scene, uniforms } = start();
    seconds(1);
    scene.pulse('a', 'event');
    seconds(0.5);
    scene.setReducedMotion(true);
    seconds(0.1);
    expect(onTheWay(uniforms)).toBe(1);
    seconds(1);
    expect(onTheWay(uniforms)).toBe(0);
  });

  it('lets a still event move on when reduced motion ends', () => {
    const { scene, uniforms } = start(state(), true);
    seconds(0.1);
    scene.pulse('a', 'event');
    seconds(1);
    scene.setReducedMotion(false);
    seconds(0.6);
    expect(onTheWay(uniforms)).toBe(1);
    seconds(1);
    expect(onTheWay(uniforms)).toBe(0);
  });
});

describe('a tool that breaks', () => {
  it('has a real number for its light in every frame, also in the first after a rest', () => {
    const { scene, attributes, counts } = start(state({ state: 'idle', active: 0 }, 0));
    seconds(12);
    const still = counts.renders;
    seconds(1);
    expect(counts.renders).toBe(still);
    scene.update(state({ state: 'failed' }, 0));
    for (let i = 0; i < 20; i += 1) {
      seconds(GLITCH_SECONDS / 9);
      expect([...attributes.iC!].every(Number.isFinite)).toBe(true);
    }
  });
});
