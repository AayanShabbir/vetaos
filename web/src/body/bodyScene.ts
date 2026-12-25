import {
  decodeBody,
  fetchBodyHead,
  fetchBodyLevel,
  NONE_REGION,
  RELIEF_CHARTS,
  type BodyHead,
  type DecodedBody,
  type Skin,
} from './bodyAsset';
import { plain } from '../look/look';
import { createBodyBloom } from './bodyBloom';
import { findEmitters, shine, type Emitter } from './bodyLight';
import { bodyLayout, rungs, type Box } from './bodyLayout';
import { beatAt, stanceAt, stand, type Vec3 } from './bodyMotion';
import { BODY_COLORS, linear } from './bodyPalette';
import { fetchRelief } from './bodyRelief';
import * as shaders from './bodyShaders';
import { share } from './bodyFacts';
import { REGION_IDS, type BodyState, type BodyView, type RegionId } from './bodyTypes';
import type { Disposable, Geometry, Material, Object3D, ThreeLike } from './threeLike';

const FOV = 19;
const SLOTS = NONE_REGION + 1;
const MAX_PIXELS = 3440 * 1440;
const SAMPLES = 4;
const SWEEP_MS = 2600;
const DUST = 1100;
const CONE_SIDES = 72;
const FLOOR_CELLS = 48;
const TURN = { front: 0, side: -Math.PI / 2, back: Math.PI } as const;
const VIEWS = ['front', 'side', 'back'] as const;
const HEART: Vec3 = [0.28, 12.75, 1.1];
const TILT = 0.075;
/** Deep ice for what lies inside or far away. */
const COLD: Vec3 = [0.26, 0.5, 0.72];

export interface BodyFrame {
  /** Screen place of the chosen muscle in CSS pixels, null when nothing is chosen. */
  pick: { x: number; y: number; side: -1 | 1; hidden: boolean } | null;
  injured: { id: RegionId; x: number; y: number; hidden: boolean }[];
  zoom: number;
  /** The named view it stands in or turns to, null in between. */
  view: BodyView | null;
}

export interface BodySceneOptions {
  reducedMotion?: boolean;
  onReady?: () => void;
  onFail?: (error: unknown) => void;
  onFrame?: (frame: BodyFrame) => void;
}

export interface BodyStats {
  calls: number;
  triangles: number;
  points: number;
  targetBytes: number;
  meshBytes: number;
  textureBytes: number;
  level: string;
  pixels: [number, number];
}

