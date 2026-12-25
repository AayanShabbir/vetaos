import { createBloom } from './bloom';
import {
  ARC_HALF,
  arcGeometry,
  bodyGeometry,
  CHANNEL_FLOOR,
  LINE_PITCH,
  plateGeometry,
  R,
  rotorGeometry,
} from './geometry';
import {
  brightness,
  cellsFor,
  coreOf,
  layoutArcs,
  MAX_LINES,
  MAX_TOOLS,
  STAGES,
  TAU,
  type ArcSlot,
} from './layout';
import { createFacePlate, createRingPlate, PLATE_FONT, PLATE_TEXT, SCALE_TEXT_MAX } from './plates';
import {
  ARC_FRAG,
  ARC_VERT,
  BODY_FRAG,
  BODY_VERT,
  FACE_FRAG,
  FACE_VERT,
  PLATE_FRAG,
  PLATE_VERT,
  PULSE_FRAG,
  PULSE_VERT,
} from './shaders';
import type {
  Attribute,
  Disposable,
  Geometry,
  Material,
  Mesh,
  ReactorThree,
  Texture,
  Uniform,
} from './three';
import type { ReactorPulseKind, ReactorState, ReactorTool } from './types';

type Rgb = [number, number, number];
/** Linear light, from the tokens. */
export interface ReactorPalette {
  ground: Rgb;
  hot: Rgb;
  ice: Rgb;
  amber: Rgb;
  red: Rgb;
  steel: Rgb;
  gun: Rgb;
  ink: Rgb;
}

export interface Anchor {
  id: string;
  /** CSS pixels from the canvas's top left corner. */
  x: number;
  y: number;
  /** The tool's direction from the centre, on the screen. */
  angle: number;
}

export interface ReactorStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  textureBytes: number;
}

export interface ReactorSceneOptions {
  palette: ReactorPalette;
  reducedMotion?: boolean;
  /** Called after a frame in which the tools moved on the screen. */
  onAnchors?: (anchors: readonly Anchor[]) => void;
}

export interface ReactorScene {
  update(data: ReactorState): void;
  setReducedMotion(on: boolean): void;
  resize(width: number, height: number, dpr: number): void;
  pause(): void;
  resume(): void;
  dispose(): void;
  /** One real event: one light from the tool to the core. */
  pulse(toolId: string, kind: ReactorPulseKind): void;
  choose(toolId: string | null): void;
  /** Pointer place from -1 to 1 each way, or null when it left. */
  lean(to: { x: number; y: number } | null): void;
  toolAt(x: number, y: number): string | null;
  setPalette(palette: ReactorPalette): void;
  stats(): ReactorStats;
}

const CAMERA_Z = 6;
const HALF_VIEW = 1.09;
const REST = { x: -0.3, y: 0.17 } as const;
const LEAN = 0.062;
const RING_TEXELS = 512;
const MAX_PULSES = 64;
const MAX_DPR = 2;
/** Most device pixels on one side. It keeps all textures together under 60 MB. */
export const MAX_SIDE = 1640;
const PULSE_SECONDS = 1.25;
export const GLITCH_SECONDS = 0.18;
/** How long the core shows that an event has landed, and how many landings it shows at once. */
const HIT_SECONDS = 0.7;
const MAX_HITS = 4;
const TONE = { hot: 0, ice: 1, amber: 2, red: 3, steel: 4, ink: 5 } as const;
const PULSE: Record<ReactorPulseKind, { kind: number; tone: number }> = {
  event: { kind: 0, tone: TONE.ice },
  done: { kind: 1, tone: TONE.steel },
  waiting: { kind: 2, tone: TONE.amber },
  failed: { kind: 3, tone: TONE.red },
};

/** A value that moves like a heavy part: it starts slowly, and stops without bouncing. */
class Heavy {
  speed = 0;
  goal: number;
  constructor(
    public value: number,
    private readonly seconds: number,
  ) {
    this.goal = value;
  }
  step(dt: number): boolean {
    const w = 4.6 / this.seconds;
    const x = this.value - this.goal;
    const k = this.speed + w * x;
    const fade = Math.exp(-w * dt);
    this.value = this.goal + (x + k * dt) * fade;
    this.speed = (this.speed - w * k * dt) * fade;
    if (Math.abs(this.value - this.goal) < 1e-4 && Math.abs(this.speed) < 1e-3) this.snap();
    return this.value !== this.goal;
  }
  snap() {
    this.value = this.goal;
    this.speed = 0;
  }
}

