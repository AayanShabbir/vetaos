import type { SolarFocusTarget } from '../backdropArbiter';
import {
  earthCameraDistance,
  EARTH_REST_YAW,
  lifePlanetFrame,
  motionReduced,
  stepYaw,
  yawTarget,
  type LifeLatLon,
} from '../planetAnchor';
import {
  OVERVIEW_PLANET_OVERRIDES,
  OVERVIEW_PLANET_STYLES,
  OVERVIEW_SUN_RADIUS,
  overviewCameraDistance,
  overviewCameraOffset,
  overviewClearWidth,
  PLANET_SPECS,
  readSolarThemeColors,
  RING_RADIAL_SEGMENTS,
  RING_THETA_SEGMENTS,
  SKY_DOME_TEXTURE_URL,
  SKY_EXPOSURE,
  SOLAR_MSAA_MAX_BACKING_PIXELS,
  SOLAR_TEXTURE_ANISOTROPY_CAP,
  SPHERE_SEGMENTS,
  STAR_COUNT,
  SUN_GLOW,
  SUN_RADIUS,
  SUN_TEXTURE_URL,
  TONE_MAPPING_EXPOSURE,
  computeSolarPixelRatio,
  computeSunBloomScale,
  sunCameraGoal,
  type PlanetSpec,
} from './solarConfig';
import {
  createAtmosphereShellMaterial,
  createCloudShellMaterial,
  createHeroPlanetMaterial,
  createHeroSunMaterial,
  createOverviewOrbitMaterial,
  createSaturnRingMaterial,
  createSkyDomeMaterial,
  createStarfieldMaterial,
  createSunCoronaMaterial,
  createProminenceMaterial,
  type ShaderMaterialLike,
  type ShaderThreeLike,
} from './solarShaders';
import { createSunBloom } from './sunBloom';

export type SolarFallbackReason = 'renderer-error' | 'texture-error' | 'context-lost' | 'import-error';

export interface SolarScheduler {
  requestAnimationFrame: (cb: (time: number) => void) => number;
  cancelAnimationFrame: (id: number) => void;
  now: () => number;
}

export interface SolarSceneState {
  mode: 'webgl' | 'fallback' | 'paused';
  focus: SolarFocusTarget;
  settled: boolean;
  frameCount: number;
  texturedFrames: number;
  running: boolean;
}

export interface SolarAnchorState {
  yaw: number;
  targetYaw: number;
  yawVel: number;
  settled: boolean;
  bearing: number;
  restYaw: number;
  anchor: LifeLatLon | null;
}

export interface SolarFocusProjection {
  centreX: number;
  centreY: number;
  diameter: number;
}

export interface SolarController {
  start: () => void;
  stop: () => void;
  setFocus: (focus: SolarFocusTarget) => void;
  setAnchor: (anchor: LifeLatLon | null) => void;
  getAnchor: () => SolarAnchorState;
  projectFocused: () => SolarFocusProjection | null;
  /** Mars' on-screen position, only while the overview is focused and the body is inside the viewport and in front of the camera. */
  projectBody: (id: 'mars') => SolarFocusProjection | null;
  setReducedMotion: (reduced: boolean) => void;
  setOverviewOrbits?: (visible: boolean) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
  getState: () => SolarSceneState;
}

interface ThreeVector3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): this;
  copy(v: ThreeVector3): this;
  clone?(): ThreeVector3;
  add?(v: ThreeVector3): this;
  multiplyScalar?(s: number): this;
  project?(camera: ThreeCamera): this;
  applyQuaternion?(q: { x: number; y: number; z: number; w: number }): this;
}

interface ThreeObject3D {
  position: ThreeVector3;
  rotation: { x: number; y: number; z: number };
  scale?: { set(x: number, y: number, z: number): void };
  visible?: boolean;
  material?: unknown;
  add(child: ThreeObject3D): this;
}

