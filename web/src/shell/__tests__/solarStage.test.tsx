import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import { DomainsProvider } from '../../data/domainsStore';
import { EngineProvider } from '../../data/engineStore';
import { SolarStage } from '../SolarStage';
import { EarthStage } from '../EarthStage';
import { ViewportShell } from '../ViewportShell';
import { StationProvider } from '../useStation';
import type { SolarScheduler, ThreeModuleLike } from '../solar/solarScene';

class FakeScheduler implements SolarScheduler {
  private nextId = 1;
  private timeMs = 0;
  private queue = new Map<number, (time: number) => void>();

  requestAnimationFrame = (cb: (time: number) => void): number => {
    const id = this.nextId;
    this.nextId += 1;
    this.queue.set(id, cb);
    return id;
  };

  cancelAnimationFrame = (id: number): void => {
    this.queue.delete(id);
  };

  now = (): number => this.timeMs;

  pendingCount(): number {
    return this.queue.size;
  }

  step(dtMs = 16): void {
    this.timeMs += dtMs;
    const entries = Array.from(this.queue.entries());
    this.queue.clear();
    for (const [, cb] of entries) {
      cb(this.timeMs);
    }
  }
}

interface FakeThreeControls {
  three: ThreeModuleLike;
  renderCalls: number;
  disposed: boolean;
  rendererThrows: boolean;
  failNextTexture: boolean;
  triggerTextureError: () => void;
  projectZ: number;
  projectShiftX: number;
  ambientLights: Array<{ color: unknown; intensity: number }>;
  sunLights: Array<{ intensity: number }>;
  shaderMaterials: Array<{ uniforms: Record<string, { value: unknown }>; dispose: () => void }>;
  meshes: Array<{ rotation: { x: number; y: number; z: number }; scale: { x: number; y: number; z: number }; material?: unknown; visible?: boolean }>;
}

function createFakeThree(opts?: { rendererThrows?: boolean }): FakeThreeControls {
  let textureErrorCb: ((err: unknown) => void) | null = null;
  const controls: FakeThreeControls = {
    renderCalls: 0,
    disposed: false,
    rendererThrows: Boolean(opts?.rendererThrows),
    failNextTexture: false,
    projectZ: 0.5,
    projectShiftX: 0,
    ambientLights: [],
    sunLights: [],
    shaderMaterials: [],
    meshes: [],
    triggerTextureError: () => {
      textureErrorCb?.(new Error('decode failed'));
    },
    three: null as unknown as ThreeModuleLike,
  };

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
    // Deterministic stand-in for camera projection: linear NDC, test-controlled depth and horizontal shift.
    project() {
      this.x = (this.x + controls.projectShiftX) / 40;
      this.y = this.y / 25;
      this.z = controls.projectZ;
      return this;
    }
  }

  class Obj3D {
    position = new Vec3();
    rotation = { x: 0, y: 0, z: 0 };
    scale = new Vec3(1, 1, 1);
    children: Obj3D[] = [];
    add(child: Obj3D) {
      this.children.push(child);
      return this;
    }
  }

  class Camera extends Obj3D {
    aspect = 1;
    updateProjectionMatrix() {}
    lookAt() {}
  }

  class Geo {
    rotateX() {
      return this;
    }
    setAttribute() {}
    setFromPoints() {
      return this;
    }
    dispose() {}
  }

  class Mat {
    opacity = 1;
    roughness?: number;
    uniforms: Record<string, { value: unknown }> = {};
    constructor(opts?: { opacity?: number; roughness?: number; uniforms?: Record<string, { value: unknown }> }) {
      if (opts?.opacity !== undefined) this.opacity = opts.opacity;
      if (opts?.roughness !== undefined) this.roughness = opts.roughness;
      if (opts?.uniforms !== undefined) {
        this.uniforms = opts.uniforms;
        controls.shaderMaterials.push(this as unknown as { uniforms: Record<string, { value: unknown }>; dispose: () => void });
      }
    }
    dispose() {}
  }

  class Tex {
    colorSpace: unknown = null;
    dispose() {}
  }

  controls.three = {
    Scene: class extends Obj3D {
      background: unknown = null;
    },
    PerspectiveCamera: Camera,
    WebGLRenderer: class {
      domElement: HTMLCanvasElement;
      constructor(cfg: Record<string, unknown>) {
        if (controls.rendererThrows) {
          throw new Error('WebGL unavailable');
        }
        this.domElement = cfg.canvas as HTMLCanvasElement;
      }
      setPixelRatio() {}
      setSize() {}
      render() {
        controls.renderCalls += 1;
      }
      dispose() {
        controls.disposed = true;
      }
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
    ShaderMaterial: Mat,
    LineBasicMaterial: Mat,
    Mesh: class extends Obj3D {
      material?: unknown;
      visible = true;
      constructor(_geo?: unknown, mat?: unknown) {
        super();
        this.material = mat;
        controls.meshes.push(this);
      }
    },
    LineLoop: Obj3D,
    Group: Obj3D,
    AmbientLight: class extends Obj3D {
      color: unknown;
      intensity: number;
      constructor(color: unknown, intensity: number) {
        super();
        this.color = color;
        this.intensity = intensity;
        controls.ambientLights.push(this);
      }
    },
    PointLight: class extends Obj3D {
      intensity: number;
      constructor(_color: unknown, intensity: number) {
        super();
        this.intensity = intensity;
        controls.sunLights.push(this);
      }
    },
    TextureLoader: class {
      load(
        _url: string,
        onLoad?: (t: Tex) => void,
        _onProgress?: undefined,
        onError?: (err: unknown) => void,
      ) {
        const tex = new Tex();
        if (onError) textureErrorCb = onError;
        if (controls.failNextTexture) {
          onError?.(new Error('decode error'));
        } else {
          onLoad?.(tex);
        }
        return tex;
      }
    },
    Color: class {},
    Vector3: Vec3,
    DoubleSide: 2,
    AdditiveBlending: 2,
    NormalBlending: 1,
    SRGBColorSpace: 'srgb',
  };

  return controls;
}

