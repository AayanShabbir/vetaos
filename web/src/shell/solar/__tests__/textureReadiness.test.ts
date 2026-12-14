import { describe, expect, it, vi } from 'vitest';
import { createSolarController, type SolarScheduler, type ThreeModuleLike } from '../solarScene';

const SUN_URL = '/assets/planets/4k_sun.webp';
const SKY_URL = '/assets/planets/4k_stars_milky_way.webp';
const EARTH_URL = '/assets/planets/4k_earth_day.webp';

class FakeScheduler implements SolarScheduler {
  private nextId = 1;
  private timeMs = 0;
  private queue = new Map<number, (time: number) => void>();

  requestAnimationFrame = (cb: (time: number) => void): number => {
    const id = this.nextId++;
    this.queue.set(id, cb);
    return id;
  };
  cancelAnimationFrame = (id: number): void => {
    this.queue.delete(id);
  };
  now = (): number => this.timeMs;
  step(dtMs = 16): void {
    this.timeMs += dtMs;
    const entries = Array.from(this.queue.entries());
    this.queue.clear();
    for (const [, cb] of entries) cb(this.timeMs);
  }
}

type UrlPolicy = (url: string) => 'load' | 'missing' | 'error';

function createLoaderThree(policy: UrlPolicy) {
  const requested: string[] = [];

  class Vec3 {
    x: number;
    y: number;
    z: number;
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x: number, y: number, z: number) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
    copy(v: Vec3) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    }
    clone() {
      return new Vec3(this.x, this.y, this.z);
    }
    add(v: Vec3) {
      this.x += v.x;
      this.y += v.y;
      this.z += v.z;
      return this;
    }
    multiplyScalar(s: number) {
      this.x *= s;
      this.y *= s;
      this.z *= s;
      return this;
    }
    project() {
      return this;
    }
  }

  class Obj3D {
    position = new Vec3();
    rotation = { x: 0, y: 0, z: 0 };
    scale = new Vec3(1, 1, 1);
    visible = true;
    add() {
      return this;
    }
  }

  class Mat {
    opacity = 1;
    dispose() {}
  }

  class Geo {
    rotateX() {
      return this;
    }
    setAttribute() {}
    setIndex() {}
    setFromPoints() {
      return this;
    }
    dispose() {}
  }

  const three = {
    Scene: class extends Obj3D {
      background: unknown = null;
    },
    PerspectiveCamera: class extends Obj3D {
      aspect = 1;
      fov = 42;
      updateProjectionMatrix() {}
      lookAt() {}
    },
    WebGLRenderer: class {
      domElement: HTMLCanvasElement;
      toneMapping: unknown = null;
      toneMappingExposure = 1;
      outputColorSpace: unknown = null;
      constructor(cfg: Record<string, unknown>) {
        this.domElement = cfg.canvas as HTMLCanvasElement;
      }
      setPixelRatio() {}
      setSize() {}
      render() {}
      dispose() {}
    },
    SphereGeometry: Geo,
    RingGeometry: Geo,
    PlaneGeometry: Geo,
    BufferGeometry: Geo,
    BufferAttribute: class {},
    PointsMaterial: Mat,
    Points: Obj3D,
    MeshBasicMaterial: Mat,
    MeshStandardMaterial: Mat,
    ShaderMaterial: class {
      uniforms: Record<string, { value: unknown }>;
      vertexShader: string;
      fragmentShader: string;
      side?: unknown;
      constructor(opts: {
        uniforms: Record<string, { value: unknown }>;
        vertexShader: string;
        fragmentShader: string;
        side?: unknown;
      }) {
        this.uniforms = opts.uniforms;
        this.vertexShader = opts.vertexShader;
        this.fragmentShader = opts.fragmentShader;
        this.side = opts.side;
      }
      dispose() {}
    },
    LineBasicMaterial: Mat,
    Mesh: class extends Obj3D {
      material?: unknown;
      constructor(_geo?: unknown, mat?: unknown) {
        super();
        this.material = mat;
      }
    },
    LineLoop: Obj3D,
    Group: Obj3D,
    AmbientLight: class extends Obj3D {
      intensity: number;
      constructor(_c: unknown, i: number) {
        super();
        this.intensity = i;
      }
    },
    PointLight: Obj3D,
    TextureLoader: class {
      load(
        url: string,
        onLoad?: (tex: unknown) => void,
        _onProgress?: undefined,
        onError?: (err: unknown) => void,
      ) {
        requested.push(url);
        const tex = {
          url,
          colorSpace: null as unknown,
          anisotropy: 1,
          generateMipmaps: false,
          minFilter: null as unknown,
          wrapS: null as unknown,
          dispose() {},
        };
        const action = policy(url);
        if (action === 'load') onLoad?.(tex);
        if (action === 'error') onError?.(new Error('decode failed'));
        return tex;
      }
    },
    Color: class {},
    Vector3: Vec3,
    DoubleSide: 2,
    BackSide: 1,
    AdditiveBlending: 2,
    NormalBlending: 1,
    SRGBColorSpace: 'srgb',
    NoColorSpace: 'none',
    ACESFilmicToneMapping: 'ACESFilmicToneMapping',
    LinearMipmapLinearFilter: 'LinearMipmapLinearFilter',
    RepeatWrapping: 'RepeatWrapping',
  };

  return { three: three as unknown as ThreeModuleLike, requested };
}