interface ThreeCamera extends ThreeObject3D {
  aspect: number;
  fov?: number;
  matrixWorld?: { elements: number[] };
  quaternion?: { x: number; y: number; z: number; w: number };
  updateProjectionMatrix(): void;
  updateMatrixWorld?(force?: boolean): void;
  lookAt(x: number, y: number, z: number): void;
  setViewOffset?(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
  clearViewOffset?(): void;
}

interface ThreeMaterial {
  opacity?: number;
  roughness?: number;
  dispose(): void;
}

interface ThreeGeometry {
  rotateX?(angle: number): ThreeGeometry;
  setAttribute?(name: string, attr: unknown): void;
  setIndex?(attr: unknown): void;
  dispose(): void;
}

interface ThreeTexture {
  colorSpace?: unknown;
  anisotropy?: number;
  generateMipmaps?: boolean;
  minFilter?: unknown;
  wrapS?: unknown;
  wrapT?: unknown;
  flipY?: boolean;
  needsUpdate?: boolean;
  dispose(): void;
}

interface ThreeRenderer {
  domElement: HTMLCanvasElement;
  toneMapping?: unknown;
  toneMappingExposure?: number;
  outputColorSpace?: unknown;
  capabilities?: { getMaxAnisotropy?: () => number };
  setPixelRatio(ratio: number): void;
  setSize(w: number, h: number, updateStyle?: boolean): void;
  render(scene: ThreeObject3D, camera: ThreeCamera): void;
  initTexture?(tex: ThreeTexture): void;
  getContext?: () => WebGLRenderingContext | WebGL2RenderingContext;
  properties?: { get: (obj: unknown) => { __webglTexture?: WebGLTexture } };
  compile?(scene: ThreeObject3D, camera: ThreeCamera): void;
  compileAsync?(scene: ThreeObject3D, camera: ThreeCamera): Promise<unknown>;
  dispose(): void;
}

export interface ThreeModuleLike {
  Scene: new () => ThreeObject3D & { background: unknown };
  PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => ThreeCamera;
  WebGLRenderer: new (opts: Record<string, unknown>) => ThreeRenderer;
  SphereGeometry: new (r: number, wSeg: number, hSeg: number) => ThreeGeometry;
  TorusGeometry?: new (radius: number, tube: number, radialSegments: number, tubularSegments: number, arc?: number) => ThreeGeometry;
  RingGeometry: new (inner: number, outer: number, thetaSeg: number, phiSeg?: number) => ThreeGeometry;
  PlaneGeometry?: new (w: number, h: number) => ThreeGeometry;
  BufferGeometry: new () => ThreeGeometry & { setFromPoints(pts: ThreeVector3[]): ThreeGeometry };
  BufferAttribute: new (array: Float32Array, itemSize: number) => unknown;
  PointsMaterial: new (opts: Record<string, unknown>) => ThreeMaterial;
  Points: new (geo: ThreeGeometry, mat: ThreeMaterial) => ThreeObject3D;
  MeshBasicMaterial: new (opts: Record<string, unknown>) => ThreeMaterial;
  MeshStandardMaterial: new (opts: Record<string, unknown>) => ThreeMaterial;
  ShaderMaterial?: ShaderThreeLike['ShaderMaterial'];
  LineBasicMaterial: new (opts: Record<string, unknown>) => ThreeMaterial;
  Mesh: new (geo: ThreeGeometry, mat: ThreeMaterial) => ThreeObject3D;
  LineLoop: new (geo: ThreeGeometry, mat: ThreeMaterial) => ThreeObject3D;
  Group: new () => ThreeObject3D;
  AmbientLight: new (color: string | number, intensity: number) => ThreeObject3D & { intensity?: number };
  PointLight: new (color: string | number, intensity: number, distance?: number, decay?: number) => ThreeObject3D;
  TextureLoader: new () => {
    load(
      url: string,
      onLoad?: (tex: ThreeTexture) => void,
      onProgress?: undefined,
      onError?: (err: unknown) => void,
    ): ThreeTexture;
  };
  Texture?: new (image?: unknown) => ThreeTexture;
  Color: new (color?: string | number) => unknown;
  Vector3: new (x?: number, y?: number, z?: number) => ThreeVector3;
  DoubleSide: unknown;
  BackSide?: unknown;
  AdditiveBlending: unknown;
  NormalBlending?: unknown;
  SRGBColorSpace?: unknown;
  NoColorSpace?: unknown;
  ACESFilmicToneMapping?: unknown;
  LinearMipmapLinearFilter?: unknown;
  LinearFilter?: unknown;
  RepeatWrapping?: unknown;
  RGBAFormat?: unknown;
  DataTexture?: new (
    data: Uint8Array,
    width: number,
    height: number,
    format?: unknown,
  ) => ThreeTexture & { needsUpdate?: boolean; magFilter?: unknown };
}

const DEFAULT_SCHEDULER: SolarScheduler = {
  requestAnimationFrame: (cb) => window.requestAnimationFrame(cb),
  cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
  now: () => performance.now(),
};

const SPRING_STIFFNESS = 1444;
// One decode policy for full and strip bitmaps: matches the image-element reference bit-for-bit (ring alpha needs it).
const DECODE_OPTS = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;
const SPRING_DAMPING = 76;
const SETTLE_POS_EPS = 0.08;
const SETTLE_VEL_EPS = 0.4;

export interface CreateSolarControllerOptions {
  three: ThreeModuleLike;
  canvas: HTMLCanvasElement;
  initialFocus: SolarFocusTarget;
  reducedMotion: boolean;
  scheduler?: SolarScheduler;
  onFallback: (reason: SolarFallbackReason) => void;
  onFirstTexturedFrame?: () => void;
  onFirstFrame?: () => void;
  afterFirstPaint?: Promise<void>;
}

function blackbodyColor(t: number): [number, number, number] {
  if (t < 0.16) return [0.68, 0.80, 1.0]; // O/B blue-white
  if (t < 0.42) return [0.92, 0.95, 1.0]; // A/F white
  if (t < 0.72) return [1.0, 0.96, 0.84]; // G warm yellow
  return [1.0, 0.82, 0.64]; // K/M pale orange
}

// Textures that make the current view truthful: the Sun always, the sky behind anything but the
// Sun close-up (which draws on the plain window ground), the focused body's maps,
// and every visible body's maps in the overview. Deferred off-screen maps do not gate readiness.
function focusTextureUrls(focus: SolarFocusTarget): string[] {
  const urls = [SUN_TEXTURE_URL];
  if (focus === 'sun') return urls;
  urls.push(SKY_DOME_TEXTURE_URL);
  const specs = focus === 'overview' ? PLANET_SPECS : PLANET_SPECS.filter((spec) => spec.id === focus);
  for (const spec of specs) {
    for (const url of [
      spec.textureUrl,
      spec.normalTextureUrl,
      spec.nightTextureUrl,
      spec.specularTextureUrl,
      spec.cloudsTextureUrl,
      spec.ringTextureUrl,
    ]) {
      if (url) urls.push(url);
    }
  }
  return urls;
}

export function createSolarController(opts: CreateSolarControllerOptions): SolarController {
  const { three: THREE, canvas, onFallback, onFirstTexturedFrame, onFirstFrame } = opts;
  const scheduler = opts.scheduler ?? DEFAULT_SCHEDULER;
  const colors = readSolarThemeColors();

  let currentFocus: SolarFocusTarget = opts.initialFocus;
  let reducedMotion = opts.reducedMotion;
  let running = false;
  let disposed = false;
  let failed = false;
  let rafId: number | null = null;
  let rafGeneration = 0;
  let lastTimeMs = 0;
  let simTimeSec = 0;
  let visualTimeSec = 0;
  let frameCount = 0;
  let texturedFrames = 0;
  let firstFrameRendered = false;
  let settled = true;
  const loadedTextureUrls = new Set<string>();
  let requiredTextureUrls = new Set<string>(focusTextureUrls(currentFocus));
  let deferredReady = !opts.afterFirstPaint;
  if (opts.afterFirstPaint) {
    void opts.afterFirstPaint.then(() => {
      deferredReady = true;
      if (disposed || failed || !running || !reducedMotion) return;
      drainDeferredForReducedMotion();
      renderCurrentFrame();
    });
  }

  const geometries: ThreeGeometry[] = [];
  const materials: ThreeMaterial[] = [];
  const textures: ThreeTexture[] = [];

  const trackGeo = <T extends ThreeGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends ThreeMaterial>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends ThreeTexture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const width = canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1440) || 1440;
  const height = canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 900) || 900;
  let viewWidth = width;
  let viewHeight = height;
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  let dpr = computeSolarPixelRatio(width, height, rawDpr);
  const initialBackingPixels = width * height * dpr * dpr;

  let renderer: ThreeRenderer;
  try {
    const canProbeWebgl = typeof window !== 'undefined' && typeof window.WebGLRenderingContext === 'function';
    if (canProbeWebgl && !canvas.getContext('webgl2') && !canvas.getContext('webgl')) {
      throw new Error('WebGL unavailable');
    }
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: initialBackingPixels <= SOLAR_MSAA_MAX_BACKING_PIXELS,
      // The Sun close-up has no backdrop of its own: the window ground shows through.
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    failed = true;
    onFallback('renderer-error');
    return {
      start: () => undefined,
      stop: () => undefined,
      setFocus: (nextFocus) => {
        currentFocus = nextFocus;
      },
      setAnchor: () => undefined,
      getAnchor: () => ({
        yaw: EARTH_REST_YAW,
        targetYaw: EARTH_REST_YAW,
        yawVel: 0,
        settled: true,
        bearing: 0,
        restYaw: EARTH_REST_YAW,
        anchor: null,
      }),
      projectFocused: () => null,
      projectBody: () => null,
      setReducedMotion: (next) => {
        reducedMotion = next;
      },
      resize: () => undefined,
      dispose: () => {
        disposed = true;
      },
      getState: () => ({
        mode: 'fallback',
        focus: currentFocus,
        settled: true,
        frameCount,
        texturedFrames,
        running: false,
      }),
    };
  }

  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  if (THREE.ACESFilmicToneMapping !== undefined) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
  if (THREE.SRGBColorSpace !== undefined) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  // HDR bloom for the Sun close-up. Off: the flat skin has no glow, so every focus renders directly.
  const sunBloom = SUN_GLOW
    ? createSunBloom(
        THREE,
        renderer,
        Math.max(1, Math.round(width * dpr)),
        Math.max(1, Math.round(height * dpr)),
        computeSunBloomScale(width, height, dpr),
      )
    : null;

  const maxAniso = renderer.capabilities?.getMaxAnisotropy?.() ?? SOLAR_TEXTURE_ANISOTROPY_CAP;
  const targetAniso = Math.min(SOLAR_TEXTURE_ANISOTROPY_CAP, maxAniso);

  const scene = new THREE.Scene();
  const spaceGround = colors.bg ? new THREE.Color(colors.bg) : null;
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 450);

  const ambient = new THREE.AmbientLight(colors.ambientLight || 0x304060, 0.95);
  scene.add(ambient);
  const overviewFill = new THREE.AmbientLight(0xd8e0ea, currentFocus === 'overview' ? 0.3 : 0);
  scene.add(overviewFill);
  const sunLight = new THREE.PointLight(colors.sunLight || 0xfff3dc, 12, 260, 0.2);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);

  const loader = new THREE.TextureLoader();
  const configureTexture = (tex: ThreeTexture, isColor: boolean) => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : (THREE.NoColorSpace ?? THREE.SRGBColorSpace);
    tex.anisotropy = targetAniso;
    tex.generateMipmaps = true;
    if (THREE.LinearMipmapLinearFilter !== undefined) {
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    }
    if (THREE.RepeatWrapping !== undefined) {
      tex.wrapS = THREE.RepeatWrapping;
    }
  };

  const pendingInitTextures: ThreeTexture[] = [];
  const readyBitmaps: Array<{
    bodyId: string;
    weight: number;
    apply: () => void;
    cleanup: () => void;
  }> = [];
  const fetchQueue: Array<{ bodyId: string; start: () => void }> = [];
  const decodeQueue: Array<{ bodyId: string; start: () => void }> = [];
  let activeFetches = 0;
  let activeDecodes = 0;
  const pendingCropWaiters: Array<() => void> = [];
  const flushCropWaiters = () => {
    while (pendingCropWaiters.length > 0) pendingCropWaiters.shift()!();
  };
  let lastDecodeActivityMs = 0;
  const abortController = typeof AbortController === 'function' ? new AbortController() : null;

  const pumpFetchQueue = () => {
    const maxConcurrent = reducedMotion ? 8 : 2;
    while (activeFetches < maxConcurrent && fetchQueue.length > 0 && !disposed && !failed) {
      const idx = fetchQueue.findIndex((f) => f.bodyId === currentFocus);
      const item = idx >= 0 ? fetchQueue.splice(idx, 1)[0]! : fetchQueue.shift()!;
      activeFetches += 1;
      item.start();
    }
  };

  const pumpDecodeQueue = () => {
    const maxDecode = reducedMotion ? 8 : 2;
    while (activeDecodes < maxDecode && decodeQueue.length > 0 && !disposed && !failed) {
      const idx = decodeQueue.findIndex((d) => d.bodyId === currentFocus);
      const item = idx >= 0 ? decodeQueue.splice(idx, 1)[0]! : decodeQueue.shift()!;
      activeDecodes += 1;
      item.start();
    }
  };

  const handleTextureLoad = (tex: ThreeTexture, isColor: boolean, isPriority = true, skipInitQueue = false) => {
    configureTexture(tex, isColor);
    if (!skipInitQueue) {
      pendingInitTextures.push(tex);
    }
    if (
      !disposed &&
      !failed &&
      running &&
      reducedMotion &&
      frameCount > 0 &&
      (isPriority || currentFocus === 'overview')
    ) {
      renderCurrentFrame();
    }
  };
  const handleTextureError = () => {
    if (disposed || failed) return;
    failed = true;
    stopLoop();
    onFallback('texture-error');
  };

  const canUseImageBitmap =
    typeof fetch === 'function' &&
    typeof createImageBitmap === 'function' &&
    typeof THREE.Texture === 'function';

  const loadTexAsync = (
    url: string,
    isColor: boolean,
    onReady?: (tex: ThreeTexture) => void,
    bodyId = 'global',
  ): ThreeTexture => {
    const markTextureReady = () => {
      loadedTextureUrls.add(url);
    };
    if (canUseImageBitmap && THREE.Texture) {
      const tex = trackTex(new THREE.Texture());
      configureTexture(tex, isColor);
      tex.flipY = false;
      const startFetch = () => {
        if (disposed || failed) {
          activeFetches = Math.max(0, activeFetches - 1);
          return;
        }
        fetch(url, abortController ? { signal: abortController.signal } : undefined)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
          })
          .then((blob) => {
            activeFetches = Math.max(0, activeFetches - 1);
            pumpFetchQueue();
            if (disposed || failed) return;
            const runDecode = () => {
              if (disposed || failed) {
                activeDecodes = Math.max(0, activeDecodes - 1);
                return;
              }
              createImageBitmap(blob, { imageOrientation: 'flipY', ...DECODE_OPTS })
                .then(async (bitmap) => {
                  lastDecodeActivityMs = scheduler.now();
                  if (disposed || failed) {
                    bitmap.close?.();
                    activeDecodes = Math.max(0, activeDecodes - 1);
                    pumpDecodeQueue();
                    return;
                  }
                  let bitmapClosed = false;
                  const closeMainBitmap = () => {
                    if (!bitmapClosed) {
                      bitmapClosed = true;
                      bitmap.close?.();
                    }
                  };
                  const applyBitmap = () => {
                    if (disposed || failed) {
                      closeMainBitmap();
                      return;
                    }
                    (tex as ThreeTexture & { isDataTexture?: boolean }).isDataTexture = false;
                    tex.flipY = false;
                    tex.generateMipmaps = true;
                    if (THREE.LinearMipmapLinearFilter !== undefined) {
                      tex.minFilter = THREE.LinearMipmapLinearFilter;
                    }
                    (tex as ThreeTexture & { image?: unknown }).image = bitmap;
                    tex.needsUpdate = true;
                    onReady?.(tex);
                    markTextureReady();
                    handleTextureLoad(tex, isColor, true, true);
                    renderer.initTexture?.(tex);
                  };
                  const canStripUpload =
                    !reducedMotion &&
                    running &&
                    typeof renderer.getContext === 'function' &&
                    typeof renderer.properties?.get === 'function' &&
                    typeof bitmap.width === 'number' &&
                    typeof bitmap.height === 'number' &&
                    bitmap.width >= 1024 &&
                    bitmap.height >= 512 &&
                    typeof createImageBitmap === 'function';
                  if (reducedMotion || !running) {
                    activeDecodes = Math.max(0, activeDecodes - 1);
                    pumpDecodeQueue();
                    applyBitmap();
                  } else if (canStripUpload) {
                    const w = bitmap.width;
                    const h = bitmap.height;
                    const stripsCount = h >= 2048 ? 9 : 6;
                    const stripH = Math.ceil(h / stripsCount);
                    const strips: Array<{ y: number; sh: number; sb: ImageBitmap }> = [];
                    try {
                      for (let s = 0; s < stripsCount; s += 1) {
                        if (disposed || failed || reducedMotion || !running) break;
                        const sy = s * stripH;
                        const sh = Math.min(stripH, h - sy);
                        if (sh > 0) {
                          const sb = await createImageBitmap(bitmap, 0, sy, w, sh, { imageOrientation: 'from-image', ...DECODE_OPTS });
                          strips.push({ y: sy, sh, sb });
                          if (s + 1 < stripsCount && !disposed && !failed && !reducedMotion && running) {
                            await new Promise<void>((r) => pendingCropWaiters.push(r));
                          }
                        }
                      }
                      activeDecodes = Math.max(0, activeDecodes - 1);
                      pumpDecodeQueue();
                      if (disposed || failed) {
                        closeMainBitmap();
                        for (const st of strips) st.sb.close?.();
                        return;
                      }
                      if (reducedMotion || !running) {
                        for (const st of strips) st.sb.close?.();
                        applyBitmap();
                        return;
                      }
                      let stripAborted = false;
                      const closeAllStrips = () => {
                        for (const st of strips) st.sb.close?.();
                      };
                      readyBitmaps.push({
                        bodyId,
                        weight: 2,
                        cleanup: () => {
                          stripAborted = true;
                          closeMainBitmap();
                          closeAllStrips();
                        },
                        apply: () => {
                          if (disposed || failed || stripAborted) {
                            closeMainBitmap();
                            closeAllStrips();
                            return;
                          }
                          if (reducedMotion || !running) {
                            stripAborted = true;
                            closeAllStrips();
                            applyBitmap();
                            return;
                          }
                          (tex as ThreeTexture & { image?: unknown; isDataTexture?: boolean }).image = {
                            data: null,
                            width: w,
                            height: h,
                          };
                          (tex as ThreeTexture & { isDataTexture?: boolean }).isDataTexture = true;
                          tex.flipY = false;
                          tex.generateMipmaps = true;
                          if (THREE.LinearMipmapLinearFilter !== undefined) {
                            tex.minFilter = THREE.LinearMipmapLinearFilter;
                          }
                          tex.needsUpdate = true;
                          renderer.initTexture?.(tex);
                          const gl = renderer.getContext?.();
                          const glTex = renderer.properties?.get(tex)?.__webglTexture;
                          if (!gl || !glTex) {
                            stripAborted = true;
                            closeAllStrips();
                            applyBitmap();
                            return;
                          }
                          closeMainBitmap();
                        },
                      });
                      strips.forEach((st) => {
                        readyBitmaps.push({
                          bodyId,
                          weight: 1,
                          cleanup: () => {
                            st.sb.close?.();
                          },
                          apply: () => {
                            if (disposed || failed || stripAborted) {
                              st.sb.close?.();
                              return;
                            }
                            const gl = renderer.getContext?.();
                            const glTex = renderer.properties?.get(tex)?.__webglTexture;
                            if (gl && glTex) {
                              gl.bindTexture(gl.TEXTURE_2D, glTex);
                              gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, st.y, gl.RGBA, gl.UNSIGNED_BYTE, st.sb);
                            } else {
                              stripAborted = true;
                            }
                            st.sb.close?.();
                          },
                        });
                      });
                      readyBitmaps.push({
                        bodyId,
                        weight: 3,
                        cleanup: () => {},
                        apply: () => {
                          if (disposed || failed || stripAborted) return;
                          const gl = renderer.getContext?.();
                          const glTex = renderer.properties?.get(tex)?.__webglTexture;
                          if (!gl || !glTex) return;
                          gl.bindTexture(gl.TEXTURE_2D, glTex);
                          gl.generateMipmap(gl.TEXTURE_2D);
                          (tex as ThreeTexture & { isDataTexture?: boolean }).isDataTexture = false;
                          tex.generateMipmaps = true;
                          if (THREE.LinearMipmapLinearFilter !== undefined) {
                            tex.minFilter = THREE.LinearMipmapLinearFilter;
                          }
                          onReady?.(tex);
                          markTextureReady();
                          handleTextureLoad(tex, isColor, true, true);
                        },
                      });
                    } catch {
                      activeDecodes = Math.max(0, activeDecodes - 1);
                      pumpDecodeQueue();
                      closeMainBitmap();
                      for (const st of strips) st.sb.close?.();
                      if (!disposed && !failed) handleTextureError();
                    }
                  } else {
                    activeDecodes = Math.max(0, activeDecodes - 1);
                    pumpDecodeQueue();
                    readyBitmaps.push({
                      bodyId,
                      weight: 8,
                      cleanup: closeMainBitmap,
                      apply: applyBitmap,
                    });
                  }
                })
                .catch(() => {
                  activeDecodes = Math.max(0, activeDecodes - 1);
                  if (disposed || failed) return;
                  pumpDecodeQueue();
                  handleTextureError();
                });
            };
            decodeQueue.push({ bodyId, start: runDecode });
            pumpDecodeQueue();
          })
          .catch(() => {
            activeFetches = Math.max(0, activeFetches - 1);
            if (disposed || failed) return;
            pumpFetchQueue();
            handleTextureError();
          });
      };
      fetchQueue.push({ bodyId, start: startFetch });
      pumpFetchQueue();
      return tex;
    }
    const tex = trackTex(
      loader.load(
        url,
        (loaded) => {
          onReady?.(loaded);
          markTextureReady();
          handleTextureLoad(loaded, isColor);
        },
        undefined,
        handleTextureError,
      ),
    );
    configureTexture(tex, isColor);
    return tex;
  };

  const loadTex = (url: string, isColor = true, bodyId = 'global'): ThreeTexture =>
    loadTexAsync(url, isColor, undefined, bodyId);

  const shaderThree = THREE.ShaderMaterial ? (THREE as unknown as ShaderThreeLike) : null;
  const sharedSunDir = new THREE.Vector3(1, 0, 0);
  let overviewOrbitsVisible = true;

  function computeClearNdcHalfWidth(w: number): number {
    return Math.min(0.94, Math.max(0.24, (overviewClearWidth(w) / Math.max(w, 1)) * 0.96));
  }

  // Sun (first mesh created so fake.meshes[0] remains sunMesh)
  const sunTex = loadTex(SUN_TEXTURE_URL, true, 'sun');
  const sunGeo = trackGeo(
    new THREE.SphereGeometry(SUN_RADIUS, SPHERE_SEGMENTS.sun[0], SPHERE_SEGMENTS.sun[1]),
  );
  const heroSunMat = shaderThree
    ? trackMat(createHeroSunMaterial(shaderThree, sunTex))
    : trackMat(
        new THREE.MeshBasicMaterial({
          map: sunTex,
          color: colors.sunColor ? new THREE.Color(colors.sunColor) : undefined,
        }),
      );
  const sunMesh = new THREE.Mesh(sunGeo, heroSunMat);
  scene.add(sunMesh);

  // Volumetric inner chromosphere & coronal streamer shell (2D baked noise texture, zero 3D snoise ALU)
  let coronaNoiseTex: ThreeTexture | null = null;
  if (THREE.DataTexture) {
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    let nSeed = 424242;
    const nRand = () => {
      nSeed = (nSeed * 1664525 + 1013904223) % 4294967296;
      return nSeed / 4294967296;
    };
    const grid = new Float32Array(size * size);
    for (let i = 0; i < grid.length; i += 1) grid[i] = nRand();
    // Smooth 2x2 wrap filter for organic streamers
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const ym = (y - 1 + size) % size;
        const yp = (y + 1) % size;
        const v =
          grid[y * size + x]! * 0.4 +
          (grid[y * size + xm]! + grid[y * size + xp]! + grid[ym * size + x]! + grid[yp * size + x]!) * 0.15;
        const byte = Math.max(0, Math.min(255, Math.round(v * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    const dt = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    if (THREE.RepeatWrapping !== undefined) {
      dt.wrapS = THREE.RepeatWrapping;
      dt.wrapT = THREE.RepeatWrapping;
    }
    if (THREE.LinearFilter !== undefined) {
      dt.minFilter = THREE.LinearFilter;
      dt.magFilter = THREE.LinearFilter;
    }
    dt.needsUpdate = true;
    coronaNoiseTex = trackTex(dt);
  }
  const coronaGeo = trackGeo(new THREE.SphereGeometry(SUN_RADIUS * 1.68, 64, 32));
  const coronaMat = shaderThree
    ? trackMat(createSunCoronaMaterial(shaderThree, coronaNoiseTex))
    : trackMat(
        new THREE.MeshBasicMaterial({
          color: colors.sunGlow ? new THREE.Color(colors.sunGlow) : undefined,
          transparent: true,
          opacity: 0.16,
          blending: THREE.AdditiveBlending,
        }),
      );
  const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
  scene.add(coronaMesh);

  // Limb prominences: soft additive plasma ribbons sitting on the visible upper-left limb.
  // Built as tapered strips (not torus tubes) so the width can fade to nothing at both feet.
  const prominenceGroup = new THREE.Group();
  scene.add(prominenceGroup);
  const prominences: Array<{ mesh: ThreeObject3D; mat: ShaderMaterialLike; base: number; phase: number; speed: number }> = [];
  if (shaderThree && THREE.BufferGeometry && THREE.BufferAttribute) {
    const loops = [
      { a0: 1.72, a1: 2.02, height: 0.58, width: 0.082 },
      { a0: 2.20, a1: 2.55, height: 0.44, width: 0.070 },
      { a0: 2.75, a1: 2.95, height: 0.34, width: 0.055 },
    ];
    const SEG = 28;
    for (let i = 0; i < loops.length; i += 1) {
      const loop = loops[i]!;
      const pts: Array<[number, number]> = [];
      for (let s = 0; s <= SEG; s += 1) {
        const u = s / SEG;
        const ang = loop.a0 + (loop.a1 - loop.a0) * u;
        const r = SUN_RADIUS + loop.height * Math.sin(Math.PI * u) ** 0.8;
        pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
      }
      const position = new Float32Array((SEG + 1) * 2 * 3);
      const uv = new Float32Array((SEG + 1) * 2 * 2);
      for (let s = 0; s <= SEG; s += 1) {
        const u = s / SEG;
        const p = pts[s]!;
        const prev = pts[Math.max(0, s - 1)]!;
        const next = pts[Math.min(SEG, s + 1)]!;
        const tx = next[0] - prev[0];
        const ty = next[1] - prev[1];
        const len = Math.hypot(tx, ty) || 1;
        const nx = -ty / len;
        const ny = tx / len;
        const w = loop.width * Math.sin(Math.PI * u) ** 0.6;
        const base = s * 6;
        position[base] = p[0] + nx * w;
        position[base + 1] = p[1] + ny * w;
        position[base + 2] = 0.18;
        position[base + 3] = p[0] - nx * w;
        position[base + 4] = p[1] - ny * w;
        position[base + 5] = 0.18;
        const uvBase = s * 4;
        uv[uvBase] = u;
        uv[uvBase + 1] = 0;
        uv[uvBase + 2] = u;
        uv[uvBase + 3] = 1;
      }
      const geo = trackGeo(new THREE.BufferGeometry());
      geo.setAttribute?.('position', new THREE.BufferAttribute(position, 3));
      geo.setAttribute?.('uv', new THREE.BufferAttribute(uv, 2));
      // Two vertices per sample: index the strip explicitly, otherwise the vertex list is read
      // as loose triangles and the ribbon turns into sawtooth spikes.
      const index = new Uint16Array(SEG * 6);
      for (let s = 0; s < SEG; s += 1) {
        const v = s * 2;
        index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], s * 6);
      }
      geo.setIndex?.(new (THREE.BufferAttribute as unknown as new (a: Uint16Array, n: number) => unknown)(index, 1));
      const mat = trackMat(createProminenceMaterial(shaderThree));
      mat.uniforms.uOpacity!.value = 0.7;
      const mesh = new THREE.Mesh(geo, mat);
      prominenceGroup.add(mesh);
      prominences.push({ mesh, mat, base: 0.7, phase: i * 2.1, speed: 0.13 + i * 0.02 });
    }
  }
  prominenceGroup.visible = false;

  // Deep-space Milky Way sky dome (low-exposure BackSide)
  const skyTex = currentFocus === 'sun' ? null : loadTex(SKY_DOME_TEXTURE_URL, true, 'sky');
  const skyGeo = trackGeo(new THREE.SphereGeometry(320, 48, 32));
  const skyMat = shaderThree
    ? trackMat(createSkyDomeMaterial(shaderThree, skyTex, SKY_EXPOSURE))
    : trackMat(
        new THREE.MeshBasicMaterial({
          map: skyTex,
          side: THREE.BackSide ?? THREE.DoubleSide,
          depthWrite: false,
        }),
      );
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  // 2,400 multi-magnitude blackbody-colored stars with circular ShaderMaterial
  const starPositions = new Float32Array(STAR_COUNT * 3);
  const starColors = new Float32Array(STAR_COUNT * 3);
  const starSizes = new Float32Array(STAR_COUNT);
  const starPhases = new Float32Array(STAR_COUNT);
  let seed = 133791;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const theta = 2 * Math.PI * nextRand();
    const phi = Math.acos(2 * nextRand() - 1);
    const dist = 160 + nextRand() * 110;
    starPositions[i * 3] = dist * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = dist * Math.cos(phi);
    starPositions[i * 3 + 2] = dist * Math.sin(phi) * Math.sin(theta);

    const [cr, cg, cb] = blackbodyColor(nextRand());
    const mag = 0.55 + Math.pow(nextRand(), 2.2) * 1.65;
    starColors[i * 3] = cr * mag;
    starColors[i * 3 + 1] = cg * mag;
    starColors[i * 3 + 2] = cb * mag;
    starSizes[i] = 0.8 + Math.pow(nextRand(), 3.2) * 2.8;
    starPhases[i] = nextRand() * Math.PI * 2;
  }
  const starGeo = trackGeo(new THREE.BufferGeometry());
  starGeo.setAttribute?.('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute?.('aColor', new THREE.BufferAttribute(starColors, 3));
  starGeo.setAttribute?.('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute?.('aPhase', new THREE.BufferAttribute(starPhases, 1));
  const starShaderMat = shaderThree ? trackMat(createStarfieldMaterial(shaderThree)) : null;
  if (starShaderMat) {
    starShaderMat.uniforms.uPixelRatio!.value = dpr;
    starShaderMat.uniforms.uReducedMotion!.value = reducedMotion ? 1 : 0;
  }
  const starMat =
    starShaderMat ??
    trackMat(
      new THREE.PointsMaterial({
        color: colors.starfield ? new THREE.Color(colors.starfield) : undefined,
        size: 0.45,
        transparent: true,
        opacity: 0.62,
      }),
    );
  const starPoints = new THREE.Points(starGeo, starMat);
  scene.add(starPoints);

  function orbitOpacity(): number {
    return 0;
  }

  interface PlanetRuntime {
    spec: PlanetSpec;
    group: ThreeObject3D;
    mesh: ThreeObject3D;
    heroMat: ShaderMaterialLike | ThreeMaterial;
    cloudMesh?: ThreeObject3D;
    cloudMat?: ShaderMaterialLike;
    ringMesh?: ThreeObject3D;
    ringMat?: ShaderMaterialLike | ThreeMaterial;
    orbitLine: ThreeObject3D;
    orbitMat: ThreeMaterial;
    overviewOrbitMat?: ShaderMaterialLike;
    overviewOrbitLine?: ThreeObject3D;
    angle: number;
  }

  const planets: PlanetRuntime[] = [];
  const planetById = new Map<string, PlanetRuntime>();
  const deferredLoads: Array<{ bodyId: string; run: () => void }> = [];
  if (!skyTex) {
    deferredLoads.push({
      bodyId: 'sky',
      run: () => {
        if (disposed || failed) return;
        const assign = (tex: ThreeTexture) => {
          if ('uniforms' in skyMat) skyMat.uniforms.uSkyMap!.value = tex;
          else (skyMat as unknown as { map?: ThreeTexture }).map = tex;
        };
        assign(loadTexAsync(SKY_DOME_TEXTURE_URL, true, assign, 'sky'));
      },
    });
  }

  const isPriorityDiffuse = (id: PlanetSpec['id']) => currentFocus === 'overview' || id === currentFocus;
  const isPriorityAux = (id: PlanetSpec['id']) =>
    id === currentFocus || (currentFocus === 'overview' && (id === 'earth' || id === 'saturn'));

  const loadPlanetAsset = (
    spec: PlanetSpec,
    url: string,
    isColor: boolean,
    assign: (tex: ThreeTexture) => void,
    isDiffuse = false,
  ) => {
    const priority = isDiffuse ? isPriorityDiffuse(spec.id) : isPriorityAux(spec.id);
    if (priority) {
      assign(loadTex(url, isColor, spec.id));
    } else {
      deferredLoads.push({
        bodyId: spec.id,
        run: () => {
          if (disposed || failed) return;
          const tex = loadTexAsync(url, isColor, assign, spec.id);
          assign(tex);
        },
      });
    }
  };

  for (const spec of PLANET_SPECS) {
    const ov = OVERVIEW_PLANET_OVERRIDES[spec.id];
    const segments = 128;
    const ringPoints: ThreeVector3[] = [];
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      ringPoints.push(new THREE.Vector3(Math.cos(a) * spec.orbitRadius, 0, Math.sin(a) * spec.orbitRadius));
    }
    const orbitGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(ringPoints));
    const orbitMat = trackMat(
      new THREE.LineBasicMaterial({
        color: colors.orbitRing ? new THREE.Color(colors.orbitRing) : undefined,
        transparent: true,
        opacity: orbitOpacity(),
      }),
    );
    const orbitLine = new THREE.LineLoop(orbitGeo, orbitMat);
    scene.add(orbitLine);

    let overviewOrbitMat: ShaderMaterialLike | undefined;
    let overviewOrbitLine: ThreeObject3D | undefined;
    if (shaderThree) {
      const ovRingPoints: ThreeVector3[] = [];
      for (let i = 0; i < segments; i += 1) {
        const a = (i / segments) * Math.PI * 2;
        ovRingPoints.push(new THREE.Vector3(Math.cos(a) * ov.orbitRadius, 0, Math.sin(a) * ov.orbitRadius));
      }
      const ovOrbitGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(ovRingPoints));
      overviewOrbitMat = trackMat(createOverviewOrbitMaterial(shaderThree, 0xd6dfec));
      overviewOrbitMat.uniforms.uClearNdcHalfWidth!.value = computeClearNdcHalfWidth(viewWidth);
      if (overviewOrbitMat.uniforms.uPlanetAngle) {
        overviewOrbitMat.uniforms.uPlanetAngle.value = ov.initialAngle;
      }
      overviewOrbitLine = new THREE.LineLoop(ovOrbitGeo, overviewOrbitMat);
      scene.add(overviewOrbitLine);
    }

    const group = new THREE.Group();
    const geo = trackGeo(
      new THREE.SphereGeometry(spec.radius, SPHERE_SEGMENTS.planet[0], SPHERE_SEGMENTS.planet[1]),
    );

    const heroMat = shaderThree
      ? trackMat(
          createHeroPlanetMaterial(shaderThree, {
            spec,
            overviewStyle: OVERVIEW_PLANET_STYLES[spec.id],
            map: null,
            normalMap: null,
            nightMap: null,
            specularMap: null,
            cloudsMap: null,
            ringMap: null,
            sunDir: sharedSunDir,
          }),
        )
      : trackMat(new THREE.MeshBasicMaterial({ map: null }));

    loadPlanetAsset(
      spec,
      spec.textureUrl,
      true,
      (t) => {
        if ('uniforms' in heroMat) {
          heroMat.uniforms.uMap!.value = t;
        } else {
          (heroMat as unknown as { map?: ThreeTexture }).map = t;
        }
      },
      true,
    );

    if (shaderThree && 'uniforms' in heroMat) {
      if (spec.normalTextureUrl) {
        loadPlanetAsset(spec, spec.normalTextureUrl, false, (t) => {
          heroMat.uniforms.uNormalMap!.value = t;
          heroMat.uniforms.uHasNormal!.value = 1.0;
        });
      }
      if (spec.nightTextureUrl) {
        loadPlanetAsset(spec, spec.nightTextureUrl, true, (t) => {
          heroMat.uniforms.uNightMap!.value = t;
          heroMat.uniforms.uHasNight!.value = 1.0;
        });
      }
      if (spec.specularTextureUrl) {
        loadPlanetAsset(spec, spec.specularTextureUrl, false, (t) => {
          heroMat.uniforms.uSpecularMap!.value = t;
          heroMat.uniforms.uHasSpecular!.value = 1.0;
        });
      }
    }

    const mesh = new THREE.Mesh(geo, heroMat);
    mesh.rotation.z = spec.tilt;
    if (spec.id === 'earth') {
      mesh.rotation.y = 2.1;
      if ('uniforms' in heroMat && heroMat.uniforms.uCloudUvOffset) {
        heroMat.uniforms.uCloudUvOffset.value = 2.1 / (Math.PI * 2);
      }
    } else if (spec.id === 'jupiter') {
      mesh.rotation.y = 5.05;
    }
    group.add(mesh);

    let cloudMesh: ThreeObject3D | undefined;
    let cloudMat: ShaderMaterialLike | undefined;
    if (spec.cloudsTextureUrl && shaderThree) {
      const cGeo = trackGeo(
        new THREE.SphereGeometry(
          spec.radius * (spec.cloudScale ?? 1.014),
          SPHERE_SEGMENTS.planet[0],
          SPHERE_SEGMENTS.planet[1],
        ),
      );
      cloudMat = trackMat(
        createCloudShellMaterial(shaderThree, null, {
          isVenus: spec.id === 'venus',
          opacity: spec.id === 'venus' ? 0.96 : 0.72,
        }),
      );
      loadPlanetAsset(spec, spec.cloudsTextureUrl, true, (t) => {
        cloudMat!.uniforms.uCloudsMap!.value = t;
        if ('uniforms' in heroMat && spec.id === 'earth') {
          heroMat.uniforms.uCloudsMap!.value = t;
          heroMat.uniforms.uHasCloudShadow!.value = 1.0;
        }
      });
      cloudMesh = new THREE.Mesh(cGeo, cloudMat);
      cloudMesh.rotation.z = spec.tilt;
      group.add(cloudMesh);
    }

    if (spec.atmoColor && shaderThree) {
      const atmoGeo = trackGeo(
        new THREE.SphereGeometry(spec.radius * (spec.atmoScale ?? 1.045), 64, 48),
      );
      const atmoMat = trackMat(
        createAtmosphereShellMaterial(shaderThree, spec.atmoColor, spec.atmoStrength ?? 0.45),
      );
      group.add(new THREE.Mesh(atmoGeo, atmoMat));
    }

    let ringMesh: ThreeObject3D | undefined;
    let ringMat: ShaderMaterialLike | ThreeMaterial | undefined;
    if (spec.ringTextureUrl) {
      const innerR = spec.radius * 1.32;
      const outerR = spec.radius * 2.35;
      const rGeo = trackGeo(new THREE.RingGeometry(innerR, outerR, RING_RADIAL_SEGMENTS, RING_THETA_SEGMENTS));
      rGeo.rotateX?.(-Math.PI * 0.5);
      ringMat = shaderThree
        ? trackMat(createSaturnRingMaterial(shaderThree, null, innerR, outerR, spec.radius))
        : trackMat(
            new THREE.MeshBasicMaterial({
              transparent: true,
              opacity: 0.9,
              side: THREE.DoubleSide,
            }),
          );
      loadPlanetAsset(spec, spec.ringTextureUrl, false, (t) => {
        if (shaderThree && 'uniforms' in ringMat!) {
          ringMat.uniforms.uRingMap!.value = t;
          if ('uniforms' in heroMat) {
            heroMat.uniforms.uRingMap!.value = t;
          }
        }
      });
      ringMesh = new THREE.Mesh(rGeo, ringMat);
      ringMesh.rotation.z = spec.tilt;
      group.add(ringMesh);
    }

    const angle = spec.initialAngle;
    group.position.set(Math.cos(angle) * spec.orbitRadius, 0, Math.sin(angle) * spec.orbitRadius);
    scene.add(group);

    const runtime: PlanetRuntime = {
      spec,
      group,
      mesh,
      heroMat,
      cloudMesh,
      cloudMat,
      ringMesh,
      ringMat,
      orbitLine,
      orbitMat,
      overviewOrbitMat,
      overviewOrbitLine,
      angle,
    };
    planets.push(runtime);
    planetById.set(spec.id, runtime);
  }

  // Prioritize focused + Earth + Sun first; stagger remaining secondary textures per frame

  function syncSaturnUniforms(p: PlanetRuntime, scaleFactor: number) {
    const center = p.group.position;
    if ('uniforms' in p.heroMat && p.heroMat.uniforms.uPlanetCenter) {
      const c = p.heroMat.uniforms.uPlanetCenter.value as ThreeVector3;
      c.set(center.x, center.y, center.z);
      const rNorm = p.heroMat.uniforms.uRingNormal!.value as ThreeVector3;
      rNorm.set(-Math.sin(p.spec.tilt), Math.cos(p.spec.tilt), 0);
      p.heroMat.uniforms.uRingInner!.value = p.spec.radius * 1.32 * scaleFactor;
      p.heroMat.uniforms.uRingOuter!.value = p.spec.radius * 2.35 * scaleFactor;
    }
    if (p.ringMat && 'uniforms' in p.ringMat && p.ringMat.uniforms.uPlanetCenter) {
      const rc = p.ringMat.uniforms.uPlanetCenter.value as ThreeVector3;
      rc.set(center.x, center.y, center.z);
      p.ringMat.uniforms.uPlanetRadius!.value = p.spec.radius * scaleFactor;
    }
  }

  function applyFocusComposition() {
    const isOverview = currentFocus === 'overview';
    const isSunCloseUp = currentFocus === 'sun';
    // The close-up Sun stands on the plain window ground: no sky, stars, corona or limb plasma.
    if (spaceGround) scene.background = isSunCloseUp ? null : spaceGround;
    if (skyMesh.visible !== undefined) skyMesh.visible = !isSunCloseUp;
    if (starPoints.visible !== undefined) starPoints.visible = !isSunCloseUp;
    prominenceGroup.visible = isSunCloseUp && SUN_GLOW;
    const sunScale = isOverview ? OVERVIEW_SUN_RADIUS / SUN_RADIUS : 1;
    sunMesh.scale?.set(sunScale, sunScale, sunScale);
    coronaMesh.scale?.set(sunScale, sunScale, sunScale);
    coronaMesh.visible = isOverview || (isSunCloseUp && SUN_GLOW);
    if ('uniforms' in coronaMat && coronaMat.uniforms.uIntensity) {
      coronaMat.uniforms.uIntensity.value = isOverview ? 1.0 : isSunCloseUp && SUN_GLOW ? 0.70 : 0.0;
    }

    for (const p of planets) {
      p.group.visible = isOverview || p.spec.id === currentFocus;
      let scaleFactor = 1;
      if (isOverview) {
        const ov = OVERVIEW_PLANET_OVERRIDES[p.spec.id];
        scaleFactor = ov.radius / p.spec.radius;
        p.group.scale?.set(scaleFactor, scaleFactor, scaleFactor);
        p.angle = ov.initialAngle + simTimeSec * p.spec.orbitSpeed;
        p.group.position.set(Math.cos(p.angle) * ov.orbitRadius, 0, Math.sin(p.angle) * ov.orbitRadius);
      } else {
        p.group.scale?.set(1, 1, 1);
        p.angle = p.spec.initialAngle + simTimeSec * p.spec.orbitSpeed;
        p.group.position.set(Math.cos(p.angle) * p.spec.orbitRadius, 0, Math.sin(p.angle) * p.spec.orbitRadius);
      }
      if ('uniforms' in p.heroMat && p.heroMat.uniforms.uOverviewMix) {
        p.heroMat.uniforms.uOverviewMix.value = isOverview ? 1.0 : 0.0;
      }
      if (p.spec.id === 'saturn') {
        syncSaturnUniforms(p, scaleFactor);
      }
      p.orbitLine.visible = false;
      if (p.overviewOrbitLine) {
        p.overviewOrbitLine.visible = isOverview && overviewOrbitsVisible;
      }
      if (p.overviewOrbitMat) {
        p.overviewOrbitMat.uniforms.uOrbitOpacity!.value = isOverview && overviewOrbitsVisible ? 0.34 : 0;
      }
    }
  }
  applyFocusComposition();

  function computePlanetCenter(focus: SolarFocusTarget): [number, number, number] {
    if (focus === 'sun' || focus === 'overview') return [0, 0, 0];
    const p = planetById.get(focus);
    if (!p) return [0, 0, 0];
    return [p.group.position.x, p.group.position.y, p.group.position.z];
  }

  function computeCameraGoal(focus: SolarFocusTarget): { pos: [number, number, number]; look: [number, number, number] } {
    if (focus === 'sun') {
      // Base framing only; the slow drift is added on top of the settled spring so texture
      // streaming (which gates on `settled`) is never starved by a permanently moving goal.
      const goal = sunCameraGoal(viewWidth, viewHeight, camera.fov || 42, 0, true);
      return { pos: goal.pos, look: goal.look };
    }
    if (focus === 'overview') {
      return {
        pos: overviewCameraOffset(overviewCameraDistance(viewWidth, viewHeight, camera.fov || 42)),
        look: [0, 0, 0],
      };
    }
    const p = planetById.get(focus);
    if (!p) {
      return { pos: [0, 22, 46], look: [0, 0, 0] };
    }
    const px = p.group.position.x;
    const py = p.group.position.y;
    const pz = p.group.position.z;
    const orbitDist = Math.hypot(px, pz) || 1;
    const sx = -px / orbitDist;
    const sz = -pz / orbitDist;
    const tx = -sz;
    const tz = sx;
    const d = earthCameraDistance(viewHeight, p.spec.radius, camera.fov || 42);
    if (focus === 'saturn') {
      // Place Sun on the left and camera below ring plane so ring shadow on sunlit southern hemisphere is unobstructed
      const dirX = 0.78 * sx - 0.62 * tx;
      const dirZ = 0.78 * sz - 0.62 * tz;
      const dirLen = Math.hypot(dirX, dirZ) || 1;
      return {
        pos: [px + (d * dirX) / dirLen, py - d * 0.68, pz + (d * dirZ) / dirLen],
        look: [px, py, pz],
      };
    }
    if (focus === 'earth') {
      // ~68 deg phase angle so ~35% of the visible disc is night side with city lights
      const dirX = 0.36 * sx + 0.93 * tx;
      const dirZ = 0.36 * sz + 0.93 * tz;
      const dirLen = Math.hypot(dirX, dirZ) || 1;
      return {
        pos: [px + (d * dirX) / dirLen, py, pz + (d * dirZ) / dirLen],
        look: [px, py, pz],
      };
    }
    const dirX = 0.72 * sx + 0.69 * tx;
    const dirZ = 0.72 * sz + 0.69 * tz;
    const dirLen = Math.hypot(dirX, dirZ) || 1;
    return {
      pos: [px + (d * dirX) / dirLen, py, pz + (d * dirZ) / dirLen],
      look: [px, py, pz],
    };
  }

  let prevFocusCenter: [number, number, number] = computePlanetCenter(currentFocus);
  const initialGoal = computeCameraGoal(currentFocus);
  const camPos: [number, number, number] = [...initialGoal.pos];
  const camVel: [number, number, number] = [0, 0, 0];
  const lookPos: [number, number, number] = [...initialGoal.look];
  const lookVel: [number, number, number] = [0, 0, 0];
  camera.position.set(camPos[0], camPos[1], camPos[2]);
  camera.lookAt(lookPos[0], lookPos[1], lookPos[2]);

  function snapToGoal() {
    const goal = computeCameraGoal(currentFocus);
    for (let i = 0; i < 3; i += 1) {
      camPos[i] = goal.pos[i]!;
      camVel[i] = 0;
      lookPos[i] = goal.look[i]!;
      lookVel[i] = 0;
    }
    settled = true;
    camera.position.set(camPos[0], camPos[1], camPos[2]);
    camera.lookAt(lookPos[0], lookPos[1], lookPos[2]);
    frameFocusOnScreen();
  }

  function updateOrbitHighlight() {
    for (const p of planets) {
      p.orbitMat.opacity = orbitOpacity();
    }
  }

  function updateLightingForFocus() {
    overviewFill.intensity = currentFocus === 'overview' ? 0.3 : 0;
  }

  let lifeAnchor: LifeLatLon | null = null;
  let anchorQueued = false;
  let queuedAnchor: LifeLatLon | null = null;
  let anchorLock: string | null = null;
  let yawBearing = 0;
  let yawTargetAngle = EARTH_REST_YAW;
  let yawVel = 0;
  let yawSettled = true;

  function anchorRuntime() {
    if (currentFocus === 'overview') return undefined;
    return planetById.get(currentFocus) ?? planetById.get('earth');
  }

  function yawReduced(): boolean {
    return reducedMotion || motionReduced();
  }

  function readAnchorState(): SolarAnchorState {
    const focused = anchorRuntime();
    return {
      yaw: focused?.mesh.rotation.y ?? EARTH_REST_YAW,
      targetYaw: yawTargetAngle,
      yawVel,
      settled: yawSettled,
      bearing: yawBearing,
      restYaw: EARTH_REST_YAW,
      anchor: lifeAnchor,
    };
  }

  function applyAnchor(next: LifeLatLon | null) {
    const earth = anchorRuntime();
    lifeAnchor = next;
    anchorLock = next && earth ? earth.spec.id : null;
    if (!earth) {
      yawSettled = true;
      return;
    }
    yawBearing = Math.atan2(camera.position.x - earth.group.position.x, camera.position.z - earth.group.position.z);
    yawTargetAngle = next
      ? yawTarget(earth.mesh.rotation.y, next.lon, yawBearing)
      : shortestRest(earth.mesh.rotation.y);
    if (yawReduced()) {
      earth.mesh.rotation.y = yawTargetAngle;
      yawVel = 0;
      yawSettled = true;
      return;
    }
    yawSettled = false;
  }

  function shortestRest(current: number): number {
    const tau = Math.PI * 2;
    let delta = (EARTH_REST_YAW - current) % tau;
    if (delta > Math.PI) delta -= tau;
    if (delta < -Math.PI) delta += tau;
    return current + delta;
  }

  function projectSphere(
    x: number,
    y: number,
    z: number,
    radius: number,
  ): (SolarFocusProjection & { ndc: [number, number, number] }) | null {
    if (!Number.isFinite(viewWidth) || !Number.isFinite(viewHeight) || viewWidth < 1 || viewHeight < 1) return null;
    camera.updateMatrixWorld?.(true);
    const centre = new THREE.Vector3(x, y, z);
    const clone = centre.clone;
    const project = centre.project;
    if (!clone || !project) return null;
    const projected = project.call(clone.call(centre), camera);
    const centreX = (projected.x * 0.5 + 0.5) * viewWidth;
    const centreY = (-projected.y * 0.5 + 0.5) * viewHeight;
    const right = new THREE.Vector3(1, 0, 0);
    if (camera.quaternion && right.applyQuaternion) {
      right.applyQuaternion(camera.quaternion);
    } else if (camera.matrixWorld) {
      const e = camera.matrixWorld.elements;
      right.set(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0);
    }
    const edgePoint = clone.call(centre);
    edgePoint.add?.(right.multiplyScalar?.(radius) ?? right);
    const edge = project.call(edgePoint, camera);
    const edgeX = (edge.x * 0.5 + 0.5) * viewWidth;
    const edgeY = (-edge.y * 0.5 + 0.5) * viewHeight;
    const diameter = Math.hypot(edgeX - centreX, edgeY - centreY) * 2;
    if (
      !Number.isFinite(centreX) ||
      !Number.isFinite(centreY) ||
      !Number.isFinite(diameter) ||
      !Number.isFinite(projected.x) ||
      !Number.isFinite(projected.y) ||
      !Number.isFinite(projected.z)
    ) {
      return null;
    }
    return {
      centreX,
      centreY,
      diameter,
      ndc: [projected.x, projected.y, projected.z],
    };
  }

  function projectFocused(): SolarFocusProjection | null {
    const target =
      currentFocus === 'overview'
        ? { x: 0, y: 0, z: 0, radius: OVERVIEW_SUN_RADIUS }
        : (() => {
            const body = anchorRuntime();
            return body
              ? { x: body.group.position.x, y: body.group.position.y, z: body.group.position.z, radius: body.spec.radius }
              : null;
          })();
    if (!target) return null;
    const full = projectSphere(target.x, target.y, target.z, target.radius);
    if (!full) return null;
    return { centreX: full.centreX, centreY: full.centreY, diameter: full.diameter };
  }

  function projectBody(id: 'mars'): SolarFocusProjection | null {
    if (disposed || failed || !running || currentFocus !== 'overview') return null;
    const body = planetById.get(id);
    if (!body) return null;
    const radius = OVERVIEW_PLANET_OVERRIDES[id].radius;
    const full = projectSphere(body.group.position.x, body.group.position.y, body.group.position.z, radius);
    if (!full) return null;
    const [nx, ny, nz] = full.ndc;
    if (Math.abs(nx) > 1 || Math.abs(ny) > 1 || nz < -1 || nz > 1) return null;
    return { centreX: full.centreX, centreY: full.centreY, diameter: full.diameter };
  }

  function frameFocusOnScreen() {
    if (currentFocus === 'sun') {
      if (!camera.setViewOffset || viewWidth < 1 || viewHeight < 1) return;
      const { viewOffset } = sunCameraGoal(viewWidth, viewHeight, camera.fov || 42, 0, true);
      camera.setViewOffset(viewWidth, viewHeight, viewOffset[0], viewOffset[1], viewWidth, viewHeight);
      return;
    }
    if (viewWidth < 1 || viewHeight < 1) {
      camera.clearViewOffset?.();
      return;
    }
    camera.clearViewOffset?.();
    camera.updateMatrixWorld?.(true);
    const projected = projectFocused();
    if (!projected || !camera.setViewOffset) return;
    const desired = lifePlanetFrame(viewWidth, viewHeight);
    const overviewLift = currentFocus === 'overview' ? Math.round(viewHeight * 0.035) : 0;
    const dx = projected.centreX - desired.centreX;
    const dy = projected.centreY - (desired.centreY - overviewLift);
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    camera.setViewOffset(viewWidth, viewHeight, dx, dy, viewWidth, viewHeight);
  }

  function syncShaderTime() {
    if ('uniforms' in heroSunMat && heroSunMat.uniforms.uTime) {
      heroSunMat.uniforms.uTime.value = visualTimeSec;
    }
    if ('uniforms' in coronaMat && coronaMat.uniforms.uTime) {
      coronaMat.uniforms.uTime.value = visualTimeSec;
    }
    if (starShaderMat) {
      starShaderMat.uniforms.uTime!.value = visualTimeSec;
      starShaderMat.uniforms.uReducedMotion!.value = reducedMotion ? 1 : 0;
    }
  }

  function stepSimulation(dt: number) {
    if (!reducedMotion) {
      visualTimeSec += dt;
      syncShaderTime();
      simTimeSec += dt;
      sunMesh.rotation.y += dt * 0.04;
      for (let i = 0; i < prominences.length; i += 1) {
        const pr = prominences[i]!;
        pr.mat.uniforms.uTime!.value = visualTimeSec;
        pr.mat.uniforms.uOpacity!.value = pr.base * (0.68 + 0.32 * Math.sin(visualTimeSec * pr.speed + pr.phase));
        const s = 0.92 + 0.12 * Math.sin(visualTimeSec * pr.speed * 0.7 + pr.phase);
        pr.mesh.scale?.set(s, s, s);
      }
      for (const p of planets) {
        const ov = currentFocus === 'overview' ? OVERVIEW_PLANET_OVERRIDES[p.spec.id] : null;
        p.angle = (ov?.initialAngle ?? p.spec.initialAngle) + simTimeSec * p.spec.orbitSpeed;
        const radius = ov?.orbitRadius ?? p.spec.orbitRadius;
        p.group.position.set(Math.cos(p.angle) * radius, 0, Math.sin(p.angle) * radius);
        if (p.overviewOrbitMat?.uniforms.uPlanetAngle) {
          p.overviewOrbitMat.uniforms.uPlanetAngle.value = p.angle;
        }
        if (p.spec.id === 'saturn') {
          syncSaturnUniforms(p, ov ? ov.radius / p.spec.radius : 1);
        }
        if (anchorLock !== p.spec.id) {
          p.mesh.rotation.y += dt * p.spec.axialSpeed;
        }
        if (p.cloudMesh && p.spec.cloudSpeed) {
          p.cloudMesh.rotation.y += dt * p.spec.cloudSpeed;
          if ('uniforms' in p.heroMat && p.heroMat.uniforms.uCloudUvOffset) {
            p.heroMat.uniforms.uCloudUvOffset.value =
              (p.mesh.rotation.y - p.cloudMesh.rotation.y) / (Math.PI * 2);
          }
        }
        if ('uniforms' in p.heroMat && p.heroMat.uniforms.uTime) {
          p.heroMat.uniforms.uTime.value = visualTimeSec;
        }
      }
    }

    const nextCenter = computePlanetCenter(currentFocus);
    for (let i = 0; i < 3; i += 1) {
      const dc = nextCenter[i]! - prevFocusCenter[i]!;
      camPos[i] = camPos[i]! + dc;
      lookPos[i] = lookPos[i]! + dc;
    }
    prevFocusCenter = nextCenter;

    const goal = computeCameraGoal(currentFocus);
    if (reducedMotion) {
      snapToGoal();
      advanceYaw(0);
      return;
    }

    let maxPosDiff = 0;
    let maxVel = 0;
    const totalDt = Math.min(dt, 0.05);
    const steps = 2;
    const subDt = totalDt / steps;
    for (let s = 0; s < steps; s += 1) {
      for (let i = 0; i < 3; i += 1) {
        const dx = camPos[i]! - goal.pos[i]!;
        const ax = -SPRING_STIFFNESS * dx - SPRING_DAMPING * camVel[i]!;
        camVel[i] = camVel[i]! + ax * subDt;
        camPos[i] = camPos[i]! + camVel[i]! * subDt;

        const ldx = lookPos[i]! - goal.look[i]!;
        const lax = -SPRING_STIFFNESS * ldx - SPRING_DAMPING * lookVel[i]!;
        lookVel[i] = lookVel[i]! + lax * subDt;
        lookPos[i] = lookPos[i]! + lookVel[i]! * subDt;
      }
    }
    for (let i = 0; i < 3; i += 1) {
      maxPosDiff = Math.max(
        maxPosDiff,
        Math.abs(camPos[i]! - goal.pos[i]!),
        Math.abs(lookPos[i]! - goal.look[i]!),
      );
      maxVel = Math.max(maxVel, Math.abs(camVel[i]!), Math.abs(lookVel[i]!));
    }

    settled = maxPosDiff < SETTLE_POS_EPS && maxVel < SETTLE_VEL_EPS;
    camera.position.set(camPos[0], camPos[1], camPos[2]);
    camera.lookAt(lookPos[0], lookPos[1], lookPos[2]);
    if (currentFocus === 'sun') {
      const base = sunCameraGoal(viewWidth, viewHeight, camera.fov || 42, 0, true);
      const drift = sunCameraGoal(viewWidth, viewHeight, camera.fov || 42, visualTimeSec, reducedMotion);
      camera.position.set(
        camPos[0] + drift.pos[0] - base.pos[0],
        camPos[1] + drift.pos[1] - base.pos[1],
        camPos[2] + drift.pos[2] - base.pos[2],
      );
    }
    advanceYaw(dt);
  }

  function advanceYaw(dt: number) {
    if (anchorQueued && (settled || yawReduced())) {
      applyAnchor(queuedAnchor);
      anchorQueued = false;
    }
    const earth = anchorRuntime();
    if (earth && !yawSettled && (settled || yawReduced())) {
      const next = stepYaw(earth.mesh.rotation.y, yawTargetAngle, yawVel, dt, yawReduced());
      earth.mesh.rotation.y = next.yaw;
      yawVel = next.vel;
      yawSettled = next.settled;
    }
    frameFocusOnScreen();
  }

  function renderCurrentFrame() {
    if (disposed || failed) return;
    if (sunBloom && currentFocus === 'sun') {
      sunBloom.render(scene, camera);
    } else {
      renderer.render(scene, camera);
    }
    frameCount += 1;
    if (!firstFrameRendered) {
      firstFrameRendered = true;
      onFirstFrame?.();
    }
    let requiredReady = deferredReady && requiredTextureUrls.size > 0;
    if (requiredReady) {
      for (const url of requiredTextureUrls) {
        if (!loadedTextureUrls.has(url)) {
          requiredReady = false;
          break;
        }
      }
    }
    if (requiredReady) {
      const prev = texturedFrames;
      texturedFrames += 1;
      if (prev === 0) {
        onFirstTexturedFrame?.();
      }
    }
  }

  function drainDeferredForReducedMotion() {
    if (!deferredReady || disposed || failed) return;
    flushCropWaiters();
    while (deferredLoads.length > 0 && currentFocus !== 'sun' && !disposed && !failed) {
      const entry = deferredLoads.shift()!;
      entry.run();
    }
    pumpFetchQueue();
    pumpDecodeQueue();
    while (readyBitmaps.length > 0 && !disposed && !failed) {
      const entry = readyBitmaps.shift()!;
      entry.apply();
    }
    while (pendingInitTextures.length > 0 && !disposed && !failed) {
      const tex = pendingInitTextures.shift()!;
      renderer.initTexture?.(tex);
    }
  }

  const UPLOAD_MIN_GAP_MS = 15;
  let lastBitmapUploadMs = 0;
  let nextUploadGapMs = UPLOAD_MIN_GAP_MS;
  let uploadCooldownFrames = 0;
  let deferredCooldownFrames = 2;
  let deferredSlowSkips = 0;
  let slowSkips = 0;
  let heavyPreWaitDone = false;
  let wasSettled = settled;

  function tick(nowMs: number, gen: number) {
    if (gen !== rafGeneration || !running || reducedMotion || disposed || failed) return;
    rafId = null;
    const rawFrameDtMs = lastTimeMs > 0 ? nowMs - lastTimeMs : 16.67;
    const dt = lastTimeMs > 0 ? Math.max(0, Math.min(0.1, rawFrameDtMs / 1000)) : 1 / 60;
    lastTimeMs = nowMs;
    if (settled && !wasSettled) {
      uploadCooldownFrames = Math.max(uploadCooldownFrames, 2);
      deferredCooldownFrames = Math.max(deferredCooldownFrames, 2);
    }
    wasSettled = settled;
    const isVisibleBody = (bodyId: string) =>
      currentFocus === 'overview' || bodyId === currentFocus || bodyId === 'sky' || bodyId === 'sun';
    // The Sun close-up shows only the Sun, so nothing else is fetched for it.
    if (currentFocus !== 'sun' && settled && frameCount >= 2 && deferredReady && deferredLoads.length > 0) {
      if (deferredCooldownFrames > 0) {
        deferredCooldownFrames -= 1;
      } else if (rawFrameDtMs > 22.0 && deferredSlowSkips < 2) {
        deferredSlowSkips += 1;
      } else {
        deferredSlowSkips = 0;
        deferredCooldownFrames = 2;
        const focusIdx = deferredLoads.findIndex((d) => d.bodyId === currentFocus);
        const entry = focusIdx >= 0 ? deferredLoads.splice(focusIdx, 1)[0]! : deferredLoads.shift()!;
        entry.run();
      }
    }
    let didUpload = false;
    if (uploadCooldownFrames > 0) {
      uploadCooldownFrames -= 1;
    } else if (rawFrameDtMs > 22.0 && slowSkips < 2) {
      slowSkips += 1;
    } else if (
      readyBitmaps.length > 0 &&
      settled &&
      nowMs - lastDecodeActivityMs >= 16 &&
      nowMs - lastBitmapUploadMs >= nextUploadGapMs
    ) {
      slowSkips = 0;
      didUpload = true;
      const idx = readyBitmaps.findIndex((b) => b.bodyId === currentFocus);
      const visIdx = idx >= 0 ? idx : readyBitmaps.findIndex((b) => isVisibleBody(b.bodyId));
      const pickIdx = visIdx >= 0 ? visIdx : 0;
      const peek = readyBitmaps[pickIdx]!;
      if (peek.weight >= 3 && !heavyPreWaitDone) {
        heavyPreWaitDone = true;
      } else {
        heavyPreWaitDone = false;
        const next = readyBitmaps.splice(pickIdx, 1)[0]!;
        lastBitmapUploadMs = nowMs;
        if (next.weight > 1) {
          nextUploadGapMs = UPLOAD_MIN_GAP_MS;
          uploadCooldownFrames = 1;
        } else {
          nextUploadGapMs = UPLOAD_MIN_GAP_MS;
        }
        next.apply();
      }
    } else if (settled && texturedFrames > 0 && pendingInitTextures.length > 0 && frameCount % 4 === 0) {
      const tex = pendingInitTextures.shift()!;
      renderer.initTexture?.(tex);
    }
    stepSimulation(dt);
    renderCurrentFrame();
    if (!didUpload && pendingCropWaiters.length > 0) pendingCropWaiters.shift()!();
    if (gen === rafGeneration && running && !reducedMotion && !disposed && !failed) {
      scheduleFrame();
    }
  }

  function cancelFrame() {
    rafGeneration += 1;
    if (rafId !== null) {
      scheduler.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function scheduleFrame() {
    if (disposed || failed || !running || reducedMotion) return;
    cancelFrame();
    const gen = rafGeneration;
    rafId = scheduler.requestAnimationFrame((now) => tick(now, gen));
  }

  function startLoop() {
    if (disposed || failed || running) return;
    running = true;
    lastTimeMs = scheduler.now();
    if (reducedMotion) {
      snapToGoal();
      drainDeferredForReducedMotion();
      renderCurrentFrame();
      return;
    }
    scheduleFrame();
  }

  function stopLoop() {
    running = false;
    cancelFrame();
  }

  const onContextLost = (event: Event) => {
    event.preventDefault();
    if (disposed || failed) return;
    failed = true;
    stopLoop();
    onFallback('context-lost');
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  return {
    start: startLoop,
    stop: stopLoop,
    setFocus: (nextFocus: SolarFocusTarget) => {
      if (currentFocus === nextFocus) return;
      const previousFocus = currentFocus;
      currentFocus = nextFocus;
      if (previousFocus === 'overview' && nextFocus !== 'sun' && nextFocus !== 'earth') {
        for (const url of focusTextureUrls(nextFocus)) requiredTextureUrls.add(url);
      } else {
        requiredTextureUrls = new Set<string>(focusTextureUrls(nextFocus));
      }
      applyFocusComposition();
      prevFocusCenter = computePlanetCenter(currentFocus);
      updateOrbitHighlight();
      updateLightingForFocus();
      if (lifeAnchor) {
        queuedAnchor = lifeAnchor;
        anchorQueued = true;
      }
      if (nextFocus === 'sun') camera.clearViewOffset?.();
      if (reducedMotion) {
        snapToGoal();
        if (running) {
          renderCurrentFrame();
          drainDeferredForReducedMotion();
        }
      } else {
        settled = false;
      }
    },
    setAnchor: (next) => {
      queuedAnchor = next;
      anchorQueued = true;
      if (settled || yawReduced()) {
        applyAnchor(next);
        anchorQueued = false;
        if (running) renderCurrentFrame();
      }
    },
    getAnchor: () => readAnchorState(),
    projectFocused,
    projectBody,
    setReducedMotion: (next: boolean) => {
      if (reducedMotion === next) return;
      reducedMotion = next;
      syncShaderTime();
      if (reducedMotion) {
        cancelFrame();
        snapToGoal();
        if (running) {
          renderCurrentFrame();
        }
        drainDeferredForReducedMotion();
      } else if (running && rafId === null) {
        lastTimeMs = scheduler.now();
        scheduleFrame();
      }
    },
    setOverviewOrbits: (visible: boolean) => {
      overviewOrbitsVisible = visible;
      const isOverview = currentFocus === 'overview';
      for (const p of planets) {
        if (p.overviewOrbitLine) {
          p.overviewOrbitLine.visible = isOverview && overviewOrbitsVisible;
        }
        if (p.overviewOrbitMat) {
          p.overviewOrbitMat.uniforms.uOrbitOpacity!.value = isOverview && overviewOrbitsVisible ? 0.34 : 0;
        }
      }
      if (running) {
        renderCurrentFrame();
      }
    },
    resize: (nextWidth: number, nextHeight: number) => {
      if (disposed || failed || !Number.isFinite(nextWidth) || !Number.isFinite(nextHeight) || nextWidth <= 0 || nextHeight <= 0) return;
      viewWidth = nextWidth;
      viewHeight = nextHeight;
      const nextRawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      dpr = computeSolarPixelRatio(nextWidth, nextHeight, nextRawDpr);
      renderer.setPixelRatio(dpr);
      if (starShaderMat) {
        starShaderMat.uniforms.uPixelRatio!.value = dpr;
      }
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight, false);
      sunBloom?.setSize(
        Math.max(1, Math.round(nextWidth * dpr)),
        Math.max(1, Math.round(nextHeight * dpr)),
        computeSunBloomScale(nextWidth, nextHeight, dpr),
      );
      const halfNdc = computeClearNdcHalfWidth(nextWidth);
      for (const p of planets) {
        if (p.overviewOrbitMat) {
          p.overviewOrbitMat.uniforms.uClearNdcHalfWidth!.value = halfNdc;
        }
      }
      if (reducedMotion && currentFocus === 'overview') snapToGoal();
      frameFocusOnScreen();
      if (running) {
        renderCurrentFrame();
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      stopLoop();
      abortController?.abort();
      deferredLoads.length = 0;
      fetchQueue.length = 0;
      decodeQueue.length = 0;
      flushCropWaiters();
      pendingInitTextures.length = 0;
      while (readyBitmaps.length > 0) {
        readyBitmaps.shift()!.cleanup();
      }
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      sunBloom?.dispose();
      renderer.dispose();
    },
    getState: () => ({
      mode: failed ? 'fallback' : running ? 'webgl' : 'paused',
      focus: currentFocus,
      settled,
      frameCount,
      texturedFrames,
      running,
    }),
  };
}