export interface BodyScene {
  update(data: BodyState): void;
  setReducedMotion(on: boolean): void;
  resize(width: number, height: number, dpr: number): void;
  pause(): void;
  resume(): void;
  dispose(): void;
  select(id: RegionId | null): void;
  look(view: BodyView): void;
  turnBy(dx: number, dy: number): void;
  zoomBy(factor: number): void;
  regionAt(x: number, y: number): RegionId | null;
  stats(): BodyStats;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const ease = (t: number) => 1 - (1 - t) ** 3;

/** The nearest way round to an angle. */
export const nearestTurn = (from: number, to: number): number => {
  const full = Math.PI * 2;
  return from + ((((to - from + Math.PI) % full) + full) % full) - Math.PI;
};

export function createBodyScene(
  three: ThreeLike,
  canvas: HTMLCanvasElement,
  options: BodySceneOptions = {},
): BodyScene {
  const renderer = new three.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.autoClear = false;
  renderer.sortObjects = false; // drawn in the order they are added
  renderer.info.autoReset = false;
  const owned: Disposable[] = [];
  const own = <T extends Disposable>(item: T): T => {
    owned.push(item);
    return item;
  };
  const stop = new AbortController();

  // One set of uniforms for every material: a value is set once and seen everywhere.
  const now = new Float32Array(SLOTS * 4);
  const was = new Float32Array(SLOTS * 4);
  const picks = new Float32Array(SLOTS);
  const hurt = new Float32Array(SLOTS * 2);
  const spots = new Float32Array(shaders.EMITTERS * 4);
  const tints = new Float32Array(shaders.EMITTERS * 3);
  now.set([0, 0, 1, 1], NONE_REGION * 4);
  was.set(now);
  const u = {
    uReach: { value: 10 },
    uGround: { value: 0 },
    uShift: { value: 0 },
    uBreath: { value: 0 },
    uNow: { value: now },
    uWas: { value: was },
    uPick: { value: picks },
    uHurt: { value: hurt },
    uEmit: { value: spots },
    uEmitColor: { value: tints },
    uEye: { value: [0, 8, 50] as Vec3 },
    uTime: { value: 0 },
    tRelief: { value: null as unknown },
    uChart: { value: new Float32Array(12) },
    uReliefSize: { value: [1, 1, 1] as Vec3 },
    uReliefOn: { value: 0 },
    uPicking: { value: 0 },
    uLevel: { value: 0 },
    uPixel: { value: 1 },
    uDepthMid: { value: 50 },
    uDotGap: { value: 8 },
    uSweep: { value: -1 },
    uSweepOn: { value: 0 },
    uPulse: { value: 0 },
    uPulseRing: { value: 0 },
    uHeart: { value: HEART },
    uFigure: { value: [0.5, 0.1, 1, 0.9] },
    uFloor: { value: 30 },
    uTicks: { value: 1 },
    uWarm: { value: [0, 0, 0] as Vec3 },
    uGroundColor: { value: linear(BODY_COLORS.ground) },
    uCold: { value: linear(BODY_COLORS.ice).map((c, i) => c * COLD[i]!) as Vec3 },
    uSteel: { value: linear(BODY_COLORS.steel) },
    uIce: { value: linear(BODY_COLORS.ice) },
    uStrong: { value: linear(BODY_COLORS.strong) },
    uEmber: { value: linear(BODY_COLORS.ember) },
    uEmberHot: { value: linear(BODY_COLORS.emberHot) },
    uRed: { value: linear(BODY_COLORS.red) },
    uWhite: { value: linear(BODY_COLORS.whiteHot) },
  };
  const material = (
    vertexShader: string,
    fragmentShader: string,
    more: Record<string, unknown> = {},
    extra = {},
  ): Material =>
    own(
      new three.RawShaderMaterial({
        glslVersion: three.GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: { ...u, ...extra },
        transparent: true,
        premultipliedAlpha: true, // alpha 0 adds light, alpha above 0 also covers
        depthWrite: false,
        ...more,
      }),
    );

  const screen = own(new three.BufferGeometry());
  screen.setAttribute('position', new three.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
  const plane = own(new three.BufferGeometry());
  plane.setAttribute(
    'position',
    new three.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), 2),
  );
  const floorShape = own(new three.BufferGeometry());
  floorShape.setAttribute('position', new three.BufferAttribute(tiles(FLOOR_CELLS), 2));
  const coneShape = own(new three.BufferGeometry());
  coneShape.setAttribute('position', new three.BufferAttribute(tube(CONE_SIDES), 3));
  const dustShape = own(new three.BufferGeometry());
  dustShape.setAttribute('position', new three.BufferAttribute(scatter(DUST), 4));
  const bloom = own(createBodyBloom(three, renderer, screen, SAMPLES));

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(FOV, 1, 1, 400);
  let order = 0;
  const put = (mesh: Object3D, fact = false): Object3D => {
    mesh.frustumCulled = false;
    mesh.renderOrder = order++;
    if (fact || !plain) scene.add(mesh);
    return mesh;
  };
  const flat = { depthTest: false };
  put(new three.Mesh(screen, material(shaders.SCREEN_VERT, shaders.ROOM_FRAG, flat)));
  put(
    new three.Mesh(floorShape, material(shaders.FLOOR_VERT, shaders.FLOOR_FRAG, { ...flat, side: three.DoubleSide })),
  );
  const beam = (side: unknown, volume: number, extra = {}) =>
    put(
      new three.Mesh(
        coneShape,
        material(shaders.CONE_VERT, shaders.CONE_FRAG, { side, ...extra }, { uVolume: { value: volume } }),
      ),
    );
  beam(three.BackSide, 1, flat);
  const empty = own(new three.BufferGeometry());
  const shell = (value: number) => ({ uShell: { value } });
  const back = put(
    new three.Mesh(empty, material(shaders.BODY_VERT, shaders.BACK_FRAG, { ...flat, side: three.BackSide }, shell(0))),
  );
  const core = put(
    new three.Mesh(empty, material(shaders.BODY_VERT, shaders.CORE_FRAG, { depthWrite: true }, shell(-0.2))),
  );
  const cover = put(
    new three.Mesh(
      empty,
      material(
        shaders.BODY_VERT,
        shaders.DEPTH_FRAG,
        { depthWrite: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 2 },
        shell(0),
      ),
    ),
  );
  if (plain) scene.add(cover);
  // The inner body must not hide the skin.
  cover.onBeforeRender = (r) => r.clearDepth();
  const front = put(new three.Mesh(empty, material(shaders.BODY_VERT, plain ? shaders.PLATE_FRAG : shaders.SURFACE_FRAG, {}, shell(0))), true);
  const dots = put(new three.Points(empty, material(shaders.DOT_VERT, shaders.DOT_FRAG, {}, shell(0))));
  put(new three.Points(dustShape, material(shaders.DUST_VERT, shaders.DUST_FRAG)));
  beam(three.FrontSide, 0);
  const sweep = put(
    new three.Mesh(plane, material(shaders.SWEEP_VERT, shaders.SWEEP_FRAG, { side: three.DoubleSide })),
  );
  const gaugeShape = own(new three.BufferGeometry());
  put(
    new three.Mesh(gaugeShape, material(shaders.GAUGE_VERT, shaders.GAUGE_FRAG, { ...flat, side: three.DoubleSide })),
  );
  const skinned = [back, core, cover, front, dots];
  skinned.forEach((mesh) => (mesh.visible = false));