describe('SolarStage + backdrop arbiter lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('is-earth-paused-hidden');
    document.documentElement.removeAttribute('data-motion');
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    delete window.__vetaEngine;
    delete window.__vetaSolar;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retargets Solar→Solar without remounting or disposing the renderer', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    const loader = vi.fn(async () => fake.three);

    const { rerender } = render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={loader} scheduler={scheduler} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const stage = document.getElementById('solar-stage')!;
    const canvas = document.getElementById('solar-webgl-canvas')!;
    expect(stage).toHaveAttribute('data-focus', 'earth');
    expect(scheduler.pendingCount()).toBe(1);

    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(1);

    rerender(
      <SolarStage active={true} focus="mars" reducedMotion={false} loadThree={loader} scheduler={scheduler} />,
    );
    expect(loader).toHaveBeenCalledTimes(1);
    expect(fake.disposed).toBe(false);
    expect(document.getElementById('solar-webgl-canvas')).toBe(canvas);
    expect(stage).toHaveAttribute('data-focus', 'mars');
    expect(window.__vetaSolar?.getState().focus).toBe('mars');
  });

  it('freezes orbits and snaps to focus under reduced motion', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();

    const { rerender } = render(
      <SolarStage active={true} focus="earth" reducedMotion={true} loadThree={async () => fake.three} scheduler={scheduler} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(scheduler.pendingCount()).toBe(0);
    expect(fake.renderCalls).toBe(1);
    expect(window.__vetaSolar?.getState().settled).toBe(true);

    rerender(
      <SolarStage active={true} focus="jupiter" reducedMotion={true} loadThree={async () => fake.three} scheduler={scheduler} />,
    );
    expect(scheduler.pendingCount()).toBe(0);
    expect(fake.renderCalls).toBe(2);
    expect(window.__vetaSolar?.getState().focus).toBe('jupiter');
    expect(window.__vetaSolar?.getState().settled).toBe(true);
  });

  it('falls back to the focused still on renderer failure, texture decode failure, and context loss', async () => {
    // 1. Renderer construction failure
    const scheduler1 = new FakeScheduler();
    const fakeErr = createFakeThree({ rendererThrows: true });
    const { rerender, unmount } = render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={async () => fakeErr.three} scheduler={scheduler1} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const still1 = document.getElementById('solar-fallback-still') as HTMLImageElement;
    expect(still1).not.toHaveAttribute('hidden');
    expect(still1.getAttribute('src')).toBe('/assets/planets/fallback-earth.webp');

    rerender(
      <SolarStage active={true} focus="mars" reducedMotion={false} loadThree={async () => fakeErr.three} scheduler={scheduler1} />,
    );
    expect(still1.getAttribute('src')).toBe('/assets/planets/fallback-mars.webp');
    unmount();

    // 2. Texture decode failure
    const scheduler2 = new FakeScheduler();
    const fakeTexErr = createFakeThree();
    render(
      <SolarStage active={true} focus="saturn" reducedMotion={false} loadThree={async () => fakeTexErr.three} scheduler={scheduler2} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      fakeTexErr.triggerTextureError();
    });
    const still2 = document.getElementById('solar-fallback-still') as HTMLImageElement;
    expect(still2).not.toHaveAttribute('hidden');
    expect(still2.getAttribute('src')).toBe('/assets/planets/fallback-saturn.webp');
    expect(scheduler2.pendingCount()).toBe(0);
  });

  it('falls back to the focused still on WebGL context loss', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    render(
      <SolarStage active={true} focus="venus" reducedMotion={false} loadThree={async () => fake.three} scheduler={scheduler} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(scheduler.pendingCount()).toBe(1);

    const canvas = document.getElementById('solar-webgl-canvas')!;
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
    expect(still).not.toHaveAttribute('hidden');
    expect(still.getAttribute('src')).toBe('/assets/planets/fallback-venus.webp');
    expect(scheduler.pendingCount()).toBe(0);
  });

  it('uses an overview-specific solar system fallback still in Life instead of fallback-earth.webp', async () => {
    const scheduler = new FakeScheduler();
    const fakeErr = createFakeThree({ rendererThrows: true });
    render(
      <SolarStage active={true} focus="overview" reducedMotion={false} loadThree={async () => fakeErr.three} scheduler={scheduler} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
    expect(still).not.toHaveAttribute('hidden');
    expect(still.getAttribute('src')).toBe('/assets/planets/fallback-overview.webp');
    expect(still.getAttribute('src')).not.toBe('/assets/planets/fallback-earth.webp');
  });

  it('uses the Sun fallback for Sun focus', async () => {
    render(<SolarStage active={true} focus="sun" reducedMotion={false} loadThree={async () => createFakeThree({ rendererThrows: true }).three} scheduler={new FakeScheduler()} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.getElementById('solar-fallback-still')).toHaveAttribute('src', '/assets/planets/fallback-sun.webp');
  });

  it('provides a compact responsive <picture> source for overview fallback while keeping desktop img src', async () => {
    const scheduler = new FakeScheduler();
    const fakeErr = createFakeThree({ rendererThrows: true });
    const { rerender } = render(
      <SolarStage active={true} focus="overview" reducedMotion={false} loadThree={async () => fakeErr.three} scheduler={scheduler} />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
    const picture = still.parentElement;
    expect(picture?.tagName).toBe('PICTURE');
    expect(picture).not.toHaveAttribute('hidden');
    const source = picture?.querySelector('source');
    expect(source).not.toBeNull();
    expect(source?.getAttribute('srcset')).toBe('/assets/planets/fallback-overview-compact.webp');
    expect(source?.getAttribute('media')).toBe('(max-width: 1200px), (max-height: 700px)');
    expect(still.getAttribute('src')).toBe('/assets/planets/fallback-overview.webp');

    rerender(
      <SolarStage active={true} focus="mars" reducedMotion={false} loadThree={async () => fakeErr.three} scheduler={scheduler} />,
    );
    const marsStill = document.getElementById('solar-fallback-still') as HTMLImageElement;
    expect(marsStill.parentElement?.querySelector('source')).toBeNull();
  });

  it('enforces stop-before-start, document.hidden pause/resume, and last-route-wins during Earth import', async () => {
    const simulateMock = vi.fn();
    let resolveEarthImport!: () => void;
    const earthLoader = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveEarthImport = () => {
            window.__vetaEngine = {
              getState: () => ({ mode: 'webgl' }),
              simulateWebGLFallback: simulateMock,
            };
            resolve();
          };
        }),
    );

    const Harness = () => {
      return (
        <MemoryRouter initialEntries={['/life']}>
          <DomainsProvider>
            <EngineProvider>
              <StationProvider>
                <AppRoutes />
              </StationProvider>
            </EngineProvider>
          </DomainsProvider>
        </MemoryRouter>
      );
    };

    render(<Harness />);
    const shell = document.getElementById('v4-viewport-shell')!;
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');

    // Hidden document pauses active producer; visible resumes only current owner
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'none');

    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');

    // Also verify EarthStage defers import until first activation and reconciles last-route-wins
    let importState = 'idle';
    const { rerender: rerenderEarth } = render(
      <MemoryRouter initialEntries={['/life']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              active={false}
              loadEarthEngine={earthLoader}
              onImportStateChange={(s) => {
                importState = s;
              }}
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    expect(earthLoader).not.toHaveBeenCalled();

    // Activate Earth (import starts)
    rerenderEarth(
      <MemoryRouter initialEntries={['/life']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              active={true}
              loadEarthEngine={earthLoader}
              onImportStateChange={(s) => {
                importState = s;
              }}
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    expect(earthLoader).toHaveBeenCalledTimes(1);
    expect(importState).toBe('loading');

    // Quick reversal back to Solar while Earth import is still in flight
    rerenderEarth(
      <MemoryRouter initialEntries={['/life']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              active={false}
              loadEarthEngine={earthLoader}
              onImportStateChange={(s) => {
                importState = s;
              }}
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      resolveEarthImport();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Earth was immediately paused on import completion (last-route-wins)
    expect(importState).toBe('ready');
    expect(simulateMock).toHaveBeenCalledWith(true);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(true);
  });

  it('keeps one backdrop focus on station click and hands off to Earth on Engine click', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const shell = document.getElementById('v4-viewport-shell')!;
    const solar = document.getElementById('solar-stage')!;
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');
    expect(solar).toHaveAttribute('data-focus', 'sun');
    expect(solar).toHaveAttribute('data-active', 'true');

    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');
    expect(solar).toHaveAttribute('data-focus', 'overview');

    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    expect(shell).toHaveAttribute('data-backdrop-owner', 'earth');
    expect(solar).toHaveAttribute('data-active', 'false');
  });

  it('never draws Solar and Earth in the same scheduler frame and cancels deferred start on reversal', async () => {
    localStorage.setItem('vetaos.v4.earthBackdrop', 'on');
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    let currentFrame = 0;
    const drawsByFrame = new Map<number, Set<'solar' | 'earth'>>();
    const recordDraw = (producer: 'solar' | 'earth') => {
      if (!drawsByFrame.has(currentFrame)) drawsByFrame.set(currentFrame, new Set());
      drawsByFrame.get(currentFrame)!.add(producer);
    };

    const origRender = fake.three.WebGLRenderer.prototype.render;
    fake.three.WebGLRenderer.prototype.render = function (...args: unknown[]) {
      recordDraw('solar');
      return (origRender as (...a: unknown[]) => void).apply(this, args);
    };

    const simulateMock = vi.fn((pause: boolean) => {
      if (!pause) {
        recordDraw('earth');
      }
    });
    const earthLoader = vi.fn(async () => {
      window.__vetaEngine = {
        getState: () => ({ mode: 'webgl' }),
        simulateWebGLFallback: simulateMock,
      };
    });

    render(
      <MemoryRouter initialEntries={['/life']}>
        <DomainsProvider>
          <EngineProvider>
            <StationProvider>
              <ViewportShell
                scheduler={scheduler}
                loadThree={async () => fake.three}
                loadEarthEngine={earthLoader}
              />
            </StationProvider>
          </EngineProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Frame 1: Solar draws
    currentFrame = 1;
    act(() => {
      scheduler.step(16);
    });
    expect(drawsByFrame.get(1)).toEqual(new Set(['solar']));

    // Navigate to Engine in frame 1: Solar stops synchronously, Earth is deferred to frame 2
    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    expect(earthLoader).not.toHaveBeenCalled();
    expect(drawsByFrame.get(1)).toEqual(new Set(['solar']));

    // Frame 2: deferred Earth start fires
    currentFrame = 2;
    await act(async () => {
      scheduler.step(16);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(earthLoader).toHaveBeenCalledTimes(1);
    expect(drawsByFrame.get(2)?.has('solar')).toBeFalsy();

    // Navigate back to Life -> Solar deferred to frame 3; then reverse to Engine before frame 3 fires
    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    expect(simulateMock).toHaveBeenCalledWith(true);
    const solarDrawsBeforeReversal = fake.renderCalls;

    // Reversal back to Engine before deferred Solar start fires: cancels Solar start
    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    currentFrame = 3;
    await act(async () => {
      scheduler.step(16);
      await Promise.resolve();
    });

    expect(fake.renderCalls).toBe(solarDrawsBeforeReversal);
    expect(simulateMock).toHaveBeenLastCalledWith(false);
    for (const producers of drawsByFrame.values()) {
      expect(producers.size).toBeLessThanOrEqual(1);
    }
  });

  describe('Life Sun close-up', () => {
    async function mountShell(entry: string, fake: FakeThreeControls) {
      const scheduler = new FakeScheduler();
      const raf = installManualRaf();
      const earthLoader = async () => {
        window.__vetaEngine = { getState: () => ({ mode: 'webgl' }), simulateWebGLFallback: vi.fn() };
      };
      render(
        <MemoryRouter initialEntries={[entry]}>
          <DomainsProvider>
            <EngineProvider>
              <StationProvider>
                <ViewportShell scheduler={scheduler} loadThree={async () => fake.three} loadEarthEngine={earthLoader} />
              </StationProvider>
            </EngineProvider>
          </DomainsProvider>
        </MemoryRouter>,
      );
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      act(() => {
        scheduler.step(16);
      });
      raf.flush();
      return { scheduler, raf };
    }

    function installManualRaf() {
      let nextId = 1;
      const queue = new Map<number, FrameRequestCallback>();
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        const id = nextId;
        nextId += 1;
        queue.set(id, cb);
        return id;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        queue.delete(id);
      });
      return {
        flush: () => {
          const entries = Array.from(queue.entries());
          queue.clear();
          act(() => {
            for (const [, cb] of entries) cb(0);
          });
        },
      };
    }

    it('opens Life on the Sun close-up with no Mars control, no orbit rings and no scale label', async () => {
      const fake = createFakeThree();
      const { scheduler, raf } = await mountShell('/life', fake);
      const solar = document.getElementById('solar-stage')!;
      expect(solar).toHaveAttribute('data-focus', 'sun');
      expect(window.__vetaSolar?.getState().focus).toBe('sun');
      expect(document.getElementById('life-mars-target')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Mars: Open School' })).toBeNull();
      expect(document.querySelectorAll('#solar-stage svg circle')).toHaveLength(0);
      expect(solar).not.toHaveTextContent('Orbital overview');
      expect(window.__vetaSolar?.projectBody?.('mars')).toBeNull();

      for (const tab of ['life-tab-week', 'life-tab-goals', 'life-tab-today']) {
        fireEvent.click(document.querySelector(`[data-testid="${tab}"]`)!);
        act(() => {
          scheduler.step(16);
        });
        raf.flush();
        expect(solar).toHaveAttribute('data-focus', 'sun');
        expect(window.__vetaSolar?.getState().focus).toBe('sun');
      }
    });

    it('keeps School and the other stations on the live overview', async () => {
      const fake = createFakeThree();
      const { scheduler, raf } = await mountShell('/life', fake);
      const shell = document.getElementById('v4-viewport-shell')!;
      const solar = document.getElementById('solar-stage')!;

      fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);
      act(() => {
        scheduler.step(16);
      });
      raf.flush();
      expect(shell).toHaveAttribute('data-domain', 'school');
      expect(solar).toHaveAttribute('data-focus', 'overview');
      expect(window.__vetaSolar?.getState().focus).toBe('overview');
      expect(window.__vetaSolar?.projectFocused?.()).not.toBeNull();
      expect(document.getElementById('solar-stage')).not.toHaveTextContent('Orbital overview · not to scale');
    });

    it('renders the orbital overview caption in the overview state', async () => {
      const scheduler = new FakeScheduler();
      const fake = createFakeThree();
      render(
        <SolarStage
          active={true}
          focus="overview"
          reducedMotion={false}
          loadThree={async () => fake.three}
          scheduler={scheduler}
        />,
      );
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(document.getElementById('solar-stage')).toHaveTextContent('Orbital overview · not to scale');
    });

    it('preserves the Engine Earth handoff', async () => {
      const fake = createFakeThree();
      const { scheduler } = await mountShell('/life', fake);
      const shell = document.getElementById('v4-viewport-shell')!;
      const solar = document.getElementById('solar-stage')!;

      fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
      await act(async () => {
        scheduler.step(16);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(shell).toHaveAttribute('data-backdrop-owner', 'earth');
      expect(solar).toHaveAttribute('data-active', 'false');
    });

    it.each(['/school', '/money', '/engine'])('mounts no Mars control outside Life (%s)', async (entry) => {
      await mountShell(entry, createFakeThree());
      expect(document.getElementById('life-mars-target')).toBeNull();
    });

    it('uses the Sun fallback still on the renderer fallback', async () => {
      await mountShell('/life', createFakeThree({ rendererThrows: true }));
      expect(document.getElementById('solar-fallback-still')).not.toHaveAttribute('hidden');
      expect(document.getElementById('solar-fallback-still')?.getAttribute('src')).toBe('/assets/planets/fallback-sun.webp');
    });

    it('keeps the same route, snapped, under reduced motion', async () => {
      localStorage.setItem('vetaos.v3.reducedMotion', 'true');
      const fake = createFakeThree();
      const { scheduler } = await mountShell('/life', fake);
      expect(scheduler.pendingCount()).toBe(0);
      expect(window.__vetaSolar?.getState().settled).toBe(true);
      expect(window.__vetaSolar?.getState().focus).toBe('sun');
      expect(document.getElementById('solar-stage')).toHaveAttribute('data-focus', 'sun');
    });

    it('shows no HUD guide rings on Life sun, School overview or the Engine sun', async () => {
      await mountShell('/life', createFakeThree());
      expect(document.querySelectorAll('#solar-stage svg circle')).toHaveLength(0);

      fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);
      expect(document.querySelectorAll('#solar-stage svg circle')).toHaveLength(0);

      fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
      expect(document.querySelectorAll('#solar-stage svg circle')).toHaveLength(0);
    });
  });
});

/** Retains every callback it ever scheduled, even after cancelAnimationFrame, to simulate a frame already dequeued by the browser. */
class RetainingScheduler implements SolarScheduler {
  private readonly inner = new FakeScheduler();
  private readonly scheduled: Array<(time: number) => void> = [];

  requestAnimationFrame = (cb: (time: number) => void): number => {
    this.scheduled.push(cb);
    return this.inner.requestAnimationFrame(cb);
  };

  cancelAnimationFrame = (id: number): void => {
    this.inner.cancelAnimationFrame(id);
  };

  now = (): number => this.inner.now();

  pendingCount(): number {
    return this.inner.pendingCount();
  }

  step(dtMs = 16): void {
    this.inner.step(dtMs);
  }

  staleFrame(): (time: number) => void {
    return this.scheduled[0]!;
  }
}

describe('SolarStage P1a lifecycle and WebGL context recovery', () => {
  beforeEach(() => {
    localStorage.clear();
    delete window.__vetaSolar;
    delete window.__planetPendingAnchor;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function flushReady(): Promise<void> {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('ignores the already-dequeued animation frame delivered after a pause/resume cycle', async () => {
    const scheduler = new RetainingScheduler();
    const fake = createFakeThree();
    const loader = vi.fn(async () => fake.three);
    const view = (active: boolean) => (
      <SolarStage active={active} focus="earth" reducedMotion={false} loadThree={loader} scheduler={scheduler} />
    );

    const { rerender, unmount } = render(view(true));
    await flushReady();
    expect(scheduler.pendingCount()).toBe(1);

    const staleFrame = scheduler.staleFrame();

    rerender(view(false));
    expect(scheduler.pendingCount()).toBe(0);
    rerender(view(true));
    expect(scheduler.pendingCount()).toBe(1);

    const rendersBeforeStale = fake.renderCalls;
    act(() => {
      staleFrame(scheduler.now() + 16);
    });
    // The obsolete pre-pause frame must not queue a second live frame.
    expect(scheduler.pendingCount()).toBe(1);
    expect(fake.renderCalls).toBe(rendersBeforeStale);

    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(rendersBeforeStale + 1);
    expect(scheduler.pendingCount()).toBe(1);

    rerender(view(false));
    expect(scheduler.pendingCount()).toBe(0);
    act(() => {
      staleFrame(scheduler.now() + 16);
    });
    expect(scheduler.pendingCount()).toBe(0);
    const rendersAfterStop = fake.renderCalls;

    unmount();
    act(() => {
      staleFrame(scheduler.now() + 16);
    });
    expect(scheduler.pendingCount()).toBe(0);
    expect(fake.renderCalls).toBe(rendersAfterStop);
  });

  it('recovers the scene on webglcontextrestored with a single new loop', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={async () => fake.three} scheduler={scheduler} />,
    );
    await flushReady();

    const canvas = document.getElementById('solar-webgl-canvas')!;
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
    const rendersBeforeLoss = fake.renderCalls;

    const lost = new Event('webglcontextlost', { cancelable: true });
    act(() => {
      canvas.dispatchEvent(lost);
    });
    expect(lost.defaultPrevented).toBe(true);
    expect(scheduler.pendingCount()).toBe(0);
    expect(still).not.toHaveAttribute('hidden');

    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await flushReady();

    // The still covers the gap until the replacement renders its first frame.
    expect(still).not.toHaveAttribute('hidden');
    expect(scheduler.pendingCount()).toBe(1);
    expect(fake.renderCalls).toBe(rendersBeforeLoss);

    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(rendersBeforeLoss + 1);
    expect(still).toHaveAttribute('hidden');
    expect(scheduler.pendingCount()).toBe(1);
  });

  it('ignores spurious and duplicate webglcontextrestored events', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={async () => fake.three} scheduler={scheduler} />,
    );
    await flushReady();
    const canvas = document.getElementById('solar-webgl-canvas')!;
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;

    // Restore on a healthy context changes nothing and keeps the single loop.
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await flushReady();
    expect(still).toHaveAttribute('hidden');
    expect(scheduler.pendingCount()).toBe(1);
    const rendersAfterSpurious = fake.renderCalls;
    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(rendersAfterSpurious + 1);

    // Duplicate restores after a real loss must not spawn a second loop.
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await flushReady();
    expect(scheduler.pendingCount()).toBe(1);
    const rendersBeforeStep = fake.renderCalls;
    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(rendersBeforeStep + 1);
    expect(scheduler.pendingCount()).toBe(1);
    expect(still).toHaveAttribute('hidden');
  });

  it('defers restoration while inactive and applies the latest focus and anchor when reactivated', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    const loader = vi.fn(async () => fake.three);
    const view = (active: boolean, focus: 'earth' | 'mars') => (
      <SolarStage active={active} focus={focus} reducedMotion={false} loadThree={loader} scheduler={scheduler} />
    );
    const { rerender } = render(view(true, 'earth'));
    await flushReady();
    const canvas = document.getElementById('solar-webgl-canvas')!;
    const stage = document.getElementById('solar-stage')!;
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;

    act(() => {
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    expect(scheduler.pendingCount()).toBe(0);

    rerender(view(false, 'mars'));
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await flushReady();
    expect(scheduler.pendingCount()).toBe(0);
    expect(still).not.toHaveAttribute('hidden');
    expect(still.getAttribute('src')).toBe('/assets/planets/fallback-mars.webp');

    window.__planetPendingAnchor = { lat: 12, lon: 34 };
    rerender(view(true, 'mars'));
    await flushReady();
    expect(scheduler.pendingCount()).toBe(1);
    const rendersBeforeStep = fake.renderCalls;
    act(() => {
      scheduler.step(16);
    });
    expect(fake.renderCalls).toBe(rendersBeforeStep + 1);
    expect(still).toHaveAttribute('hidden');
    expect(stage).toHaveAttribute('data-focus', 'mars');
    expect(window.__vetaSolar?.getState().focus).toBe('mars');
    expect(window.__vetaSolar?.getAnchor?.().anchor).toEqual({ lat: 12, lon: 34 });
  });

  it('never schedules animation frames for restoration under reduced motion', async () => {
    const scheduler = new FakeScheduler();
    const fake = createFakeThree();
    const view = (reducedMotion: boolean) => (
      <SolarStage active={true} focus="earth" reducedMotion={reducedMotion} loadThree={async () => fake.three} scheduler={scheduler} />
    );
    const { rerender } = render(view(false));
    await flushReady();
    expect(scheduler.pendingCount()).toBe(1);

    rerender(view(true));
    expect(scheduler.pendingCount()).toBe(0);

    const canvas = document.getElementById('solar-webgl-canvas')!;
    const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
    const rendersBeforeLoss = fake.renderCalls;
    act(() => {
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    expect(still).not.toHaveAttribute('hidden');

    act(() => {
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await flushReady();
    expect(scheduler.pendingCount()).toBe(0);
    expect(fake.renderCalls).toBe(rendersBeforeLoss + 1);
    expect(still).toHaveAttribute('hidden');
  });

  it('tears down listeners and pending frames on unmount without leaks', async () => {
    const fake = createFakeThree();
    let settleLoad: ((mod: ThreeModuleLike) => void) | null = null;
    const deferredScheduler = new FakeScheduler();
    const deferredLoader = vi.fn(
      () =>
        new Promise<ThreeModuleLike>((resolve) => {
          settleLoad = resolve;
        }),
    );
    const deferred = render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={deferredLoader} scheduler={deferredScheduler} />,
    );
    deferred.unmount();
    expect(() => {
      act(() => {
        settleLoad?.(fake.three);
      });
    }).not.toThrow();
    await flushReady();
    expect(deferredScheduler.pendingCount()).toBe(0);

    const stableScheduler = new FakeScheduler();
    const stable = render(
      <SolarStage active={true} focus="earth" reducedMotion={false} loadThree={async () => fake.three} scheduler={stableScheduler} />,
    );
    await flushReady();
    const canvas = document.getElementById('solar-webgl-canvas')!;
    expect(stableScheduler.pendingCount()).toBe(1);
    stable.unmount();
    expect(stableScheduler.pendingCount()).toBe(0);
    expect(() => {
      act(() => {
        canvas.dispatchEvent(new Event('webglcontextrestored'));
      });
    }).not.toThrow();
    expect(stableScheduler.pendingCount()).toBe(0);
  });

  it.each(['renderer-error', 'import-error', 'texture-error'] as const)(
    'does not revive a terminal %s fallback on webglcontextrestored',
    async (kind) => {
      const scheduler = new FakeScheduler();
      const fake = createFakeThree({ rendererThrows: kind === 'renderer-error' });
      const loader = vi.fn(async () => {
        if (kind === 'import-error') throw new Error('import failed');
        return fake.three;
      });
      render(<SolarStage active={true} focus="earth" reducedMotion={false} loadThree={loader} scheduler={scheduler} />);
      await flushReady();
      if (kind === 'texture-error') {
        act(() => {
          fake.triggerTextureError();
        });
      }
      const still = document.getElementById('solar-fallback-still') as HTMLImageElement;
      expect(still).not.toHaveAttribute('hidden');

      const canvas = document.getElementById('solar-webgl-canvas')!;
      const rendersBeforeRestore = fake.renderCalls;
      act(() => {
        canvas.dispatchEvent(new Event('webglcontextrestored'));
      });
      await flushReady();
      expect(still).not.toHaveAttribute('hidden');
      expect(scheduler.pendingCount()).toBe(0);
      expect(fake.renderCalls).toBe(rendersBeforeRestore);
    },
  );
});