interface Bar {
  tool: ReactorTool;
  slot: ArcSlot;
  from: Heavy;
  to: Heavy;
  half: Heavy;
  light: Heavy;
  broken: Heavy;
  notch: Heavy;
  lift: Heavy;
  glitch: number;
}
const MOVING = ['from', 'to', 'half', 'light', 'broken', 'notch', 'lift'] as const;

interface Pulse {
  id: string;
  kind: ReactorPulseKind;
  age: number;
}

interface Hit {
  angle: number;
  tone: number;
  age: number;
  strength: number;
}

const isBar = (tool: ReactorTool) => tool.state !== 'signed-out' && tool.state !== 'unknown';
const linesOf = (tool: ReactorTool) =>
  Number.isFinite(tool.active) ? Math.min(MAX_LINES, Math.max(0, tool.active)) : 0;
const seedOf = (id: string) =>
  [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 997, 7) / 10;

function lightOf(tool: ReactorTool): number {
  if (tool.state === 'failed') return 1.9;
  if (tool.state === 'waiting') return 1.4;
  return Number.isFinite(tool.eventsPerSecond) ? 0.5 + 2.4 * brightness(tool.eventsPerSecond) : 1;
}

export function createReactorScene(
  three: ReactorThree,
  canvas: HTMLCanvasElement,
  { palette, reducedMotion = false, onAnchors }: ReactorSceneOptions,
): ReactorScene {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!context) throw new Error('WebGL2 is not available');
  // Everything made below is freed by `free`, also when a later step fails half way.
  const owned: Disposable[] = [];
  const own = <T extends Disposable>(item: T): T => {
    owned.push(item);
    return item;
  };
  const free = () => {
    // Last made, first freed: the renderer goes last, or it would forget what it still holds.
    for (const item of owned.splice(0).reverse()) item.dispose();
    if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
  };
  try {
    return build(three, canvas, context, { palette, reducedMotion, onAnchors }, own, free);
  } catch (error) {
    free();
    throw error;
  }
}