  let head: BodyHead | null = null;
  let body: DecodedBody | null = null;
  let shapes: Geometry[] = [];
  let shapesOwned: Disposable[] = [];
  let meshBytes = 0;
  let reliefBytes = 0;
  let emitters: Emitter[] = [];
  let level = -1;
  const blobs: ArrayBuffer[] = [];
  let loading = false;
  /** A finer level could not be read: stay with what is there and do not ask again each frame. */
  let stuck = false;

  let data: BodyState | null = null;
  let picked: RegionId | null = null;
  let reduced = options.reducedMotion ?? false;
  let running = true;
  let dirty = true;
  let gone = false;
  let raf = 0;
  let clock = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let sweepAt: number | null = null;
  let pickLight = 0;
  let gaugeFrom: [number | null, number | null] = [null, null];
  const eye = { yaw: 0, pitch: 0, zoom: 1, yawTo: 0, pitchTo: 0, zoomTo: 1 };

  const attributes = (skin: Skin) =>
    [
      ['position', new three.BufferAttribute(skin.place, 4, true)],
      ['normal', new three.BufferAttribute(skin.normal, 2, true)],
      ['look', new three.BufferAttribute(skin.look, 4, true)],
      ['region', new three.BufferAttribute(skin.region, 4)],
      ['weight', new three.BufferAttribute(skin.weight, 4, true)],
    ] as const;
  const shape = (parts: ReturnType<typeof attributes>): Geometry => {
    const made = new three.BufferGeometry();
    parts.forEach(([name, part]) => made.setAttribute(name, part));
    return made;
  };

  const rebuild = () => {
    if (!head) return;
    body = decodeBody(head, blobs);
    shapesOwned.forEach((item) => item.dispose());
    // All levels share one set of vertices; only the index differs.
    const { skin } = body.levels.at(-1)!;
    const shared = attributes(skin);
    shapes = body.levels.map(({ index }) => {
      const made = shape(shared);
      made.setIndex(new three.BufferAttribute(skin.count < 65536 ? new Uint16Array(index) : index, 1));
      return made;
    });
    const dotShape = body.dots ? shape(attributes(body.dots)) : empty;
    if (body.dots) {
      dots.geometry = dotShape;
      emitters = findEmitters(body.dots, head.reach, head.ground);
      light();
    }
    shapesOwned = [...shapes, dotShape];
    meshBytes =
      skin.count * 24 + body.levels.reduce((sum, l) => sum + l.index.byteLength, 0) + (body.dots?.count ?? 0) * 24;
    level = -1;
    dirty = true;
  };

