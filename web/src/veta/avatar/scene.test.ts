import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeBits, type VetaBits } from './bits';
import { createVetaScene, type VetaPalette } from './scene';
import type { ThreeLike } from './three';

/** Counts what is made and what is freed. It draws nothing. */
function fakeThree() {
  const made = new Set<object>();
  const freed = new Map<object, number>();
  const counts = { calls: 0 };
  class Item {
    constructor() {
      made.add(this);
    }
    dispose() {
      freed.set(this, (freed.get(this) ?? 0) + 1);
    }
  }
  class Vector3 {
    constructor(
      public x = 0,
      public y = 0,
      public z = 0,
    ) {}
    set(x: number, y: number, z: number) {
      Object.assign(this, { x, y, z });
      return this;
    }
  }
  class Geometry extends Item {
    attributes: Record<string, unknown> = {};
    instanceCount = 0;
    setAttribute(name: string, value: unknown) {
      this.attributes[name] = value;
      return this;
    }
    setIndex() {
      return this;
    }
  }
  class Node {
    position = new Vector3();
    visible = true;
    children: Node[] = [];
    add(...items: Node[]) {
      this.children.push(...items);
      return this;
    }
    lookAt() {}
    updateProjectionMatrix() {}
  }
  class Target extends Item {
    texture = {};
    samples = 0;
    size = [0, 0];
    setSize(w: number, h: number) {
      this.size = [w, h];
    }
  }
  const loseContext = vi.fn();
  const gl = { isContextLost: () => false, getExtension: () => ({ loseContext }) };
  const size = [0, 0];
  class Renderer extends Item {
    info = {
      autoReset: true,
      reset: () => (counts.calls = 0),
      get render() {
        return { calls: counts.calls, triangles: counts.calls * 3 };
      },
    };
    setPixelRatio() {}
    setSize(w: number, h: number) {
      size.splice(0, 2, w, h);
    }
    setRenderTarget() {}
    setClearColor() {}
    clear() {}
    render(scene: Node) {
      counts.calls += scene.children.filter((c) => c.visible).length;
    }
    getContext() {
      return gl;
    }
  }
  const three = {
    WebGLRenderer: Renderer,
    WebGLRenderTarget: Target,
    Scene: Node,
    PerspectiveCamera: Node,
    BufferGeometry: Geometry,
    InstancedBufferGeometry: Geometry,
    BufferAttribute: class {},
    InstancedBufferAttribute: class {},
    RawShaderMaterial: class extends Item {
      uniforms: unknown;
      constructor(options: { uniforms: unknown }) {
        super();
        this.uniforms = options.uniforms;
      }
    },
    Mesh: class extends Node {
      constructor(
        public geometry: Geometry,
        public material: Item,
      ) {
        super();
      }
    },
    DataTexture: class extends Item {},
    Color: class {
      r = 0.5;
      g = 0.5;
      b = 0.5;
    },
    Vector3,
  };
  return { three: three as unknown as ThreeLike, made, freed, size, loseContext };
}

const palette = { ground: 'a', steel: 'a', gun: 'a', key: 'a', ice: 'a', hot: 'a', red: 'a' } satisfies VetaPalette;

describe('createVetaScene', () => {
  let bits: VetaBits;
  let frames: FrameRequestCallback[];
  beforeAll(() => {
    const raw = Uint8Array.from(inflateSync(readFileSync('public/assets/veta/veta.bin')));
    bits = decodeBits(raw.buffer);
  });
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => frames.push(next));
    vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  });
  afterEach(() => vi.unstubAllGlobals());
  const runFrame = (time: number) => frames.splice(0).forEach((next) => next(time));
  const build = () => {
    const fake = fakeThree();
    return { ...fake, scene: createVetaScene(fake.three, document.createElement('canvas'), { bits, palette }) };
  };

  it('has no numbers before a frame was drawn', () => {
    const { scene } = build();
    expect(scene.stats()).toBeNull();
    scene.resize(800, 800, 1);
    expect(scene.stats()).toBeNull();
    runFrame(16);
    expect(scene.stats()).toMatchObject({ level: 'full' });
    expect(scene.stats()!.drawCalls).toBeGreaterThan(0);
    expect(scene.stats()!.drawCalls).toBeLessThanOrEqual(60);
  });

  it.each([
    [380, 460, 1],
    [380, 460, 2],
    [380, 900, 2],
    [520, 1200, 3],
  ])('keeps the dock at %i x %i, ratio %i, under 40,000 bits and 20 MB', (w, h, ratio) => {
    const { scene, size } = build();
    scene.resize(w, h, ratio);
    runFrame(16);
    const stats = scene.stats()!;
    expect(stats.level).toBe('dock');
    expect(stats.bits).toBeLessThanOrEqual(40_000);
    expect(stats.gpuBytes).toBeLessThanOrEqual(20_000_000);
    // Not paid for with a blurred picture.
    if (h < 500) expect(size[0]).toBeGreaterThanOrEqual(w * Math.min(ratio, 1.5));
  });

  it('frees one level when it changes to the other, and everything at the end, each once', () => {
    const { scene, made, freed, loseContext } = build();
    scene.resize(1200, 900, 1);
    runFrame(16);
    scene.resize(380, 460, 1);
    runFrame(32);
    expect(scene.stats()!.level).toBe('dock');
    // Morph texture, bits, hair, brows and lashes of the page.
    expect(freed.size).toBeGreaterThanOrEqual(4);
    scene.dispose();
    scene.dispose();
    for (const item of made) expect(freed.get(item), item.constructor.name).toBeGreaterThanOrEqual(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
    runFrame(48);
    expect(frames).toHaveLength(0);
  });

  it('stands still with reduced motion and draws again only when something changed', () => {
    const { scene } = build();
    scene.setReducedMotion(true);
    scene.resize(800, 800, 1);
    runFrame(16);
    expect(frames).toHaveLength(0);
    scene.update({ state: 'idle' });
    expect(frames).toHaveLength(1);
    runFrame(32);
    scene.update({ state: 'idle' });
    expect(frames).toHaveLength(0);
  });

  it('draws nothing while paused', () => {
    const { scene } = build();
    scene.resize(800, 800, 1);
    scene.pause();
    expect(frames).toHaveLength(0);
    scene.resume();
    expect(frames).toHaveLength(1);
  });
});
