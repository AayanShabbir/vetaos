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
import { bodyLayout } from './bodyLayout';
import { stanceAt, stand, type Vec3 } from './bodyMotion';
import { BODY_COLORS, linear } from './bodyPalette';
import { fetchRelief } from './bodyRelief';
import * as shaders from './bodyShaders';
import { share } from './bodyFacts';
import { REGION_IDS, type BodyState, type BodyView, type RegionId } from './bodyTypes';
import type { Disposable, Geometry, ThreeLike } from './threeLike';

const FOV = 19;
const SLOTS = NONE_REGION + 1;
const MAX_PIXELS = 3440 * 1440;
/** New values come in from the head down. */
const SWEEP_MS = 700;
const TURN = { front: 0, side: -Math.PI / 2, back: Math.PI } as const;
const VIEWS = ['front', 'side', 'back'] as const;
const TILT = 0.075;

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
    antialias: true,
    alpha: true, // the panel behind it is the ground
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
  });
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
    tRelief: { value: null as unknown },
    uChart: { value: new Float32Array(12) },
    uReliefSize: { value: [1, 1, 1] as Vec3 },
    uReliefOn: { value: 0 },
    uPicking: { value: 0 },
    uPixel: { value: 1 },
    uSweep: { value: -1 },
    uRest: { value: linear(BODY_COLORS.resting) },
    uFull: { value: linear(BODY_COLORS.full) },
    uEmber: { value: linear(BODY_COLORS.ember) },
    uRed: { value: linear(BODY_COLORS.red) },
    uLine: { value: linear(BODY_COLORS.line) },
  };
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(FOV, 1, 1, 400);
  const figure = new three.Mesh(
    own(new three.BufferGeometry()),
    own(
      new three.RawShaderMaterial({
        glslVersion: three.GLSL3,
        vertexShader: shaders.BODY_VERT,
        fragmentShader: shaders.BODY_FRAG,
        uniforms: u,
      }),
    ),
  );
  figure.frustumCulled = false;
  figure.visible = false;
  scene.add(figure);

  let head: BodyHead | null = null;
  let body: DecodedBody | null = null;
  let shapes: Geometry[] = [];
  let shapesOwned: Disposable[] = [];
  let meshBytes = 0;
  let reliefBytes = 0;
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
  /** Device pixels between two points of the click map. */
  let dotGap = 8;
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
    shapesOwned = shapes;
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
    camera.position.set(
      Math.sin(-eye.yaw) * Math.cos(pitch) * distance,
      y + Math.sin(pitch) * distance,
      Math.cos(eye.yaw) * Math.cos(pitch) * distance,
    );
    camera.lookAt(0, y, 0);
    camera.updateMatrixWorld();
    const unit = (height * dpr) / (2 * half * distance); // device pixels for one dm
    dotGap = unit * 0.165;
    u.uPixel.value = dpr * clamp(unit / dpr / 68, 0.85, 1.5);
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

  /** The new values become the old ones. */
  const settle = () => {
    was.set(now);
    for (let i = 0; i < SLOTS; i += 1) hurt[i * 2 + 1] = hurt[i * 2]!;
  };

  const tick = (time: number) => {
    if (gone || !running) return;
    raf = requestAnimationFrame(tick);
    const step = last ? Math.min((time - last) / 1000, 0.1) : 0;
    last = time;
    if (!width || !height || (reduced && !dirty)) return;
    dirty = false;
    if (!reduced) clock += step;

    const follow = reduced ? 1 : 1 - Math.exp(-step * 7);
    eye.yaw += (eye.yawTo - eye.yaw) * follow;
    eye.pitch += (eye.pitchTo - eye.pitch) * follow;
    eye.zoom += (eye.zoomTo - eye.zoom) * follow;
    const pose = stanceAt(reduced ? null : clock);
    u.uShift.value = pose.shift;
    u.uBreath.value = pose.breath;
    pickLight += ((picked ? 1 : 0) - pickLight) * (reduced ? 1 : 1 - Math.exp(-step * 12));
    u.uPicking.value = pickLight;

    if (sweepAt !== null) {
      const t = reduced ? 1 : clamp(((clock - sweepAt) * 1000) / SWEEP_MS, 0, 1);
      const h = tall();
      u.uSweep.value = h + 0.8 - (h + 1.6) * (t * t * (3 - 2 * t));
      if (t >= 1) {
        sweepAt = null;
        settle();
      }
    }

    place();
    const need = Math.min(wanted(), shapes.length - 1);
    if (need >= 0 && need !== level) {
      level = need;
      figure.geometry = shapes[need]!;
      figure.visible = true;
    }
    if (body && wanted() >= blobs.length) void load();
    renderer.render(scene, camera);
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
      REGION_IDS.forEach((id, i) => {
        const [strain, recovery] = [share(next.regions[id].strain), share(next.regions[id].recovery)];
        now.set([strain ?? 0, recovery ?? 0, strain === null ? 0 : 1, recovery === null ? 0 : 1], i * 4);
        hurt[i * 2] = next.regions[id].injured ? 1 : 0;
      });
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
      const reach = Math.max(10, (dotGap / dpr) * 1.6);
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
        targetBytes: canvas.width * canvas.height * 8 * 4, // colour and depth, four samples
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