  const loadRelief = async (from: BodyHead) => {
    try {
      const map = await fetchRelief(from, stop.signal);
      if (gone) return;
      const texture = own(new three.DataTexture(map.data, map.width, map.height));
      texture.generateMipmaps = true;
      texture.minFilter = three.LinearMipmapLinearFilter;
      texture.magFilter = three.LinearFilter;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      reliefBytes = Math.round((map.data.length * 4) / 3);
      u.tRelief.value = texture;
      u.uChart.value.set(RELIEF_CHARTS.flatMap((name) => from.relief.charts[name]));
      u.uReliefSize.value = [map.width, map.height, from.relief.density];
      u.uReliefOn.value = 1;
      dirty = true;
    } catch (error) {
      // Tendons and grain are extra: without them the body still shows every fact.
      if (!stop.signal.aborted) console.warn('The relief map did not load', error);
    }
  };

  /** Sets what the hot muscles throw on the floor, the dust and each other. */
  const light = () => {
    const passed = (y: number) => clamp((y - u.uSweep.value + 0.25) / 0.5, 0, 1);
    shine(
      emitters,
      (region, y) => {
        const t = passed(y);
        const mix = (a: number, b: number) => a + (b - a) * t;
        return {
          strain: mix(was[region * 4]! * was[region * 4 + 2]!, now[region * 4]! * now[region * 4 + 2]!),
          injured: mix(hurt[region * 2 + 1]!, hurt[region * 2]!),
        };
      },
      { ember: u.uEmber.value, emberHot: u.uEmberHot.value, red: u.uRed.value },
      spots,
      tints,
    );
  };

  /** How much detail the figure needs at its height on the screen. */
  const wanted = () => {
    const tall = height * dpr * eye.zoomTo;
    return tall < 260 ? 0 : tall < 620 ? 1 : 2;
  };
  const load = async () => {
    if (loading || gone || stuck) return;
    loading = true;
    try {
      if (!head) {
        head = await fetchBodyHead(stop.signal);
        if (picked) bringIntoView(picked); // chosen before the shape was known
        eye.yaw = eye.yawTo;
        void loadRelief(head);
      }
      u.uReach.value = head.reach;
      u.uGround.value = head.ground;
      while (!gone && blobs.length <= wanted()) {
        blobs.push(await fetchBodyLevel(head.levels[blobs.length]!.file, stop.signal));
        if (blobs.length > wanted()) {
          rebuild();
          options.onReady?.();
        }
      }
    } catch (error) {
      if (stop.signal.aborted) return;
      stuck = true;
      // On a cold start nothing is built yet, but the coarser files may already be here.
      while (!shapes.length && blobs.length) {
        try {
          rebuild();
          options.onReady?.();
        } catch {
          blobs.pop(); // this file came, but it is broken
        }
      }
      if (!shapes.length) {
        options.onFail?.(error);
        return;
      }
      console.warn('A finer body did not load; the coarser one stays', error);
    } finally {
      loading = false;
    }
  };

  const tall = () => (head ? head.top - head.ground : 17);
  const place = () => {
    const h = tall();
    const half = Math.tan((FOV * Math.PI) / 360);
    // The label strip under the feet and the words above the head take their height from the figure.
    const { dock, crown: above } = bodyLayout(width, height, Boolean(data?.heart));
    const free = 1 - (dock + above) / height;
    const distance = (h * 0.585) / half / eye.zoom / free;
    const near = clamp((eye.zoom - 1) / 1.6, 0, 1);
    const mark = picked && head ? head.anchors[picked].at[1] - head.ground : h * 0.62;
    const lift = ((dock - above) / height) * half * distance;
    const y = h * 0.475 * (1 - near) + clamp(mark, h * 0.18, h * 0.88) * near - lift;
    const pitch = TILT + eye.pitch;
    u.uEye.value = [
      Math.sin(-eye.yaw) * Math.cos(pitch) * distance,
      y + Math.sin(pitch) * distance,
      Math.cos(eye.yaw) * Math.cos(pitch) * distance,
    ];
    camera.position.set(...u.uEye.value);
    camera.lookAt(0, y, 0);
    camera.updateMatrixWorld();
    u.uDepthMid.value = distance;
    const unit = (height * dpr) / (2 * half * distance); // device pixels for one dm
    u.uDotGap.value = unit * 0.165;
    u.uPixel.value = dpr * clamp(unit / dpr / 68, 0.85, 1.5);
    const foot = project([0, 0, 0]);
    const crown = project([0, h, 0]);
    u.uFigure.value = [foot.x / width, 1 - foot.y / height, width / height, 1 - crown.y / height];
  };