describe('SolarStage texture readiness', () => {
  it('counts real Sun draws once priority Sun texture is loaded and bound while off-screen planets stay missing', () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three, requested } = createLoaderThree((url) =>
      url === SUN_URL || url === SKY_URL ? 'load' : 'missing',
    );
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: false,
      scheduler,
      onFallback,
    });

    try {
      ctrl.start();
      scheduler.step(16);
      scheduler.step(16);
      const state = ctrl.getState();
      expect(state.frameCount).toBeGreaterThan(0);
      expect(state.texturedFrames).toBeGreaterThan(0);
      expect(onFallback).not.toHaveBeenCalled();
      expect(requested).toContain(SUN_URL);
      expect(requested.some((url) => url !== SUN_URL && url !== SKY_URL)).toBe(false);
    } finally {
      ctrl.dispose();
    }
  });

  it('counts Earth focus draws only when Earth priority textures are loaded and bound', () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three } = createLoaderThree((url) =>
      url === SUN_URL || url === SKY_URL || url.includes('earth') ? 'load' : 'missing',
    );
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'earth',
      reducedMotion: false,
      scheduler,
      onFallback,
    });

    try {
      ctrl.start();
      scheduler.step(16);
      scheduler.step(16);
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      expect(onFallback).not.toHaveBeenCalled();
    } finally {
      ctrl.dispose();
    }
  });

  it('does not count missing or placeholder Earth priority textures', () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three } = createLoaderThree((url) =>
      url === SUN_URL || url === SKY_URL || (url.includes('earth') && url !== EARTH_URL)
        ? 'load'
        : 'missing',
    );
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'earth',
      reducedMotion: false,
      scheduler,
      onFallback,
    });

    try {
      ctrl.start();
      for (let i = 0; i < 4; i += 1) scheduler.step(16);
      expect(ctrl.getState().texturedFrames).toBe(0);
      expect(onFallback).not.toHaveBeenCalled();
    } finally {
      ctrl.dispose();
    }
  });

  it('rejects failed priority textures and falls back without counting textured frames', () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three } = createLoaderThree((url) => (url === SUN_URL ? 'error' : 'load'));
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: false,
      scheduler,
      onFallback,
    });

    try {
      ctrl.start();
      scheduler.step(16);
      expect(onFallback).toHaveBeenCalledWith('texture-error');
      expect(ctrl.getState().mode).toBe('fallback');
      expect(ctrl.getState().texturedFrames).toBe(0);
    } finally {
      ctrl.dispose();
    }
  });

  it('counts reduced-motion Earth priority textures without waiting for off-screen deferred backlog', () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three } = createLoaderThree((url) =>
      url === SUN_URL || url === SKY_URL || url.includes('earth') ? 'load' : 'missing',
    );
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'earth',
      reducedMotion: true,
      scheduler,
      onFallback,
    });

    try {
      ctrl.start();
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      expect(onFallback).not.toHaveBeenCalled();
    } finally {
      ctrl.dispose();
    }
  });

  it('holds textured readiness until after first paint when a paint gate is supplied', async () => {
    const scheduler = new FakeScheduler();
    const onFallback = vi.fn();
    const { three } = createLoaderThree((url) =>
      url === SUN_URL || url === SKY_URL ? 'load' : 'missing',
    );
    let resolvePaint!: () => void;
    const afterFirstPaint = new Promise<void>((resolve) => {
      resolvePaint = resolve;
    });
    const ctrl = createSolarController({
      three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: false,
      scheduler,
      onFallback,
      afterFirstPaint,
    });

    try {
      ctrl.start();
      scheduler.step(16);
      scheduler.step(16);
      expect(ctrl.getState().frameCount).toBeGreaterThan(0);
      expect(ctrl.getState().texturedFrames).toBe(0);

      resolvePaint();
      await Promise.resolve();
      await Promise.resolve();
      scheduler.step(16);
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
    } finally {
      ctrl.dispose();
    }
  });
});
