import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as solarConfig from '../solarConfig';
import { createSolarController, type SolarScheduler, type ThreeModuleLike } from '../solarScene';

interface ManifestFileEntry {
  file: string;
  width?: number;
  height?: number;
}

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

function createInspectorThree(maxAnisotropy = 16) {
  const sphereCalls: Array<{ r: number; wSeg: number; hSeg: number }> = [];
  const ringCalls: Array<{ inner: number; outer: number; thetaSeg: number; phiSeg?: number }> = [];
  const bufferGeometries: Array<{
    attributes: Record<string, { array: Float32Array; itemSize: number }>;
    index: { array: Uint16Array } | null;
  }> = [];
  const shaderMaterials: Array<{
    uniforms: Record<string, { value: unknown }>;
    vertexShader: string;
    fragmentShader: string;
    side?: unknown;
    dispose: () => void;
  }> = [];
  const standardMaterialCalls: unknown[] = [];
  const pointsCalls: Array<{
    geo: { attributes: Record<string, { array: Float32Array; itemSize: number }> };
    mat: { uniforms?: Record<string, { value: unknown }>; fragmentShader?: string };
  }> = [];
  const loadedTextures: Array<{
    url: string;
    colorSpace: unknown;
    anisotropy: number;
    generateMipmaps: boolean;
    minFilter: unknown;
    wrapS: unknown;
  }> = [];
  let rendererInstance: Record<string, unknown> | null = null;
  const initTextureCalls: Array<{ url?: string }> = [];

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
    children: Obj3D[] = [];
    visible = true;
    add(c: Obj3D) {
      this.children.push(c);
      return this;
    }
  }

  class Geo {
    attributes: Record<string, { array: Float32Array; itemSize: number }> = {};
    index: { array: Uint16Array; itemSize: number } | null = null;
    rotateX() {
      return this;
    }
    setAttribute(name: string, attr: { array: Float32Array; itemSize: number }) {
      this.attributes[name] = attr;
    }
    setIndex(attr: { array: Uint16Array; itemSize: number }) {
      this.index = attr;
    }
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
      capabilities = { getMaxAnisotropy: () => maxAnisotropy };
      constructor(cfg: Record<string, unknown>) {
        this.domElement = cfg.canvas as HTMLCanvasElement;
        rendererInstance = this as unknown as Record<string, unknown>;
      }
      setPixelRatio() {}
      setSize() {}
      render() {}
      initTexture(tex: { url?: string }) {
        initTextureCalls.push(tex);
      }
      dispose() {}
    },
    SphereGeometry: class extends Geo {
      constructor(r: number, wSeg: number, hSeg: number) {
        super();
        sphereCalls.push({ r, wSeg, hSeg });
      }
    },
    RingGeometry: class extends Geo {
      constructor(inner: number, outer: number, thetaSeg: number, phiSeg?: number) {
        super();
        ringCalls.push({ inner, outer, thetaSeg, phiSeg });
      }
    },
    PlaneGeometry: Geo,
    BufferGeometry: class extends Geo {
      constructor() {
        super();
        bufferGeometries.push(this);
      }
    },
    BufferAttribute: class {
      array: Float32Array;
      itemSize: number;
      constructor(array: Float32Array, itemSize: number) {
        this.array = array;
        this.itemSize = itemSize;
      }
    },
    PointsMaterial: class {
      dispose() {}
    },
    Points: class extends Obj3D {
      constructor(geo: Geo, mat: { uniforms?: Record<string, { value: unknown }>; fragmentShader?: string }) {
        super();
        pointsCalls.push({ geo, mat });
      }
    },
    MeshBasicMaterial: class {
      dispose() {}
    },
    MeshStandardMaterial: class {
      constructor(opts: unknown) {
        standardMaterialCalls.push(opts);
      }
      dispose() {}
    },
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
        shaderMaterials.push(this);
      }
      dispose() {}
    },
    LineBasicMaterial: class {
      dispose() {}
    },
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
      intensity = 1;
      constructor(_c: unknown, i: number) {
        super();
        this.intensity = i;
      }
    },
    PointLight: Obj3D,
    TextureLoader: class {
      load(url: string, onLoad?: (t: unknown) => void) {
        const tex = {
          url,
          colorSpace: null as unknown,
          anisotropy: 1,
          generateMipmaps: false,
          minFilter: null as unknown,
          wrapS: null as unknown,
          dispose() {},
        };
        loadedTextures.push(tex);
        onLoad?.(tex);
        return tex;
      }
    },
    Color: class {},
    Vector3: Vec3,
    DoubleSide: 'DoubleSide',
    BackSide: 'BackSide',
    AdditiveBlending: 'AdditiveBlending',
    NormalBlending: 'NormalBlending',
    SRGBColorSpace: 'srgb',
    NoColorSpace: 'none',
    ACESFilmicToneMapping: 'ACESFilmicToneMapping',
    LinearMipmapLinearFilter: 'LinearMipmapLinearFilter',
    RepeatWrapping: 'RepeatWrapping',
  };

  return {
    three: three as unknown as ThreeModuleLike,
    sphereCalls,
    ringCalls,
    bufferGeometries,
    shaderMaterials,
    standardMaterialCalls,
    pointsCalls,
    loadedTextures,
    initTextureCalls,
    getRenderer: () => rendererInstance,
  };
}