  const project = (p: Vec3): { x: number; y: number; depth: number } => {
    const v = camera.matrixWorldInverse.elements;
    const m = camera.projectionMatrix.elements;
    const at = (row: number) => v[row]! * p[0] + v[4 + row]! * p[1] + v[8 + row]! * p[2] + v[12 + row]!;
    const [x, y, z] = [at(0), at(1), at(2)];
    return { x: ((m[0]! * x) / -z / 2 + 0.5) * width, y: (0.5 - (m[5]! * y) / -z / 2) * height, depth: -z };
  };
  /** 1 when a surface looks straight at the camera, below 0 when it looks away. */
  const facing = (n: Vec3): number => {
    const v = camera.matrixWorldInverse.elements;
    return v[2]! * n[0] + v[6]! * n[1] + v[10]! * n[2];
  };

  const anchor = (id: RegionId) => {
    const spot = head!.anchors[id];
    const pose = { shift: u.uShift.value, breath: u.uBreath.value };
    return ([1, -1] as const)
      .map((side) => {
        const n: Vec3 = [spot.normal[0] * side, spot.normal[1], spot.normal[2]];
        const at = stand([spot.at[0] * side, spot.at[1] - head!.ground, spot.at[2]], n, pose);
        return { ...project(at), face: facing(n) };
      })
      .sort((a, b) => b.face + (b.x > width / 2 ? 0.05 : 0) - a.face - (a.x > width / 2 ? 0.05 : 0))[0]!;
  };

  const drawGauges = (part: number) => {
    const layout = bodyLayout(width, height, Boolean(data?.heart));
    const from = gaugeFrom;
    const to: [number | null, number | null] = [share(data?.overall.recovered), share(data?.overall.strain)];
    const spots: number[] = [];
    const paint: number[] = [];
    const px = (v: number) => Math.round(v * dpr) / dpr;
    const box = (x: number, y: number, w: number, h: number, color: Vec3, light: number) => {
      const [l, r] = [(px(x) / width) * 2 - 1, (px(x + w) / width) * 2 - 1];
      const top = px(y);
      const [t, b] = [1 - (top / height) * 2, 1 - ((top + Math.max(h, 1 / dpr)) / height) * 2];
      spots.push(l, b, r, b, r, t, l, b, r, t, l, t);
      for (let i = 0; i < 6; i += 1) paint.push(...color, light);
    };
    const one = Math.max(1, Math.round(height / 700)); // rungs grow with the stage
    const gauge = (area: Box, value: number | null, before: number | null, hot: boolean, inward: 1 | -1) => {
      const shown = value === null ? null : (before ?? 0) + (value - (before ?? 0)) * part;
      const outer = inward === 1 ? area.x : area.x + area.width;
      const line = (reach: number, y: number, h: number, color: Vec3, light: number, skip = 0) =>
        box(inward === 1 ? outer + skip : outer - skip - reach, y, reach, h, color, light);
      rungs(layout.rungs).forEach((v, i) => {
        const y = area.y + area.height * (1 - v);
        const long = i % 8 === 0;
        const reach = area.width * (long ? 1 : 0.72);
        if (shown === null) {
          // Unknown: only a sparse row of dots, no level.
          if (i % 3 === 0)
            for (let k = 0; k < 4; k += 1) line(one * 1.5, y, one * 1.5, u.uSteel.value, 0.22, k * area.width * 0.24);
          return;
        }
        const lit = v <= shown + 1e-6;
        const near = clamp(1 - Math.abs(shown - v) / 0.35, 0, 1);
        const color = hot
          ? (mix3(u.uEmber.value, u.uEmberHot.value, near ** 2) as Vec3)
          : (mix3(u.uCold.value, u.uIce.value, near ** 2) as Vec3);
        if (lit) line(reach, y, one, color, 0.34 + 0.75 * near ** 2);
        else line(long ? reach : reach * 0.6, y, one, u.uStrong.value, long ? 0.5 : 0.3);
      });
      // Spine of the ladder.
      line(one, area.y, area.height, u.uStrong.value, 0.8, 0);
      if (shown !== null)
        line(area.width + 8, area.y + area.height * (1 - shown) - 0.5, 2, hot ? u.uEmberHot.value : u.uIce.value, 1.5);
    };
    gauge(layout.recovered, to[0], from[0], false, 1);
    gauge(layout.strain, to[1], from[1], true, -1);
    const usual = data?.overall.usual;
    if (usual) {
      const area = layout.strain;
      const [a, b] = [
        area.y + area.height * (1 - clamp(usual[1], 0, 1)),
        area.y + area.height * (1 - clamp(usual[0], 0, 1)),
      ];
      const x = area.x + area.width + 6;
      box(x + 6, a, one, b - a, u.uSteel.value, 1);
      box(x, a, 7, one, u.uSteel.value, 1);
      box(x, b, 7, one, u.uSteel.value, 1);
    }
    gaugeShape.dispose(); // frees the old buffers; the shape itself is used again
    gaugeShape.setAttribute('position', new three.BufferAttribute(new Float32Array(spots), 2));
    gaugeShape.setAttribute('paint', new three.BufferAttribute(new Float32Array(paint), 4));
  };

