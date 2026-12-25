import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeBits, type VetaBits } from './bits';
import { createVetaScene, type VetaPalette } from './scene';
import type { ThreeLike } from './three';

/** Counts what is made and what is freed. It draws nothing. */
function fakeThree(sampleCounts = [4]) {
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
    renderOrder = 0;
    material?: { options: Record<string, unknown> };
    aim = [0, 0, 0];
    lookAt(...to: number[]) {
      this.aim = to;
    }
    updateProjectionMatrix() {}
  }
  const cameras: Node[] = [];
  /** What was drawn into which target, in order. */
  const renders: { target: Target | null; scene: Node }[] = [];
  class Target extends Item {
    texture = {};
    samples = 0;
    size = [0, 0];
    setSize(w: number, h: number) {
      this.size = [w, h];
    }
  }
  const loseContext = vi.fn();
  // Like a real driver: it has its own list of sample counts and takes the next one up.
  const gl = {
    isContextLost: () => false,
    getExtension: () => ({ loseContext }),
    RENDERBUFFER: 1,
    SAMPLES: 2,
    getInternalformatParameter: () => Int32Array.from(sampleCounts),
  };
  let target: Target | null = null;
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
    setRenderTarget(next: Target | null) {
      target = next;
    }
    setClearColor() {}
    clear() {}
    render(scene: Node) {
      renders.push({ target, scene });
      counts.calls += scene.children.filter((c) => c.visible).length;
    }
    getContext() {
      return gl;
    }
  }
  const three = {
    NoBlending: 0,
    AdditiveBlending: 2,
    WebGLRenderer: Renderer,
    WebGLRenderTarget: Target,
    Scene: Node,
    PerspectiveCamera: class extends Node {
      constructor() {
        super();
        cameras.push(this);
      }
    },
    BufferGeometry: Geometry,
    InstancedBufferGeometry: Geometry,
    BufferAttribute: class {},
    InstancedBufferAttribute: class {},
    RawShaderMaterial: class extends Item {
      uniforms: unknown;
      constructor(public options: { uniforms: unknown }) {
        super();
        this.uniforms = options.uniforms;
      }
    },
    Mesh: class extends Node {
      constructor(
        public geometry: Geometry,
        public override material: Item & { options: Record<string, unknown> },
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
  return { three: three as unknown as ThreeLike, made, freed, size, loseContext, renders, cameras };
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
  const build = (sampleCounts?: number[]) => {
    const fake = fakeThree(sampleCounts);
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
    [380, 460, 1, [4]],
    [380, 460, 2, [4]],
    [380, 460, 2, [8, 4, 2]],
    [380, 460, 2, [16, 8]],
    [380, 900, 2, [4]],
    [520, 1200, 3, [4]],
  ])('keeps the dock at %i x %i, ratio %i, on a driver with %j samples, under 40,000 bits and 20 MB', (w, h, ratio, driver) => {
    const { scene, size, renders } = build(driver);
    scene.resize(w, h, ratio);
    runFrame(16);
    const stats = scene.stats()!;
    expect(stats.level).toBe('dock');
    expect(stats.bits).toBeLessThanOrEqual(40_000);
    expect(stats.gpuBytes).toBeLessThanOrEqual(20_000_000);
    // The same sum by hand, with the samples this driver really takes: colour, depth, the read copy, bloom, the canvas,
    // and at least 4 MB for her bits, hair and face shapes.
    const asked = renders[0]!.target!.samples;
    const real = Math.min(...driver.filter((count) => count >= asked));
    expect(size[0]! * size[1]! * (real * 8 + 8 + 4 / 3 + 8) + 4_000_000).toBeLessThanOrEqual(20_000_000);
    // Not paid for with a blurred picture: a driver that has two samples keeps more pixels than one that starts at four.
    if (h < 500 && driver.includes(4)) expect(size[0]).toBeGreaterThanOrEqual(w * Math.min(ratio, driver.includes(2) ? 1.5 : 1.25));
  });

  it('draws the picture once: the air behind her is the first thing in the same scene', () => {
    const { scene, renders } = build();
    scene.resize(1200, 900, 1);
    runFrame(16);
    // A target with samples is resolved after every render into it.
    const sampled = renders.filter(({ target }) => target && target.samples > 0);
    expect(sampled).toHaveLength(1);
    const first = [...sampled[0]!.scene.children].sort((a, b) => a.renderOrder - b.renderOrder);
    expect(first[0]!.renderOrder).toBeLessThan(first[1]!.renderOrder);
    expect(first[0]!.material!.options).toMatchObject({ depthTest: false, depthWrite: false, transparent: false });
  });

  describe('on a page that is wide and low', () => {
    /** Heights on screen, -1 at the lower edge and 1 at the upper one, and places from side to side. */
    const frame = (w: number, h: number, { scene, cameras, size, renders } = build()) => {
      scene.resize(w, h, 1);
      runFrame(16);
      const eye = cameras[0]!.position;
      const tilt = Math.atan2(eye.y - cameras[0]!.aim[1]!, eye.z);
      const reach = Math.tan((10 * Math.PI) / 180);
      const show = (x: number, y: number, z: number) => {
        const [dy, dz] = [y - eye.y, eye.z - z];
        const depth = dz * Math.cos(tilt) - dy * Math.sin(tilt);
        return { x: x / depth / reach / (w / h), y: (dy * Math.cos(tilt) + dz * Math.sin(tilt)) / depth / reach };
      };
      const her = renders[0]!.scene.children.find((c) => c.renderOrder === 0)!;
      const uniforms = her.material!.options.uniforms as Record<string, { value: never }>;
      return { show, size, ring: { ...(uniforms.uRing!.value as { y: number; z: number }), radius: uniforms.uRadius!.value as number } };
    };
    const SIZES = [
      [480, 250],
      [700, 300],
      [1119, 250],
      [1119, 520],
      [1119, 576],
      [1680, 620],
      [1680, 700],
      [1680, 830],
      [380, 460],
    ] as const;

    it.each(SIZES)('shows the whole ring and the whole head at %i x %i', (w, h) => {
      const { show, ring } = frame(w, h);
      // The ring at its widest: the loudest voice, the red line and a lit tick.
      const widest = ring.radius + 0.104;
      for (let deg = 0; deg < 360; deg += 5) {
        const at = show(Math.cos((deg * Math.PI) / 180) * widest, ring.y + Math.sin((deg * Math.PI) / 180) * widest, ring.z + 0.012);
        expect(Math.abs(at.x)).toBeLessThan(1);
        expect(Math.abs(at.y)).toBeLessThan(1);
      }
      // The knot of her hair, risen with the open skull, leaning in as far as she does.
      const hair = bits.guides.position;
      for (let i = 0; i < hair.length; i += 3) expect(show(hair[i]!, hair[i + 1]! + 0.2, hair[i + 2]! + 0.4).y).toBeLessThan(1);
    });

    it('is drawn sharp: a page does not pay the budget of a dock', () => {
      for (const [w, h] of SIZES) expect(frame(w, h).size).toEqual([w, h]);
    });

    it('never gets smaller when the page gives her more height', () => {
      const one = build();
      const head = (h: number) => {
        const { show } = frame(1119, h, one);
        return (show(0, 1, 0).y - show(0, -0.75, 0).y) * h;
      };
      let last = 0;
      for (let h = 250; h <= 850; h += 15) {
        const size = head(h);
        expect(size, `${h} px high`).toBeGreaterThan(last);
        last = size;
      }
      // At 60 % of a 960 px window her face, chin to crown, takes half of the box.
      expect(head(561) / 2 / 561).toBeGreaterThan(0.49);
    });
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