describe('Solar 4K Upgrade', () => {
  it('manifest.json lists all 4K hero maps at 4096x2048, ring at 4096x256, and every solarConfig asset URL exists in manifest', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/assets/planets/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { files: ManifestFileEntry[] };
    const byFile = new Map(manifest.files.map((f) => [f.file, f]));

    const expected4kMaps = [
      '4k_sun.webp',
      '4k_mercury.webp',
      '4k_mercury_normal.webp',
      '4k_venus_surface.webp',
      '4k_venus_atmosphere.webp',
      '4k_earth_day.webp',
      '4k_earth_night.webp',
      '4k_earth_clouds.webp',
      '4k_earth_normal.webp',
      '4k_earth_specular.webp',
      '4k_mars.webp',
      '4k_mars_normal.webp',
      '4k_jupiter.webp',
      '4k_saturn.webp',
      '4k_stars_milky_way.webp',
    ];
    for (const file of expected4kMaps) {
      const entry = byFile.get(file);
      expect(entry, `manifest missing ${file}`).toBeDefined();
      expect(entry?.width).toBe(4096);
      expect(entry?.height).toBe(2048);
    }

    const ringEntry = byFile.get('4k_saturn_ring_alpha.webp');
    expect(ringEntry, 'manifest missing 4k_saturn_ring_alpha.webp').toBeDefined();
    expect(ringEntry?.width).toBe(4096);
    expect(ringEntry?.height).toBe(256);

    const cfg = solarConfig as Record<string, unknown>;
    const urls: string[] = [
      String(cfg.SUN_TEXTURE_URL),
      String(cfg.SKY_DOME_TEXTURE_URL),
    ];
    for (const p of solarConfig.PLANET_SPECS as unknown as ReadonlyArray<Record<string, unknown>>) {
      for (const key of ['textureUrl', 'ringTextureUrl', 'normalTextureUrl', 'nightTextureUrl', 'cloudsTextureUrl', 'specularTextureUrl']) {
        if (typeof p[key] === 'string') urls.push(p[key] as string);
      }
    }
    for (const u of urls) {
      expect(u.startsWith('/assets/planets/'), `expected /assets/planets/ prefix for ${u}`).toBe(true);
      const leaf = u.replace('/assets/planets/', '');
      expect(byFile.has(leaf), `manifest missing ${leaf}`).toBe(true);
    }
  });

  it('exports 4K config constants for anisotropy, segments, exposure, stars, and sky', () => {
    const cfg = solarConfig as Record<string, unknown>;
    expect(cfg.SOLAR_TEXTURE_ANISOTROPY_CAP).toBe(8);
    expect(cfg.RING_RADIAL_SEGMENTS).toBe(128);
    expect(cfg.TONE_MAPPING_EXPOSURE).toBeCloseTo(1.08, 2);
    expect(cfg.STAR_COUNT).toBe(2400);
    // The terminal skin shows no sky picture.
    expect(cfg.SKY_EXPOSURE).toBe(0);
    expect(cfg.SPHERE_SEGMENTS).toEqual({
      planet: [96, 64],
      sun: [128, 64],
    });
    expect(solarConfig.SUN_TEXTURE_URL).toBe('/assets/planets/4k_sun.webp');
  });

  it('configures ACESFilmicToneMapping, SRGBColorSpace, anisotropy cap, and high-res geometries', () => {
    const inspector = createInspectorThree(16);
    const canvas = document.createElement('canvas');
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas,
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    const renderer = inspector.getRenderer()!;
    expect(renderer.toneMapping).toBe('ACESFilmicToneMapping');
    expect(renderer.toneMappingExposure).toBeCloseTo(1.08, 2);
    expect(renderer.outputColorSpace).toBe('srgb');

    // Sun 128x64, planets >= 96x64, Saturn ring 128 radial & >= 64 theta
    const sunSphere = inspector.sphereCalls.find((s) => s.r === solarConfig.SUN_RADIUS);
    expect(sunSphere).toBeDefined();
    expect(sunSphere!.wSeg).toBeGreaterThanOrEqual(128);
    expect(sunSphere!.hSeg).toBeGreaterThanOrEqual(64);

    for (const p of solarConfig.PLANET_SPECS) {
      const planetSphere = inspector.sphereCalls.find((s) => s.r === p.radius);
      expect(planetSphere, `missing sphere for ${p.id}`).toBeDefined();
      expect(planetSphere!.wSeg).toBeGreaterThanOrEqual(96);
      expect(planetSphere!.hSeg).toBeGreaterThanOrEqual(64);
    }

    expect(inspector.ringCalls.length).toBeGreaterThanOrEqual(1);
    expect(inspector.ringCalls[0]!.thetaSeg).toBeGreaterThanOrEqual(128);
    expect(inspector.ringCalls[0]!.phiSeg ?? 0).toBeGreaterThanOrEqual(64);

    // Textures get anisotropy = min(8, max), mipmaps, RepeatWrapping on S, and proper colorSpace
    expect(inspector.loadedTextures.length).toBeGreaterThan(10);
    for (const tex of inspector.loadedTextures) {
      expect(tex.anisotropy).toBe(8);
      expect(tex.generateMipmaps).toBe(true);
      expect(tex.minFilter).toBe('LinearMipmapLinearFilter');
      expect(tex.wrapS).toBe('RepeatWrapping');
      if (tex.url.includes('normal') || tex.url.includes('specular') || tex.url.includes('ring_alpha')) {
        expect(tex.colorSpace).toBe('none');
      } else {
        expect(tex.colorSpace).toBe('srgb');
      }
    }

    ctrl.dispose();
  });

  it('animates Sun uTime per frame and freezes uTime under prefers-reduced-motion', () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });
    ctrl.start();

    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms && 'uTime' in m.uniforms);
    expect(sunMat, 'Sun ShaderMaterial must have uTime uniform').toBeDefined();
    const t0 = Number(sunMat!.uniforms.uTime!.value);
    scheduler.step(50);
    const t1 = Number(sunMat!.uniforms.uTime!.value);
    expect(t1).toBeGreaterThan(t0);

    ctrl.setReducedMotion(true);
    const tFrozen = Number(sunMat!.uniforms.uTime!.value);
    scheduler.step(50);
    expect(Number(sunMat!.uniforms.uTime!.value)).toBe(tFrozen);

    ctrl.dispose();
  });

  it('uses unified hero ShaderMaterials in close mode (zero MeshStandardMaterial) and radial ring/planet shadows on Saturn', () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'saturn',
      reducedMotion: true,
      scheduler,
      onFallback: () => {},
    });

    expect(inspector.standardMaterialCalls).toHaveLength(0);

    const ringMat = inspector.shaderMaterials.find((m) => 'uRingMap' in m.uniforms && 'uInnerR' in m.uniforms);
    expect(ringMat, 'Saturn ring must use radial ShaderMaterial').toBeDefined();
    expect(ringMat!.fragmentShader).toMatch(/shadow|uPlanetRadius|uPlanetCenter/i);

    const saturnMat = inspector.shaderMaterials.find(
      (m) => 'uMap' in m.uniforms && /ringShadow|uRingInner|uRingOuter/i.test(m.fragmentShader),
    );
    expect(saturnMat, 'Saturn planet shader must include ring-shadow term').toBeDefined();

    // Starfield uses Points + ShaderMaterial with 2400 stars and circular gl_PointCoord discard
    const starPoints = inspector.pointsCalls.find((p) => p.geo.attributes.position?.array.length === 2400 * 3);
    expect(starPoints, 'Starfield must use 2400 Points').toBeDefined();
    expect(starPoints!.mat.fragmentShader).toContain('gl_PointCoord');
    expect(starPoints!.mat.fragmentShader).toContain('discard');
    expect(starPoints!.mat.fragmentShader).toContain('smoothstep');

    ctrl.dispose();
  });

  it('caps backing pixel ratio via computeSolarPixelRatio to <= 5.6 MP', () => {
    expect(solarConfig.computeSolarPixelRatio(1440, 900, 2)).toBe(2);
    expect(solarConfig.computeSolarPixelRatio(1024, 600, 2)).toBe(2);
    const ratio1080 = solarConfig.computeSolarPixelRatio(1920, 1080, 2);
    expect(ratio1080).toBeLessThanOrEqual(1.7);
    expect(ratio1080).toBeGreaterThanOrEqual(1.5);
    expect(1920 * 1080 * ratio1080 * ratio1080).toBeLessThanOrEqual(5_600_000);
  });

  it('halves the Sun bloom HDR intermediate at Retina backing sizes and leaves ordinary-DPI sizing untouched', () => {
    // 1440x900 at DPR 1 (the Linux path) and smaller high-DPI windows keep the native intermediate.
    expect(solarConfig.computeSunBloomScale(1440, 900, 1)).toBe(1);
    expect(solarConfig.computeSunBloomScale(2560, 1440, 1)).toBe(1);
    expect(solarConfig.computeSunBloomScale(1024, 600, 2)).toBe(1);
    expect(solarConfig.computeSunBloomScale(0, 900, 2)).toBe(1);
    expect(solarConfig.computeSunBloomScale(1440, 900, Number.NaN)).toBe(1);

    // 1440x900 at DPR 2 backs 5.184 MP: the HDR intermediate drops to quarter pixels (1440x900).
    const scale2 = solarConfig.computeSunBloomScale(1440, 900, 2);
    expect(scale2).toBe(0.5);
    expect(Math.max(1, Math.round(1440 * 2 * scale2))).toBe(1440);
    expect(Math.max(1, Math.round(900 * 2 * scale2))).toBe(900);
    // Above DPR 2 the helper never asks for more than the DPR 2 backing size.
    expect(solarConfig.computeSunBloomScale(1440, 900, 3)).toBe(scale2);
  });

  it('tints per-body atmosphere shells and fades out cleanly at the outer limb', () => {
    const inspector = createInspectorThree();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'earth',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });

    const atmoMats = inspector.shaderMaterials.filter((m) => 'uAtmoColor' in m.uniforms);
    expect(atmoMats.length).toBeGreaterThanOrEqual(5);
    for (const m of atmoMats) {
      expect(m.fragmentShader).toContain('outerFade');
      expect(m.fragmentShader).toContain('smoothstep');
    }

    const byId = new Map(solarConfig.PLANET_SPECS.map((p) => [p.id, p]));
    expect(byId.get('mercury')?.atmoColor).toBeUndefined();
    expect(byId.get('earth')?.atmoColor?.[2]).toBeGreaterThan(byId.get('earth')?.atmoColor?.[0] ?? 1);
    expect(byId.get('venus')?.atmoColor?.[0]).toBeGreaterThan(byId.get('venus')?.atmoColor?.[2] ?? 1);
    expect(byId.get('mars')?.atmoColor?.[0]).toBeGreaterThan(byId.get('mars')?.atmoColor?.[2] ?? 1);
    expect(byId.get('saturn')?.atmoStrength).toBeLessThanOrEqual(0.2);
    // The Earth, which Overview draws with these values, has no air glow and no lit rim.
    expect(byId.get('earth')?.atmoStrength).toBe(0);
    expect(solarConfig.OVERVIEW_PLANET_STYLES.earth?.rimStrength).toBe(0);

    ctrl.dispose();
  });

  it('hides Sun corona and non-focused planets in close planet focus, and sets Jupiter GRS yaw', () => {
    const inspector = createInspectorThree();
    const scene = { children: [] as unknown[] };
    const origScene = inspector.three.Scene;
    inspector.three.Scene = class extends (origScene as unknown as { new (): { background: unknown; add(c: unknown): unknown } }) {
      constructor() {
        super();
        return Object.assign(this, {
          add: (c: unknown) => {
            scene.children.push(c);
            return this;
          },
        });
      }
    } as unknown as typeof inspector.three.Scene;

    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'mercury',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });

    const coronaMat = inspector.shaderMaterials.find((m) => 'uHasNoiseMap' in m.uniforms);
    expect(coronaMat).toBeDefined();
    expect(coronaMat!.uniforms.uIntensity!.value).toBe(0);
    expect(coronaMat!.fragmentShader).toContain('nearHide');

    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms);
    expect(sunMat).toBeDefined();
    expect(sunMat!.fragmentShader).not.toMatch(/min\s*\(\s*surface\s*,\s*vec3/);

    ctrl.setFocus('overview');
    expect(coronaMat!.uniforms.uIntensity!.value).toBe(1);

    ctrl.dispose();
  });

  it('drains deferredLoads under reducedMotion=true so all 18 assets load and texturedFrames>0 with frozen Sun uTime', () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: true,
      scheduler,
      onFallback: () => {},
    });
    ctrl.start();

    const urls = inspector.loadedTextures.map((t) => t.url);
    expect(urls).toHaveLength(18);
    expect(urls).toContain('/assets/planets/4k_mercury_normal.webp');
    expect(urls).toContain('/assets/planets/4k_venus_atmosphere.webp');
    expect(urls).toContain('/assets/planets/4k_mars_normal.webp');
    expect(urls).toContain('/assets/planets/4k_saturn_ring_alpha.webp');

    const state = ctrl.getState();
    expect(state.texturedFrames).toBeGreaterThan(0);

    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms && 'uTime' in m.uniforms);
    const t0 = Number(sunMat!.uniforms.uTime!.value);
    scheduler.step(50);
    ctrl.setFocus('saturn');
    expect(Number(sunMat!.uniforms.uTime!.value)).toBe(t0);

    ctrl.dispose();
  });

  it('decodes once with flipY, crops strips from that oriented bitmap at matching texture rows, bounds per-frame upload budget, and prioritizes currentFocus', async () => {
    const origFetch = globalThis.fetch;
    const origCreateImageBitmap = globalThis.createImageBitmap;
    const createdTex: Array<{ flipY: boolean }> = [];
    class FakeTex {
      colorSpace: unknown = null;
      anisotropy = 1;
      generateMipmaps = false;
      minFilter: unknown = null;
      wrapS: unknown = null;
      flipY = true;
      needsUpdate = false;
      isDataTexture = false;
      image: unknown = null;
      dispose() {}
      constructor() {
        createdTex.push(this);
      }
    }

    const bitmapOpts: Array<{ kind: 'full' | 'crop'; opts: unknown }> = [];
    const pixelStoreCalls: unknown[][] = [];
    const texSubImageCalls: unknown[][] = [];
    const generateMipmapCalls: number[] = [];

    globalThis.fetch = (async () => ({
      ok: true,
      blob: async () => new Blob([]),
    })) as unknown as typeof fetch;
    // Each crop records the source row it was cut from (srcY); full decode spans rows 0..2047.
    globalThis.createImageBitmap = (async (_src: unknown, sx?: unknown, sy?: number, _sw?: number, sh?: number, opts?: unknown) => {
      if (typeof sx !== 'number') {
        // full decode: createImageBitmap(blob, options)
        bitmapOpts.push({ kind: 'full', opts: sx });
        return { width: 4096, height: 2048, close: () => {} };
      }
      bitmapOpts.push({ kind: 'crop', opts });
      return { width: 4096, height: sh, srcY: sy, close: () => {} };
    }) as unknown as typeof createImageBitmap;

    const inspector = createInspectorThree();
    (inspector.three as unknown as Record<string, unknown>).Texture = FakeTex;
    const origWebGLRenderer = inspector.three.WebGLRenderer;
    inspector.three.WebGLRenderer = class extends (origWebGLRenderer as unknown as { new (o: Record<string, unknown>): Record<string, unknown> }) {
      properties = { get: () => ({ __webglTexture: {} }) };
      getContext() {
        return {
          TEXTURE_2D: 0x0de1,
          UNPACK_FLIP_Y_WEBGL: 0x9240,
          RGBA: 0x1908,
          UNSIGNED_BYTE: 0x1401,
          bindTexture() {},
          pixelStorei: (...args: unknown[]) => pixelStoreCalls.push(args),
          texSubImage2D: (...args: unknown[]) => texSubImageCalls.push(args),
          generateMipmap: () => generateMipmapCalls.push(1),
        };
      }
    } as unknown as typeof inspector.three.WebGLRenderer;

    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    try {
      ctrl.start();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();

      // Immediate focus switch to mars while camera is unsettled
      scheduler.step(16);
      ctrl.setFocus('mars');
      expect(ctrl.getState().settled).toBe(false);

      // During unsettled Mars transition, non-Mars uploads are deferred and each frame is bounded
      for (let i = 0; i < 6; i += 1) {
        const beforeSub = texSubImageCalls.length;
        scheduler.step(16);
        expect(texSubImageCalls.length - beforeSub).toBeLessThanOrEqual(2);
      }

      // Settle and drain all 18 textures; per-frame budget uploads bounded strips/frame (< 180 frames total)
      let frames = 0;
      while (ctrl.getState().texturedFrames === 0 && frames < 2000) {
        await new Promise((r) => setTimeout(r, 0));
        const beforeSub = texSubImageCalls.length;
        scheduler.step(40);
        expect(texSubImageCalls.length - beforeSub).toBeLessThanOrEqual(8);
        frames += 1;
      }

      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      expect(texSubImageCalls.length).toBeGreaterThanOrEqual(18 * 6);
      expect(generateMipmapCalls.length).toBe(18);
      expect(pixelStoreCalls).toHaveLength(0);
      // Single source of truth: every full decode is flipY; crops use from-image because their source is already oriented.
      const fulls = bitmapOpts.filter((b) => b.kind === 'full');
      const crops = bitmapOpts.filter((b) => b.kind === 'crop');
      expect(fulls.length).toBeGreaterThan(0);
      expect(fulls.every((b) => (b.opts as { imageOrientation?: string })?.imageOrientation === 'flipY')).toBe(true);
      expect(crops.every((b) => (b.opts as { imageOrientation?: string })?.imageOrientation === 'from-image')).toBe(true);
      // Full and strip decodes share one alpha/colour policy so strip pixels equal the applyBitmap pixels.
      expect(bitmapOpts.every((b) => (b.opts as { premultiplyAlpha?: string })?.premultiplyAlpha === 'none' && (b.opts as { colorSpaceConversion?: string })?.colorSpaceConversion === 'none')).toBe(true);
      expect(createdTex.every((t) => t.flipY === false)).toBe(true);
      // Strip i must land at the texture row it was cut from (same orientation as the full image).
      expect(texSubImageCalls.every((a) => a[3] === (a[6] as { srcY: number }).srcY)).toBe(true);
    } finally {
      ctrl.dispose();
      globalThis.fetch = origFetch;
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  it('falls back to native initTexture when __webglTexture is unavailable (never leaves empty DataTexture)', async () => {
    const origFetch = globalThis.fetch;
    const origCreateImageBitmap = globalThis.createImageBitmap;
    const createdTextures: Array<{ isDataTexture?: boolean; image?: unknown }> = [];
    class FakeTex {
      colorSpace: unknown = null;
      anisotropy = 1;
      generateMipmaps = true;
      minFilter: unknown = null;
      wrapS: unknown = null;
      flipY = true;
      needsUpdate = false;
      isDataTexture = false;
      image: unknown = null;
      dispose() {}
      constructor() {
        createdTextures.push(this);
      }
    }

    globalThis.fetch = (async () => ({ ok: true, blob: async () => new Blob([]) })) as unknown as typeof fetch;
    globalThis.createImageBitmap = (async () => ({
      width: 4096,
      height: 2048,
      close: () => {},
    })) as unknown as typeof createImageBitmap;

    const inspector = createInspectorThree();
    (inspector.three as unknown as Record<string, unknown>).Texture = FakeTex;
    const origWebGLRenderer = inspector.three.WebGLRenderer;
    inspector.three.WebGLRenderer = class extends (origWebGLRenderer as unknown as { new (o: Record<string, unknown>): Record<string, unknown> }) {
      properties = { get: () => ({}) }; // __webglTexture missing
      getContext() {
        return {
          TEXTURE_2D: 0x0de1,
          RGBA: 0x1908,
          UNSIGNED_BYTE: 0x1401,
          bindTexture() {},
          texSubImage2D() {},
          generateMipmap() {},
        };
      }
    } as unknown as typeof inspector.three.WebGLRenderer;

    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    try {
      ctrl.start();
      for (let i = 0; i < 2000; i += 1) {
        await new Promise((r) => setTimeout(r, 0));
        scheduler.step(40);
      }
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      const nullDataTex = createdTextures.filter((t) => t.isDataTexture && (t.image as { data?: unknown })?.data === null);
      expect(nullDataTex).toHaveLength(0);
    } finally {
      ctrl.dispose();
      globalThis.fetch = origFetch;
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  it('prioritizes currentFocus in fetchQueue', async () => {
    const origFetch = globalThis.fetch;
    const origCreateImageBitmap = globalThis.createImageBitmap;
    const fetchedUrls: string[] = [];
    const resolvers: Array<() => void> = [];

    globalThis.fetch = ((url: string) => {
      fetchedUrls.push(url);
      return new Promise((res) => {
        resolvers.push(() => res({ ok: true, blob: async () => new Blob([]) } as Response));
      });
    }) as unknown as typeof fetch;
    globalThis.createImageBitmap = (async () => ({ width: 512, height: 512, close: () => {} })) as unknown as typeof createImageBitmap;

    const inspector = createInspectorThree();
    (inspector.three as unknown as Record<string, unknown>).Texture = class {
      colorSpace: unknown = null;
      anisotropy = 1;
      generateMipmaps = true;
      minFilter: unknown = null;
      wrapS: unknown = null;
      flipY = true;
      needsUpdate = false;
      dispose() {}
    };
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    try {
      ctrl.start();
      scheduler.step(16);
      scheduler.step(16);
      // Switch focus to saturn while initial fetches are in-flight and deferredLoads are queued
      ctrl.setFocus('saturn');
      for (let i = 0; i < 30; i += 1) {
        while (resolvers.length > 0) resolvers.shift()!();
        await new Promise((r) => setTimeout(r, 0));
        scheduler.step(50);
      }
      const saturnIdx = fetchedUrls.findIndex((u) => u.includes('saturn'));
      const neptuneIdx = fetchedUrls.findIndex((u) => u.includes('neptune'));
      expect(saturnIdx).toBeGreaterThanOrEqual(0);
      expect(saturnIdx).toBeLessThan(neptuneIdx);
    } finally {
      ctrl.dispose();
      globalThis.fetch = origFetch;
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  it('handles setReducedMotion false->true->false mid-load and dispose() mid-load cleanly', async () => {
    const origFetch = globalThis.fetch;
    const origCreateImageBitmap = globalThis.createImageBitmap;
    let resolvePendingStrip!: () => void;
    let stripIdx = 0;
    let closedBitmaps = 0;

    globalThis.fetch = (async () => ({ ok: true, blob: async () => new Blob([]) })) as unknown as typeof fetch;
    globalThis.createImageBitmap = ((_src: unknown, sx?: number) => {
      if (sx === undefined) {
        return Promise.resolve({
          width: 4096,
          height: 2048,
          close: () => { closedBitmaps += 1; },
        });
      }
      stripIdx += 1;
      if (stripIdx === 1) {
        return new Promise((res) => {
          resolvePendingStrip = () => res({ width: 4096, height: 171, close: () => { closedBitmaps += 1; } });
        });
      }
      return Promise.resolve({ width: 4096, height: 171, close: () => { closedBitmaps += 1; } });
    }) as unknown as typeof createImageBitmap;

    const inspector = createInspectorThree();
    (inspector.three as unknown as Record<string, unknown>).Texture = class {
      colorSpace: unknown = null;
      anisotropy = 1;
      generateMipmaps = true;
      minFilter: unknown = null;
      wrapS: unknown = null;
      flipY = true;
      needsUpdate = false;
      isDataTexture = false;
      image: unknown = null;
      dispose() {}
    };
    const origWebGLRenderer = inspector.three.WebGLRenderer;
    inspector.three.WebGLRenderer = class extends (origWebGLRenderer as unknown as { new (o: Record<string, unknown>): Record<string, unknown> }) {
      properties = { get: () => ({ __webglTexture: {} }) };
      getContext() {
        return {
          TEXTURE_2D: 0x0de1,
          RGBA: 0x1908,
          UNSIGNED_BYTE: 0x1401,
          bindTexture() {},
          texSubImage2D() {},
          generateMipmap() {},
        };
      }
    } as unknown as typeof inspector.three.WebGLRenderer;

    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    try {
      ctrl.start();
      scheduler.step(16);
      await new Promise((r) => setTimeout(r, 10));
      // Toggle false -> true while strip 1 is still pending
      ctrl.setReducedMotion(true);
      resolvePendingStrip();
      for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 5));
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      const initCountAfterReduced = inspector.initTextureCalls.length;

      // Toggle true -> false; must resume rAF without double-uploading
      ctrl.setReducedMotion(false);
      scheduler.step(16);
      expect(inspector.initTextureCalls.length).toBe(initCountAfterReduced);

      // dispose() mid-load on a fresh controller closes bitmaps without throwing
      const ctrl2 = createSolarController({
        three: inspector.three,
        canvas: document.createElement('canvas'),
        initialFocus: 'overview',
        reducedMotion: false,
        scheduler,
        onFallback: () => {},
      });
      ctrl2.start();
      await new Promise((r) => setTimeout(r, 5));
      expect(() => ctrl2.dispose()).not.toThrow();
      expect(closedBitmaps).toBeGreaterThan(0);
    } finally {
      ctrl.dispose();
      globalThis.fetch = origFetch;
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  it('enforces P6.5 shader craft invariants (Sun, Corona, Saturn, Venus, Mercury, Starfield, Overview Orbits)', () => {
    const inspector = createInspectorThree();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'overview',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });

    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms)!;
    expect(sunMat.fragmentShader).not.toContain('surface.g = min');
    expect(sunMat.fragmentShader).not.toContain('surface.b = min');
    expect(sunMat.fragmentShader).toContain('eddington');

    const coronaMat = inspector.shaderMaterials.find((m) => 'uHasNoiseMap' in m.uniforms)!;
    expect(coronaMat.fragmentShader).not.toContain('sin(theta * 31');
    expect(coronaMat.fragmentShader).toContain('radialDecay');

    const saturnMat = inspector.shaderMaterials.find(
      (m) => 'uMap' in m.uniforms && 'uIsSaturn' in m.uniforms,
    )!;
    expect(saturnMat.fragmentShader).toContain('polarBlend');
    expect(saturnMat.fragmentShader).not.toContain('vec3(1.32)');
    expect(saturnMat.fragmentShader).toContain('uIsMercury > 0.5 ? 0.0');

    const ringMat = inspector.shaderMaterials.find((m) => 'uRingMap' in m.uniforms && 'uInnerR' in m.uniforms)!;
    expect(ringMat.fragmentShader).toContain('cassiniGap');
    expect(ringMat.fragmentShader).toContain('enckeGap');
    expect(ringMat.fragmentShader).toContain('microRinglets');

    const venusCloudMat = inspector.shaderMaterials.find(
      (m) => 'uIsVenus' in m.uniforms && m.uniforms.uIsVenus?.value === 1.0,
    )!;
    expect(venusCloudMat.fragmentShader).not.toContain('vec3(0.42, 0.22, 0.06)');
    expect(venusCloudMat.fragmentShader).toContain('vec3(0.76, 0.56, 0.28)');

    const starMat = inspector.pointsCalls.find((p) => p.geo.attributes.position?.array.length === 2400 * 3)!.mat as {
      vertexShader?: string;
    };
    expect(starMat.vertexShader).toContain('4.5 * uPixelRatio');

    const orbitMat = inspector.shaderMaterials.find((m) => 'uPlanetAngle' in m.uniforms)!;
    expect(orbitMat.fragmentShader).toContain('trail');

    ctrl.dispose();
  });

  it('builds 2-4 tapered limb prominence ribbons and an evenly emissive Sun shader', () => {
    const inspector = createInspectorThree();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });

    // Limb prominences are tapered ribbon strips (position + uv), not torus tubes: 2 to 4 of them.
    const ribbons = inspector.bufferGeometries.filter((g) => g.attributes.position && g.attributes.uv);
    expect(ribbons.length).toBeGreaterThanOrEqual(2);
    expect(ribbons.length).toBeLessThanOrEqual(4);
    for (const ribbon of ribbons) {
      const pos = ribbon.attributes.position!;
      const uv = ribbon.attributes.uv!;
      expect(pos.itemSize).toBe(3);
      expect(uv.itemSize).toBe(2);
      // Two vertices per arc sample, so a full strip has equal vertex and uv corner counts.
      expect(pos.array.length).toBe((uv.array.length / 2) * 3);
      // And it must be indexed as a strip, not read as loose triangles.
      const samples = pos.array.length / 3 / 2;
      expect(ribbon.index).not.toBeNull();
      expect(ribbon.index!.array.length).toBe((samples - 1) * 6);
    }

    // Surface shader: unlit emission with low-contrast granulation and spot structure, and
    // the flat HDR core colour. The old bulb-hotspot term must stay gone.
    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms)!;
    expect(sunMat.fragmentShader).toContain('worleyCell');
    expect(sunMat.fragmentShader).toContain('umbra');
    expect(sunMat.fragmentShader).toContain('vec3(1.0, 0.93, 0.78)');
    expect(sunMat.fragmentShader).not.toContain('vec3(1.40, 1.28, 0.90)');

    ctrl.dispose();
  });

  it('draws the Sun close-up flat: no corona, limb plasma, stars or bloom, and no backdrop of its own', () => {
    expect(solarConfig.SUN_GLOW).toBe(false);
    const inspector = createInspectorThree();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });
    const corona = inspector.shaderMaterials.find((m) => 'uHasNoiseMap' in m.uniforms)!;
    expect(corona.uniforms.uIntensity!.value).toBe(0);
    ctrl.setFocus('overview');
    expect(corona.uniforms.uIntensity!.value).toBe(1);
    ctrl.setFocus('sun');
    expect(corona.uniforms.uIntensity!.value).toBe(0);
    ctrl.dispose();
  });

  it('rejects sunspot fragments outside the widest penumbra reach before their noise work', () => {
    const inspector = createInspectorThree();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: true,
      scheduler: new FakeScheduler(),
      onFallback: () => {},
    });

    const sunMat = inspector.shaderMaterials.find((m) => 'uSunMap' in m.uniforms)!;
    // pR * max wobble = 0.120 * 1.18 = 0.1416 rad; cos(0.142) = 0.98993, so cosA < 0.9898 is outside it.
    expect(sunMat.fragmentShader).toContain('cosA < 0.9898');
    // The spot structure itself (umbra, penumbra, fibrils) still runs inside the reach.
    expect(sunMat.fragmentShader).toContain('float penumbra');
    expect(sunMat.fragmentShader).toContain('float fibrils');
    expect(sunMat.fragmentShader).toContain('acos(clamp(cosA');

    ctrl.dispose();
  });

  it('defers off-focus planet diffuse textures in single-planet focus and paces deferredLoads at most 1 per cooldown', () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'mars',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
    });

    // At init (focus=mars): only sun + sky + mars diffuse + mars normal = 4 textures loaded up front
    expect(inspector.loadedTextures.length).toBe(4);
    expect(inspector.loadedTextures.map((t) => t.url)).toContain('/assets/planets/4k_mars.webp');
    expect(inspector.loadedTextures.map((t) => t.url)).toContain('/assets/planets/4k_mars_normal.webp');

    ctrl.start();
    const counts: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const before = inspector.loadedTextures.length;
      scheduler.step(16);
      counts.push(inspector.loadedTextures.length - before);
    }
    // Never bursts more than 1 deferred load per frame
    expect(Math.max(...counts)).toBeLessThanOrEqual(1);
    expect(inspector.loadedTextures.length).toBeGreaterThan(4);
    expect(inspector.loadedTextures.length).toBeLessThan(18);

    ctrl.dispose();
  });

  it('loads only the Sun for the Sun close-up, and the sky and planets once another view needs them', async () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    let resolveFirstPaint!: () => void;
    const afterFirstPaint = new Promise<void>((resolve) => {
      resolveFirstPaint = resolve;
    });
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: false,
      scheduler,
      onFallback: () => {},
      afterFirstPaint,
    });

    try {
      const urls = () => inspector.loadedTextures.map((t) => t.url);
      const hero = ['/assets/planets/4k_sun.webp'];
      ctrl.start();
      expect(urls()).toEqual(hero);

      for (let i = 0; i < 20; i += 1) scheduler.step(16);
      expect(ctrl.getState().frameCount).toBeGreaterThanOrEqual(3);
      expect(urls()).toEqual(hero);

      resolveFirstPaint();
      for (let i = 0; i < 80; i += 1) {
        await Promise.resolve();
        scheduler.step(16);
      }
      expect(urls()).toEqual(hero);

      ctrl.setFocus('overview');
      for (let i = 0; i < 200; i += 1) {
        await Promise.resolve();
        scheduler.step(16);
      }
      expect(urls()).toContain('/assets/planets/4k_stars_milky_way.webp');
      expect(urls()).toContain('/assets/planets/4k_earth_day.webp');
      expect(urls()).toContain('/assets/planets/4k_saturn_ring_alpha.webp');
      expect(inspector.loadedTextures).toHaveLength(18);
    } finally {
      ctrl.dispose();
    }
  });

  it('holds the reduced-motion drain while the Sun fills the view, then loads all 18 with frozen Sun uTime', async () => {
    const inspector = createInspectorThree();
    const scheduler = new FakeScheduler();
    let resolveFirstPaint!: () => void;
    const afterFirstPaint = new Promise<void>((resolve) => {
      resolveFirstPaint = resolve;
    });
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: true,
      scheduler,
      onFallback: () => {},
      afterFirstPaint,
    });

    try {
      const urls = () => inspector.loadedTextures.map((t) => t.url);
      const hero = ['/assets/planets/4k_sun.webp'];
      ctrl.start();
      expect(urls()).toEqual(hero);
      expect(ctrl.getState().texturedFrames).toBe(0);

      const sunMat = inspector.shaderMaterials.find(
        (m) => 'uSunMap' in m.uniforms && 'uTime' in m.uniforms,
      )!;
      const t0 = Number(sunMat.uniforms.uTime!.value);
      scheduler.step(50);
      expect(Number(sunMat.uniforms.uTime!.value)).toBe(t0);

      ctrl.setReducedMotion(false);
      ctrl.setReducedMotion(true);
      expect(urls()).toEqual(hero);

      resolveFirstPaint();
      await Promise.resolve();
      await Promise.resolve();
      expect(urls()).toEqual(hero);
      ctrl.setFocus('overview');
      expect(urls()).toHaveLength(18);
      expect(ctrl.getState().texturedFrames).toBeGreaterThan(0);
      expect(Number(sunMat.uniforms.uTime!.value)).toBe(t0);
    } finally {
      ctrl.dispose();
    }
  });

  it('does not resume a gated reduced-motion drain after stop, dispose, or switch to motion', async () => {
    const hero = ['/assets/planets/4k_sun.webp'];
    const make = () => {
      const inspector = createInspectorThree();
      let resolveFirstPaint!: () => void;
      const afterFirstPaint = new Promise<void>((resolve) => {
        resolveFirstPaint = resolve;
      });
      const ctrl = createSolarController({
        three: inspector.three,
        canvas: document.createElement('canvas'),
        initialFocus: 'sun',
        reducedMotion: true,
        scheduler: new FakeScheduler(),
        onFallback: () => {},
        afterFirstPaint,
      });
      return { inspector, ctrl, resolveFirstPaint };
    };

    for (const mode of ['stop', 'dispose'] as const) {
      const { inspector, ctrl, resolveFirstPaint } = make();
      ctrl.start();
      if (mode === 'stop') ctrl.stop();
      else ctrl.dispose();
      resolveFirstPaint();
      await Promise.resolve();
      await Promise.resolve();
      expect(inspector.loadedTextures.map((t) => t.url), mode).toEqual(hero);
      if (mode === 'stop') ctrl.dispose();
    }

    const unstarted = make();
    unstarted.resolveFirstPaint();
    await Promise.resolve();
    expect(unstarted.inspector.loadedTextures.map((t) => t.url)).toEqual(hero);
    unstarted.ctrl.start();
    expect(unstarted.inspector.loadedTextures.map((t) => t.url)).toEqual(hero);
    unstarted.ctrl.setFocus('overview');
    expect(unstarted.inspector.loadedTextures).toHaveLength(18);
    unstarted.ctrl.dispose();

    const scheduler = new FakeScheduler();
    const inspector = createInspectorThree();
    let resolveToggle!: () => void;
    const afterFirstPaint = new Promise<void>((resolve) => {
      resolveToggle = resolve;
    });
    const ctrl = createSolarController({
      three: inspector.three,
      canvas: document.createElement('canvas'),
      initialFocus: 'sun',
      reducedMotion: true,
      scheduler,
      onFallback: () => {},
      afterFirstPaint,
    });
    try {
      ctrl.start();
      ctrl.setReducedMotion(false);
      resolveToggle();
      await Promise.resolve();
      await Promise.resolve();
      expect(inspector.loadedTextures.map((t) => t.url)).toEqual(hero);
      ctrl.setFocus('overview');
      for (let i = 0; i < 200; i += 1) {
        await Promise.resolve();
        scheduler.step(16);
      }
      expect(inspector.loadedTextures).toHaveLength(18);
    } finally {
      ctrl.dispose();
    }
  });
});