  /** The new values become the old ones. */
  const settle = () => {
    was.set(now);
    for (let i = 0; i < SLOTS; i += 1) hurt[i * 2 + 1] = hurt[i * 2]!;
  };

  let gaugeKey = '';
  const tick = (time: number) => {
    if (gone || !running) return;
    raf = requestAnimationFrame(tick);
    const step = last ? Math.min((time - last) / 1000, 0.1) : 0;
    last = time;
    if (!width || !height || (reduced && !dirty)) return;
    dirty = false;
    if (!reduced) clock += step;
    u.uTime.value = clock;

    const follow = reduced ? 1 : 1 - Math.exp(-step * 7);
    eye.yaw += (eye.yawTo - eye.yaw) * follow;
    eye.pitch += (eye.pitchTo - eye.pitch) * follow;
    eye.zoom += (eye.zoomTo - eye.zoom) * follow;
    const pose = stanceAt(reduced ? null : clock);
    u.uShift.value = pose.shift;
    u.uBreath.value = pose.breath;
    pickLight += ((picked ? 1 : 0) - pickLight) * (reduced ? 1 : 1 - Math.exp(-step * 12));
    u.uPicking.value = pickLight;

    let part = 1;
    if (sweepAt !== null) {
      const t = reduced ? 1 : clamp(((clock - sweepAt) * 1000) / SWEEP_MS, 0, 1);
      part = ease(t);
      const h = tall();
      u.uSweep.value = h + 0.8 - (h + 1.6) * (t * t * (3 - 2 * t));
      u.uSweepOn.value = reduced ? 0 : Math.min(1, Math.min(t, 1 - t) * 8);
      light();
      if (t >= 1) {
        sweepAt = null;
        settle();
        gaugeFrom = [share(data?.overall.recovered), share(data?.overall.strain)];
      }
    } else {
      u.uSweepOn.value = 0;
    }
    sweep.visible = u.uSweepOn.value > 0;

    if (data?.heart && data.heart.bpm > 0) {
      const beat = reduced ? { light: 0.6, ring: 0.7 } : beatAt(clock, data.heart.bpm);
      u.uPulse.value = beat.light;
      u.uPulseRing.value = beat.ring;
    } else {
      u.uPulse.value = 0;
    }

    place();
    const need = Math.min(wanted(), shapes.length - 1);
    if (need >= 0 && need !== level) {
      level = need;
      u.uLevel.value = need;
      [back, cover, front].forEach((mesh) => (mesh.geometry = shapes[need]!));
      core.geometry = shapes[Math.min(need, 1)]!;
      skinned.forEach((mesh) => (mesh.visible = true));
    }
    if (body && wanted() >= blobs.length) void load();
    const key = `${width}x${height}@${dpr}:${part}:${data?.overall.recovered}:${data?.overall.strain}:${data?.overall.usual}`;
    if (key !== gaugeKey) {
      gaugeKey = key;
      drawGauges(part);
    }
    core.visible = level >= 0 && data !== null;

    renderer.info.reset();
    renderer.setRenderTarget(bloom.target);
    renderer.clear();
    renderer.render(scene, camera);
    bloom.finish(dpr);
    options.onFrame?.(frame());
  };