function build(
  three: ReactorThree,
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  {
    palette,
    reducedMotion,
    onAnchors,
  }: Pick<ReactorSceneOptions, 'palette' | 'onAnchors'> & { reducedMotion: boolean },
  own: <T extends Disposable>(item: T) => T,
  free: () => void,
): ReactorScene {
  const renderer = own(new three.WebGLRenderer({ canvas, context }));
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  renderer.setPixelRatio(1);
  renderer.setClearColor(0, 0);

  const bloom = own(createBloom(three, renderer));

  // --- pictures made in code: words, and the light and shape of the tool ring by angle
  const plate = createRingPlate();
  const face = createFacePlate();
  // The words are masks, so they need one channel or two, not four.
  const sheet = (element: HTMLCanvasElement, format: unknown): Texture => {
    const texture = own(new three.CanvasTexture(element));
    texture.format = format;
    texture.minFilter = three.LinearMipmapLinearFilter;
    texture.wrapS = three.RepeatWrapping;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  };
  const plateMap = sheet(plate.element, three.RedFormat);
  const faceMap = sheet(face.element, three.RGFormat);
  const ringData = new Uint16Array(RING_TEXELS * 2 * 4);
  const ringMap = own(
    new three.DataTexture(ringData, RING_TEXELS, 2, three.RGBAFormat, three.HalfFloatType),
  );
  ringMap.minFilter = ringMap.magFilter = three.LinearFilter;
  ringMap.wrapS = three.RepeatWrapping;

  // --- values shared by every material
  const u = <T>(value: T): Uniform & { value: T } => ({ value });
  const tones = u<number[]>([]);
  const shared = {
    uRot: u<number[]>([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    uEye: u<number[]>([0, 0, CAMERA_Z]),
    uPx: u(0.003),
    uPower: u(1),
    uSteel: u<number[]>([]),
    uGun: u<number[]>([]),
    uIce: u<number[]>([]),
    uHot: u<number[]>([]),
    uCore: u(0),
    uRing: u(ringMap),
    uPulse: u<number[]>(new Array<number>(32).fill(0)),
    uPulseCol: u<number[]>(new Array<number>(24).fill(0)),
  };
  const stageValues = u<number[]>(new Array<number>(20).fill(0));
  const stageColors = u<number[]>(new Array<number>(15).fill(0));
  const uAlive = u(0);
  const uKnown = u(0);
  const uScale = u(0);
  const uText = u<number[]>([1, 1]);
  const uHit = u<number[]>(new Array<number>(MAX_HITS * 4).fill(0));
  const uHitCol = u<number[]>(new Array<number>(MAX_HITS * 3).fill(0));
  const uDim = u(1);
  const uSpin = u(0);
  const uCount = u<number[]>([1, 1, 1]);
  const uWord = u<number[]>([1, 1, 1]);

  const material = (
    vertexShader: string,
    fragmentShader: string,
    uniforms: Record<string, Uniform>,
    clear?: 'over' | 'add',
  ) =>
    own(
      new three.RawShaderMaterial({
        glslVersion: three.GLSL3,
        vertexShader,
        fragmentShader,
        uniforms,
        depthTest: true,
        depthWrite: !clear,
        ...(clear
          ? {
              transparent: true,
              blending: three.CustomBlending,
              blendEquation: three.AddEquation,
              blendSrc: three.OneFactor,
              blendDst: clear === 'add' ? three.OneFactor : three.OneMinusSrcAlphaFactor,
              blendSrcAlpha: three.ZeroFactor,
              blendDstAlpha: three.OneFactor,
            }
          : { blending: three.NoBlending }),
      }),
    );
  const bodyUniforms = {
    ...shared,
    uPlate: u(plateMap),
    uText,
    uScale,
    uAlive,
    uStage: stageValues,
    uStageCol: stageColors,
    uKnown,
    uHit,
    uHitCol,
  };

  const scene = new three.Scene();
  const machine = new three.Group();
  scene.add(machine);
  const camera = new three.PerspectiveCamera(
    (Math.atan(HALF_VIEW / CAMERA_Z) * 360) / Math.PI,
    1,
    3,
    9,
  );
  camera.position.set(0, 0, CAMERA_Z);
  const add = (geometry: Geometry, using: Material, order: number): Mesh => {
    const mesh = new three.Mesh(own(geometry), using);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    machine.add(mesh);
    return mesh;
  };
  const instances = (geometry: Geometry, count: number, sizes: Record<string, number>) => {
    const arrays: Record<string, Float32Array> = {};
    const attributes: Attribute[] = [];
    for (const [name, size] of Object.entries(sizes)) {
      arrays[name] = new Float32Array(count * size);
      const attribute = new three.InstancedBufferAttribute(arrays[name], size);
      attributes.push(attribute);
      geometry.setAttribute(name, attribute);
    }
    geometry.instanceCount = 0;
    return {
      put(index: number, name: string, ...values: number[]) {
        arrays[name]!.set(values, index * sizes[name]!);
      },
      done(shown: number, mesh: Mesh) {
        geometry.instanceCount = shown;
        mesh.visible = shown > 0;
        for (const attribute of attributes) attribute.needsUpdate = true;
      },
    };
  };

  const arcs = arcGeometry(three);
  const arcRows = instances(arcs, MAX_TOOLS * 2, { iA: 4, iB: 4, iC: 4, iD: 3 });
  const plates = plateGeometry(three, 48, true);
  const plateRows = instances(plates, MAX_TOOLS * 2 + 1, { iA: 4, iB: 4 });
  const trails = plateGeometry(three, 1, true);
  const trailRows = instances(trails, MAX_PULSES, { iA: 4, iB: 2 });

  add(bodyGeometry(three), material(BODY_VERT, BODY_FRAG, { ...bodyUniforms, uSpin: u(0) }), 1);
  add(rotorGeometry(three), material(BODY_VERT, BODY_FRAG, { ...bodyUniforms, uSpin }), 1);
  const arcMesh = add(arcs, material(ARC_VERT, ARC_FRAG, { ...shared, uTone: tones, uDim }), 0);
  const plateMesh = add(
    plates,
    material(PLATE_VERT, PLATE_FRAG, { uPx: shared.uPx, uTone: tones }, 'over'),
    2,
  );
  add(
    plateGeometry(three, 1, false),
    material(FACE_VERT, FACE_FRAG, { uFace: u(faceMap), uCount, uWord }, 'over'),
    3,
  );
  const trailMesh = add(trails, material(PULSE_VERT, PULSE_FRAG, { uTone: tones }, 'add'), 4);

  // --- state
  let data: ReactorState | null = null;
  let bars: Bar[] = [];
  let pulses: Pulse[] = [];
  let hits: Hit[] = [];
  const timers = new Set<number>();
  let chosen: string | null = null;
  let reduced = reducedMotion;
  let paused = false;
  let gone = false;
  let size = { width: 0, height: 0 };
  let request = 0;
  let last = 0;
  let anchorsMoved = true;
  let spinSpeed = 0;
  let coreHit = 0;
  let countColor: number[] = [1, 1, 1];
  let colors = palette;
  const lean = { x: new Heavy(REST.x, 0.9), y: new Heavy(REST.y, 0.9) };
  const power = new Heavy(0.6, 1.4);
  const core = new Heavy(0, 1.4);
  const dim = new Heavy(1, 0.3);
  const counters = { calls: 0, triangles: 0 };

  const paint = () => {
    const c = colors;
    tones.value = [c.hot, c.ice, c.amber, c.red, c.steel, c.ink].flat();
    shared.uSteel.value = c.steel;
    shared.uGun.value = c.gun;
    shared.uIce.value = c.ice;
    shared.uHot.value = c.hot;
    bloom.setGround(c.ground);
  };

  const scaled = (color: Rgb, by: number): number[] => color.map((value) => value * by);

  /** What only changes with the data: words, counts and goals. */
  const applyData = () => {
    if (!data) return;
    const { tools, stages, alive, source } = data;
    const { slots, scale } = layoutArcs(tools);
    const fresh = source.state === 'live' || source.state === 'sample';
    const held = source.state === 'stale' ? 0.5 : 1;
    const before = new Map(bars.map((bar) => [bar.tool.id, bar]));
    bars = slots.map((slot) => {
      const tool = tools.find((item) => item.id === slot.id)!;
      const old = before.get(slot.id);
      const bar: Bar = old ?? {
        tool,
        slot,
        from: new Heavy(slot.from, 0.9),
        to: new Heavy(slot.to, 0.9),
        half: new Heavy(ARC_HALF, 0.7),
        light: new Heavy(0, 0.6),
        broken: new Heavy(tool.state === 'failed' ? 1 : 0, 1.9),
        notch: new Heavy(tool.state === 'waiting' ? 1 : 0, 0.8),
        lift: new Heavy(0, 0.35),
        glitch: 0,
      };
      if (old && old.tool.state !== 'failed' && tool.state === 'failed')
        bar.glitch = GLITCH_SECONDS;
      bar.tool = tool;
      bar.slot = slot;
      bar.from.goal = slot.from;
      bar.to.goal = slot.to;
      bar.half.goal = ARC_HALF + (linesOf(tool) * LINE_PITCH) / 2;
      bar.light.goal = lightOf(tool) * held;
      bar.broken.goal = tool.state === 'failed' ? 1 : 0;
      bar.notch.goal = tool.state === 'waiting' ? 1 : 0;
      return bar;
    });

    uScale.value = scale;
    uAlive.value = alive ?? 0;
    uKnown.value = stages ? 1 : 0;
    const looks: [color: Rgb, light: number][] = [
      [colors.steel, 0.95],
      [colors.hot, 1.7],
      [colors.ice, 1.0],
      [colors.amber, 1.25],
      [colors.steel, 0.62],
    ];
    STAGES.forEach(({ key }, i) => {
      const { tens, units } = cellsFor(stages ? stages[key] : 0);
      stageValues.value.splice(i * 4, 4, tens, units, i, looks[i]![1] * held);
      stageColors.value.splice(i * 3, 3, ...looks[i]![0]);
    });

    const worst = coreOf(data);
    const radius = size.height / (2 * HALF_VIEW);
    face.draw(worst, radius);
    faceMap.needsUpdate = true;
    plate.draw(scale, stages, radius);
    plateMap.needsUpdate = true;
    const running = alive !== null && alive > 0;
    uWord.value =
      worst.state === 'failed'
        ? scaled(colors.red, 1.15)
        : worst.state === 'waiting'
          ? scaled(colors.amber, 1.05)
          : worst.state === 'running'
            ? scaled(colors.hot, 0.85)
            : scaled(colors.steel, 0.95);
    // The number counts what the word names, so both have one colour.
    countColor =
      worst.state === 'running' ? scaled(colors.hot, 1.15 * (fresh ? 1 : 0.75)) : uWord.value;

    power.goal = !fresh ? 0.62 : running ? 1 : 1.12;
    core.goal = running
      ? (0.98 + 0.035 * Math.min(10, alive)) * held
      : alive === null
        ? 0.05
        : 0.24;
    const rate = tools.reduce(
      (sum, tool) => sum + (Number.isFinite(tool.eventsPerSecond) ? tool.eventsPerSecond : 0),
      0,
    );
    // The inner ring turns only while runs are alive and the reading is current.
    spinSpeed = running && fresh ? 0.035 + 0.16 * brightness(rate) : 0;
    anchorsMoved = true;
  };

  /** Shape and light of the tool ring by angle, for the shadows and the light it throws on the metal around it. */
  const writeRing = () => {
    const rows = new Float32Array(RING_TEXELS * 8);
    const step = TAU / RING_TEXELS;
    const put = (
      from: number,
      to: number,
      half: number,
      drift: number,
      light: readonly number[],
    ) => {
      for (let i = Math.floor(from / step) - 1; i <= Math.ceil(to / step); i += 1) {
        const cover = Math.max(0, Math.min(to, (i + 1) * step) - Math.max(from, i * step)) / step;
        if (cover <= 0) continue;
        const k = ((i % RING_TEXELS) + RING_TEXELS) % RING_TEXELS;
        for (let c = 0; c < 3; c += 1) rows[k * 4 + c]! += light[c]! * cover;
        const shape = (RING_TEXELS + k) * 4;
        rows[shape] = half;
        rows[shape + 1] = drift;
        rows[shape + 2]! += cover;
      }
    };
    for (const bar of bars) {
      if (!isBar(bar.tool)) continue;
      const lines = linesOf(bar.tool);
      // White lines throw a colder light on the metal than they show themselves.
      const own = toneOf(bar.tool);
      const tone =
        own === colors.hot
          ? (colors.hot.map((value, c) => value * 0.5 + colors.ice[c]! * 0.5) as Rgb)
          : own;
      const light = scaled(
        tone,
        bar.light.value *
          0.72 *
          Math.min(1, 0.25 + lines / 5) *
          (bar.tool.id === chosen ? 1 : dim.value),
      );
      for (const part of partsOf(bar))
        put(part.from, part.to, bar.half.value, part.drift * 0.4, light);
    }
    // Light spreads a little past the end of a bar; its shape does not.
    const spread = [0.05, 0.1, 0.15, 0.4, 0.15, 0.1, 0.05];
    for (let i = 0; i < RING_TEXELS * 4; i += 1) {
      const c = i % 4;
      const k = (i - c) / 4;
      const value = spread.reduce(
        (sum, part, at) =>
          sum + part * rows[((k + (at - 3) * 2 + RING_TEXELS) % RING_TEXELS) * 4 + c]!,
        0,
      );
      ringData[i] = three.DataUtils.toHalfFloat(value);
      ringData[i + RING_TEXELS * 4] = three.DataUtils.toHalfFloat(rows[i + RING_TEXELS * 4]!);
    }
    ringMap.needsUpdate = true;
  };

  const toneIndex = (tool: ReactorTool) =>
    tool.state === 'failed'
      ? TONE.red
      : tool.state === 'waiting'
        ? TONE.amber
        : tool.state === 'idle'
          ? TONE.steel
          : TONE.hot;
  const toneOf = (tool: ReactorTool): Rgb =>
    tool.state === 'failed'
      ? colors.red
      : tool.state === 'waiting'
        ? colors.amber
        : tool.state === 'idle'
          ? colors.steel
          : colors.hot;

  /** A whole tool is one bar. A broken or notched one is two that meet in the middle. */
  const partsOf = (bar: Bar) => {
    const from = bar.from.value;
    const to = bar.to.value;
    const broken = bar.broken.value;
    const notch = bar.notch.value;
    if (broken < 0.002 && notch < 0.002) return [{ from, to, drift: 0, cut: 0, tooth: 0, end: 0 }];
    const middle = (from + to) / 2;
    const half = (to - from) / 2;
    const gap = broken * Math.min(half * 0.34, 0.105);
    // Short bars get a smaller notch, so there is always some bar left.
    const cut = notch * Math.min(0.052, half * R.arc * 0.45);
    const tooth = broken > 0.002 ? Math.min(0.0085, half * 0.12) : 0;
    const drift = broken * Math.min(0.044, 0.014 + half * 0.09);
    const end = broken > 0.002 ? 1 : 0;
    return [
      { from, to: middle - gap, drift, cut, tooth: -tooth, end: end * 2 },
      { from: middle + gap, to, drift: -drift * 0.8, cut, tooth, end },
    ];
  };

  const writeBars = () => {
    let row = 0;
    let flat = 0;
    for (const bar of bars) {
      const { tool } = bar;
      const middle = (bar.from.value + bar.to.value) / 2;
      const half = (bar.to.value - bar.from.value) / 2;
      const picked = tool.id === chosen;
      if (isBar(tool)) {
        // The one glitch: three hard steps in 180 ms, when the tool breaks.
        const beat =
          bar.glitch > 0 ? Math.min(2, Math.floor((bar.glitch / GLITCH_SECONDS) * 3)) : -1;
        const jump = beat < 0 ? 0 : (beat - 1) * 0.012;
        const flash = beat < 0 ? 1 : [0.25, 1.7, 0.4][beat]!;
        partsOf(bar).forEach((part, i, all) => {
          const first = i === 0;
          arcRows.put(row, 'iA', part.from + jump, part.to + jump, bar.half.value, bar.lift.value);
          arcRows.put(
            row,
            'iB',
            all.length > 1 && !first ? part.cut : 0,
            all.length > 1 && first ? part.cut : 0,
            first ? 0 : part.tooth,
            first ? part.tooth : 0,
          );
          arcRows.put(
            row,
            'iC',
            linesOf(tool),
            bar.light.value * flash,
            toneIndex(tool),
            part.drift,
          );
          arcRows.put(row, 'iD', picked ? 1 : 0, part.end, seedOf(tool.id));
          row += 1;
        });
        if (tool.state === 'waiting') {
          const mark = Math.min(0.0165, half * R.arc * 0.3) * bar.notch.value;
          const radius = R.arc + bar.half.value + 0.012;
          plateRows.put(flat, 'iA', middle, mark / radius, mark, 0.034 + bar.lift.value);
          plateRows.put(flat, 'iB', 3, TONE.amber, 1.6, radius);
          flat += 1;
        }
      } else {
        plateRows.put(
          flat,
          'iA',
          middle,
          half,
          tool.state === 'unknown' ? 0.02 : 0.04,
          CHANNEL_FLOOR + 0.03,
        );
        plateRows.put(
          flat,
          'iB',
          tool.state === 'unknown' ? 1 : 0,
          TONE.ink,
          picked ? 1.5 : 0.95 * dim.value,
          R.arc,
        );
        flat += 1;
      }
      if (picked) {
        plateRows.put(
          flat,
          'iA',
          middle,
          half + 0.012,
          Math.max(bar.half.value, 0.04) + 0.012,
          0.064,
        );
        plateRows.put(flat, 'iB', 2, TONE.ice, 1.35, R.arc);
        flat += 1;
      }
    }
    arcRows.done(row, arcMesh);
    plateRows.done(flat, plateMesh);
  };

  const writePulses = () => {
    let row = 0;
    const lights = new Array<number>(32).fill(0);
    const tints = new Array<number>(24).fill(0);
    for (const pulse of pulses) {
      const bar = bars.find((item) => item.tool.id === pulse.id);
      if (!bar) continue;
      const angle = (bar.from.value + bar.to.value) / 2;
      const start = R.arc - bar.half.value;
      const t = pulse.age / PULSE_SECONDS;
      const { kind, tone } = PULSE[pulse.kind];
      // In reduced motion the event is one still mark on its way, not a moving one.
      const eased = reduced ? 0.52 : t * t * (3 - 2 * t) * 0.6 + t * 0.4;
      const radius = start + (0.29 - start) * eased;
      const light = reduced ? 1 : Math.min(1, t / 0.1) * Math.min(1, (1 - t) / 0.04);
      const length = reduced ? 0.2 : 0.05 + 0.13 * Math.sin(Math.PI * Math.min(1, t * 1.05));
      // The trail is never longer than the way behind it.
      const trail = reduced ? length : Math.min(length, start - radius + 0.02);
      trailRows.put(row, 'iA', angle, radius, trail, light);
      trailRows.put(row, 'iB', kind, tone);
      const slot = pulses.length - 1 - row;
      if (slot < 8) {
        lights.splice(
          slot * 4,
          4,
          Math.sin(angle) * radius,
          Math.cos(angle) * radius,
          0.085,
          light,
        );
        tints.splice(
          slot * 3,
          3,
          ...[colors.hot, colors.ice, colors.amber, colors.red, colors.steel][tone]!,
        );
      }
      row += 1;
    }
    shared.uPulse.value = lights;
    shared.uPulseCol.value = tints;
    trailRows.done(row, trailMesh);
  };

  /** The core takes an event in. In a rush each one counts for less, so the core swells and never flickers. */
  const land = ({ id, kind }: Pulse) => {
    const bar = bars.find((item) => item.tool.id === id);
    if (!bar) return;
    const busy = hits.reduce((sum, hit) => sum + hit.strength * (1 - hit.age), 0);
    const strength = 1 / (1 + busy);
    const angle = (bar.from.value + bar.to.value) / 2;
    hits = [...hits, { angle, tone: PULSE[kind].tone, age: 0, strength }].slice(-MAX_HITS);
    coreHit += (1 - coreHit) * 0.6 * strength;
  };
  const writeHits = () => {
    const rows = new Array<number>(MAX_HITS * 4).fill(0);
    const tints = new Array<number>(MAX_HITS * 3).fill(0);
    hits.forEach((hit, i) => {
      rows.splice(i * 4, 4, hit.angle, hit.age, hit.strength, 0);
      tints.splice(i * 3, 3, ...tones.value.slice(hit.tone * 3, hit.tone * 3 + 3));
    });
    uHit.value = rows;
    uHitCol.value = tints;
    uCount.value = countColor.map((value) => value * (1 + coreHit * 0.22));
  };

  /** Moves everything one step. True while something is still moving. */
  const advance = (dt: number): boolean => {
    let moving = false;
    let ringMoved = false;
    const all = bars.flatMap((bar) => MOVING.map((name) => bar[name]));
    for (const bar of bars) bar.lift.goal = bar.tool.id === chosen ? 0.026 : 0;
    dim.goal = chosen ? 0.5 : 1;
    for (const item of [...all, dim]) {
      if (reduced) item.snap();
      else if (item.step(dt)) ringMoved = true;
    }
    for (const bar of bars) {
      if (bar.glitch <= 0) continue;
      bar.glitch = reduced ? 0 : Math.max(0, bar.glitch - dt);
      moving = true;
    }
    for (const item of [power, core]) {
      if (reduced) item.snap();
      else if (item.step(dt)) moving = true;
    }
    for (const axis of [lean.x, lean.y]) {
      if (axis.value === axis.goal) continue;
      if (axis.step(dt)) moving = true;
      anchorsMoved = true;
    }
    if (pulses.length && !reduced) {
      moving = true;
      const alive: Pulse[] = [];
      for (const pulse of pulses) {
        pulse.age += dt;
        if (pulse.age < PULSE_SECONDS) alive.push(pulse);
        else land(pulse);
      }
      pulses = alive;
    }
    for (const hit of hits) hit.age += dt / HIT_SECONDS;
    hits = hits.filter((hit) => hit.age < 1);
    coreHit = coreHit > 0.004 ? coreHit * Math.exp(-dt / 0.28) : 0;
    if (coreHit > 0 || hits.length) moving = true;
    if (spinSpeed > 0 && !reduced) {
      uSpin.value = (uSpin.value + spinSpeed * dt) % TAU;
      moving = true;
    }
    shared.uPower.value = power.value;
    shared.uCore.value = core.value * (1 + coreHit * 0.6);
    uDim.value = dim.value;
    if (ringMoved) anchorsMoved = true;
    return moving || ringMoved;
  };

  /** Turns the machine, and gives the shaders the same turn as numbers. */
  const pose = () => {
    const ax = lean.x.value;
    const ay = lean.y.value;
    machine.rotation.set(ax, ay, 0);
    const [cx, sx, cy, sy] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay)];
    // Column by column: Rx · Ry.
    const m = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
    shared.uRot.value = m;
    shared.uEye.value = [m[2]! * CAMERA_Z, m[5]! * CAMERA_Z, m[8]! * CAMERA_Z];
  };

  const toScreen = (angle: number, radius: number, z: number) => {
    const m = shared.uRot.value;
    const p = [Math.sin(angle) * radius, Math.cos(angle) * radius, z];
    const at = (row: number) => m[row]! * p[0]! + m[row + 3]! * p[1]! + m[row + 6]! * p[2]!;
    const k = (CAMERA_Z / (CAMERA_Z - at(2)) / HALF_VIEW) * (size.height / 2);
    return { x: size.width / 2 + at(0) * k, y: size.height / 2 - at(1) * k };
  };

  const frame = (time: number) => {
    request = 0;
    if (gone || paused || !data || !size.width) return;
    const dt = last ? Math.min(0.1, Math.max(0, (time - last) / 1000)) : 0;
    const moving = advance(dt);
    last = moving ? time : 0;
    pose();
    writeBars();
    writeRing();
    writePulses();
    writeHits();
    renderer.info.reset();
    bloom.render(scene, camera);
    counters.calls = renderer.info.render.calls;
    counters.triangles = renderer.info.render.triangles;
    if (anchorsMoved && onAnchors) {
      anchorsMoved = false;
      onAnchors(
        bars.map((bar) => {
          const middle = (bar.from.value + bar.to.value) / 2;
          return { id: bar.tool.id, angle: middle, ...toScreen(middle, 1, 0.05) };
        }),
      );
    }
    if (moving) kick();
  };
  /** In reduced motion an event is two still frames: one with its mark, and one without it. */
  const holdStill = (pulse: Pulse) => {
    const timer = window.setTimeout(
      () => {
        timers.delete(timer);
        pulses = pulses.filter((item) => item !== pulse);
        kick();
      },
      (PULSE_SECONDS - pulse.age) * 1000,
    );
    timers.add(timer);
  };
  const kick = () => {
    if (!request && !paused && !gone) request = requestAnimationFrame(frame);
  };

  paint();
  // The first drawing may use a fallback font. Draw the words again when the real one is there.
  document.fonts
    ?.load(`500 32px ${PLATE_FONT}`)
    .then(() => document.fonts.load(`400 32px ${PLATE_FONT}`))
    .then(() => {
      if (gone) return;
      applyData();
      kick();
    })
    .catch(() => undefined);

  return {
    update(next) {
      const first = data === null;
      data = next;
      applyData();
      if (first)
        for (const bar of bars) for (const name of MOVING) if (name !== 'light') bar[name].snap();
      kick();
    },
    setReducedMotion(on) {
      if (on === reduced) return;
      reduced = on;
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      if (on) {
        // Events on their way stop where a still event stands, and leave on time.
        pulses.forEach(holdStill);
        hits = [];
        coreHit = 0;
        lean.x.goal = REST.x;
        lean.y.goal = REST.y;
        lean.x.snap();
        lean.y.snap();
        anchorsMoved = true;
      }
      kick();
    },
    resize(width, height, dpr) {
      const ratio = Math.min(MAX_DPR, Math.max(1, dpr), MAX_SIDE / Math.max(width, height));
      size = { width, height };
      applyData();
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      renderer.setSize(w, h, false);
      bloom.setSize(w, h);
      shared.uPx.value = (2 * HALF_VIEW) / h;
      const radius = height / (2 * HALF_VIEW);
      uText.value = [SCALE_TEXT_MAX, PLATE_TEXT].map((letter) => (letter * radius >= 12 ? 1 : 0));
      anchorsMoved = true;
      kick();
    },
    pause() {
      paused = true;
      cancelAnimationFrame(request);
      request = 0;
      last = 0;
    },
    resume() {
      paused = false;
      kick();
    },
    pulse(id, kind) {
      if (!bars.some((bar) => bar.tool.id === id)) return;
      // A hidden machine does not save up events and then show old ones as new.
      if (paused) return;
      const pulse: Pulse = { id, kind, age: 0 };
      pulses.push(pulse);
      if (pulses.length > MAX_PULSES) pulses.shift();
      if (reduced) holdStill(pulse);
      kick();
    },
    choose(id) {
      if (id === chosen) return;
      chosen = id;
      kick();
    },
    lean(to) {
      if (reduced) return;
      lean.x.goal = REST.x - (to ? to.y : 0) * LEAN;
      lean.y.goal = REST.y + (to ? to.x : 0) * LEAN;
      kick();
    },
    toolAt(x, y) {
      if (!size.width) return null;
      const m = shared.uRot.value;
      const k = HALF_VIEW / (size.height / 2);
      const ray = [(x - size.width / 2) * k, (size.height / 2 - y) * k, -CAMERA_Z];
      const local = (v: readonly number[], column: number) =>
        m[column * 3]! * v[0]! + m[column * 3 + 1]! * v[1]! + m[column * 3 + 2]! * v[2]!;
      const eye = shared.uEye.value;
      const t = (0.02 - eye[2]!) / local(ray, 2);
      const px = eye[0]! + local(ray, 0) * t;
      const py = eye[1]! + local(ray, 1) * t;
      const r = Math.hypot(px, py);
      if (r < R.arcInner - 0.02 || r > 1.02) return null;
      const angle = (Math.atan2(px, py) + TAU) % TAU;
      return (
        bars.find((bar) => angle >= bar.slot.from - 0.01 && angle <= bar.slot.to + 0.01)?.tool.id ??
        null
      );
    },
    setPalette(next) {
      colors = next;
      paint();
      applyData();
      kick();
    },
    stats: () => ({
      ...counters,
      ...renderer.info.memory,
      programs: renderer.info.programs?.length ?? 0,
      textureBytes:
        bloom.bytes() +
        Math.round(
          (plate.element.width * plate.element.height +
            face.element.width * face.element.height * 2) *
            1.333,
        ) +
        ringData.byteLength,
    }),
    dispose() {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(request);
      for (const timer of timers) window.clearTimeout(timer);
      free();
    },
  };
}