  /** Turns the body only when the muscle is out of sight. */
  const bringIntoView = (id: RegionId) => {
    if (!head) return;
    const { view, normal } = head.anchors[id];
    const seen = [1, -1].some((s) => Math.sin(-eye.yawTo) * normal[0] * s + Math.cos(eye.yawTo) * normal[2] > 0.35);
    if (!seen) eye.yawTo = nearestTurn(eye.yawTo, TURN[view]);
  };

  const frame = (): BodyFrame => {
    const view = VIEWS.find((name) => Math.abs(nearestTurn(eye.yawTo, TURN[name]) - eye.yawTo) < 0.02) ?? null;
    if (!head || level < 0) return { pick: null, injured: [], zoom: eye.zoom, view };
    const show = (id: RegionId) => {
      const { x, y, face } = anchor(id);
      return { x, y, hidden: face < 0.05 };
    };
    const pick = picked ? show(picked) : null;
    return {
      pick: pick && { ...pick, side: pick.x < width / 2 ? -1 : 1 },
      injured: REGION_IDS.filter((id) => data?.regions[id].injured).map((id) => ({ id, ...show(id) })),
      zoom: eye.zoom,
      view,
    };
  };

  void load();
  raf = requestAnimationFrame(tick);

  return {
    update(next) {
      const before = data;
      data = next;
      dirty = true; // the usual range and the pulse are drawn from it, also when no muscle changed
      if (before && before.source.asOf === next.source.asOf && sameFacts(before, next)) return;
      // A sweep that was still running ends here, so no value is shown half old.
      if (sweepAt !== null) settle();
      gaugeFrom = [share(before?.overall.recovered), share(before?.overall.strain)];
      let warm = 0;
      REGION_IDS.forEach((id, i) => {
        const [strain, recovery] = [share(next.regions[id].strain), share(next.regions[id].recovery)];
        now.set([strain ?? 0, recovery ?? 0, strain === null ? 0 : 1, recovery === null ? 0 : 1], i * 4);
        hurt[i * 2] = next.regions[id].injured ? 1 : 0;
        warm += (strain ?? 0) / REGION_IDS.length;
      });
      u.uWarm.value = u.uEmber.value.map((c) => c * warm) as Vec3;
      sweepAt = clock;
    },
    setReducedMotion(on) {
      reduced = on;
      dirty = true;
    },
    resize(w, h, ratio) {
      if (!w || !h) return;
      width = w;
      height = h;
      const cap = Math.min(ratio, 2);
      dpr = Math.min(cap, Math.sqrt((MAX_PIXELS * 1.4) / (w * h)));
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      bloom.resize(canvas.width, canvas.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (blobs.length && wanted() >= blobs.length) void load();
      dirty = true;
    },
    pause() {
      running = false;
      cancelAnimationFrame(raf);
    },
    resume() {
      if (running || gone) return;
      running = true;
      last = 0;
      dirty = true;
      raf = requestAnimationFrame(tick);
    },
    select(asked) {
      const id = asked && REGION_IDS.includes(asked) ? asked : null;
      picked = id;
      picks.fill(0);
      if (id) {
        picks[REGION_IDS.indexOf(id)] = 1;
        bringIntoView(id);
      }
      dirty = true;
    },
    look(view) {
      eye.yawTo = nearestTurn(eye.yawTo, TURN[view]);
      eye.pitchTo = 0;
      dirty = true;
    },
    turnBy(dx, dy) {
      eye.yawTo += dx;
      eye.pitchTo = clamp(eye.pitchTo + dy, -0.12, 0.55);
      dirty = true;
    },
    zoomBy(factor) {
      eye.zoomTo = clamp(eye.zoomTo * factor, 0.8, 4);
      dirty = true;
    },
    regionAt(x, y) {
      if (!head || !body?.dots) return null;
      // The even dots on the skin are also the click map: the nearest one in front wins.
      const { count, place: spots, region, normal } = body.dots;
      const pose = { shift: u.uShift.value, breath: u.uBreath.value };
      const reach = Math.max(10, (u.uDotGap.value / dpr) * 1.6);
      let best: { id: number; score: number } | null = null;
      for (let i = 0; i < count; i += 1) {
        const [ex, ey] = [normal[i * 2]! / 32767, normal[i * 2 + 1]! / 32767];
        const nz = 1 - Math.abs(ex) - Math.abs(ey);
        const n: Vec3 =
          nz >= 0
            ? [ex, ey, nz]
            : [(1 - Math.abs(ey)) * (ex >= 0 ? 1 : -1), (1 - Math.abs(ex)) * (ey >= 0 ? 1 : -1), nz];
        if (facing(n) <= 0) continue;
        const [px, py, pz] = [0, 1, 2].map((k) => (spots[i * 4 + k]! / 32767) * head!.reach) as Vec3;
        const at = project(stand([px, py - head.ground, pz], n, pose));
        const gap = Math.hypot(at.x - x, at.y - y);
        if (gap > reach) continue;
        const score = at.depth + (gap / reach) * 0.8;
        if (!best || score < best.score) best = { id: region[i * 4]!, score };
      }
      return best && best.id < NONE_REGION ? REGION_IDS[best.id]! : null;
    },
    stats() {
      const { calls, triangles, points } = renderer.info.render;
      return {
        calls,
        triangles,
        points,
        targetBytes: bloom.bytes(),
        meshBytes,
        textureBytes: reliefBytes,
        level: ['low', 'mid', 'high'][level] ?? 'none',
        pixels: [canvas.width, canvas.height],
      };
    },
    dispose() {
      gone = true;
      running = false;
      cancelAnimationFrame(raf);
      stop.abort();
      shapesOwned.forEach((item) => item.dispose());
      owned.forEach((item) => item.dispose());
      renderer.dispose();
      const context = renderer.getContext();
      if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

const mix3 = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);

function sameFacts(a: BodyState, b: BodyState): boolean {
  return (
    a.overall.recovered === b.overall.recovered &&
    a.overall.strain === b.overall.strain &&
    REGION_IDS.every((id) => {
      const [x, y] = [a.regions[id], b.regions[id]];
      return x.strain === y.strain && x.recovery === y.recovery && Boolean(x.injured) === Boolean(y.injured);
    })
  );
}

/** Two triangles for each cell of a square from -1 to 1. */
function tiles(cells: number): Float32Array {
  const out = new Float32Array(cells * cells * 12);
  const at = (i: number) => (i / cells) * 2 - 1;
  for (let i = 0; i < cells; i += 1)
    for (let j = 0; j < cells; j += 1) {
      const [l, r, b, t] = [at(i), at(i + 1), at(j), at(j + 1)];
      out.set([l, b, r, b, r, t, l, b, r, t, l, t], (i * cells + j) * 12);
    }
  return out;
}

/** An open tube of radius 1 from y = 0 to 1, faces outward. */
function tube(sides: number): Float32Array {
  const out = new Float32Array(sides * 18);
  for (let i = 0; i < sides; i += 1) {
    const [a, b] = [(i / sides) * Math.PI * 2, ((i + 1) / sides) * Math.PI * 2];
    const [ax, az, bx, bz] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)];
    out.set([ax, 0, az, bx, 0, bz, bx, 1, bz, ax, 0, az, bx, 1, bz, ax, 1, az], i * 18);
  }
  return out;
}

/** Evenly spread numbers 0..1, the same on every run. */
function scatter(count: number): Float32Array {
  const steps = [0.8566749, 0.7338919, 0.628706, 0.5385973];
  return Float32Array.from({ length: count * 4 }, (_, i) => (0.5 + Math.floor(i / 4) * steps[i % 4]!) % 1);
}
