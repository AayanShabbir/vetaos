import { plain } from '../../look/look';
import { seeded, type Level, type VetaBits } from './bits';
import { growFibres, growHair } from './hair';
import {
  approach,
  blinkCurve,
  heardLevel,
  MAX_STREAMS,
  mouthFor,
  nextBlink,
  nextSaccade,
  poseFor,
  RING_GAP,
  SHAPE_NAMES,
  streamsFor,
  swing,
  TICK_DEG,
  trafficFor,
  MODULES,
  type Pose,
  type VetaData,
} from './model';
import * as glsl from './shaders';
import type { Camera, Disposable, Geometry, MeshLike, Target, ThreeLike, Uniforms } from './three';

export interface VetaPalette {
  ground: string;
  steel: string;
  gun: string;
  key: string;
  ice: string;
  hot: string;
  red: string;
}

export interface VetaSceneOptions {
  bits: VetaBits;
  palette: VetaPalette;
  /** Told once, when the first full frame is on screen. */
  onFrame?: () => void;
}

export interface VetaSceneData extends VetaData {
  /** Pointer relative to her face, -1..1 on both axes, or null when it is away. */
  pointer?: { x: number; y: number } | null;
}

export interface VetaStats {
  level: Level;
  drawCalls: number;
  triangles: number;
  bits: number;
  strands: number;
  gpuBytes: number;
}

export interface VetaScene {
  update: (data: VetaSceneData) => void;
  setReducedMotion: (on: boolean) => void;
  resize: (w: number, h: number, dpr: number) => void;
  pause: () => void;
  resume: () => void;
  dispose: () => void;
  /** Null until a frame was drawn: before that nothing is measured. */
  stats: () => VetaStats | null;
}

/** Units: her head is about 2 high. The frame shows this much height, or this much width when it is narrow. */
const FRAME = {
  full: { height: 3.86, width: 3.05, top: 1.99, ring: { y: 0.42, radius: 1.44 } },
  // A dock, or a very low page: closer to her face, the ring drawn in around her.
  dock: { height: 3.24, width: 2.66, top: 1.76, ring: { y: 0.45, radius: 1.27 } },
  // A low page: nearly as close, with room for the slope of her shoulders.
  wide: { height: 3.52, width: 3.05, top: 1.79, ring: { y: 0.45, radius: 1.27 } },
} as const;
const FOV = 20;
const RING_Z = -0.62;
/** A box up to this many CSS pixels wide is a dock. A picture up to this many real pixels high gets the dock's bits. */
const DOCK_SIDE = 520;
/** Which frame a page of this height in CSS pixels gets. Between two of them it glides, so she never jumps in size. */
const PAGE_FRAMES = [
  [300, FRAME.dock],
  [520, FRAME.wide],
  [640, FRAME.wide],
  [760, FRAME.full],
] as const;
/** The dock may take 20 MB on the GPU. A little is kept free for what three.js makes for itself. */
const DOCK_BYTES = 19_500_000;
/** About one 3440x1440 screen. A larger one is drawn at this size and scaled up. */
const MAX_PIXELS = 5_200_000;
const TRACE = 64;
const ORBIT = 640;
const STREAM_BITS = 110;
const BLEND_MS = 450;
const DEG = Math.PI / 180;

const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Three faces of a cube. The shader turns them to the camera, so half of every cube is never drawn. */
function cubeCorner(three: ThreeLike): Geometry {
  const corner = new Float32Array(36);
  const index = new Uint16Array(18);
  for (let face = 0; face < 3; face += 1) {
    [0, 0, 1, 0, 1, 1, 0, 1].forEach((v, i) => (corner[face * 12 + (i >> 1) * 3 + (i & 1)] = v));
    for (let i = 0; i < 4; i += 1) corner[face * 12 + i * 3 + 2] = face;
    index.set([0, 1, 2, 0, 2, 3].map((i) => i + face * 4), face * 6);
  }
  const geometry = new three.InstancedBufferGeometry();
  geometry.setAttribute('aCorner', new three.BufferAttribute(corner, 3));
  geometry.setIndex(new three.BufferAttribute(index, 1));
  return geometry;
}

/** Blend shapes as a texture: 2048 wide, one block of rows for each shape, one byte for each axis. */
function morphTexture(three: ThreeLike, morphs: Float32Array[], count: number) {
  const rows = Math.ceil(count / 2048);
  const data = new Uint8Array(2048 * rows * morphs.length * 4).fill(128);
  const scale = morphs.map((morph, m) => {
    const most = morph.reduce((top, v) => Math.max(top, Math.abs(v)), 1e-6) / 127;
    const base = 2048 * rows * m * 4;
    for (let i = 0; i < count; i += 1) for (let c = 0; c < 3; c += 1) data[base + i * 4 + c] = Math.round(morph[i * 3 + c]! / most) + 128;
    return most;
  });
  const texture = new three.DataTexture(data, 2048, rows * morphs.length, three.RGBAFormat, three.UnsignedByteType);
  texture.needsUpdate = true;
  return { texture, rows, scale: new Float32Array(scale), bytes: data.byteLength };
}

function ringGeometry(three: ThreeLike): { geometry: Geometry; bytes: number } {
  const ring: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  /** A band from angle a to b (degrees), r from its middle line, z toward the viewer. */
  const band = (a: number, b: number, r0: number, r1: number, z0: number, z1: number, kind: number, id: number, steps: number) => {
    const base = ring.length / 4;
    for (let i = 0; i <= steps; i += 1) {
      const angle = lerp(a, b, i / steps) * DEG;
      ring.push(angle, r0, z0, -1, angle, r1, z1, 1);
      part.push(kind, id, (i / steps) * 2 - 1, kind, id, (i / steps) * 2 - 1);
      if (i < steps) {
        const v = base + i * 2;
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
  };
  const from = RING_GAP[1];
  const to = RING_GAP[0] + 360;
  band(from, to, -0.011, 0.011, 0, 0, 0, 0, 420);
  band(from, to, 0.011, 0.011, 0, -0.035, 0, 0, 420);
  band(from, to, -0.011, -0.011, 0, -0.035, 0, 0, 420);
  TICK_DEG.forEach((deg, i) => {
    const half = 0.42;
    band(deg - half, deg + half, -0.062, 0.062, 0.012, 0.012, 1, i, 1);
    band(deg - half, deg - half + 0.001, -0.062, 0.062, 0.012, -0.03, 1, i, 1);
  });
  // The alert line rides just outside the ring, over her right shoulder side of the break.
  band(28, 92, 0.050, 0.062, 0.01, 0.01, 2, 0, 64);
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('aRing', new three.BufferAttribute(new Float32Array(ring), 4));
  geometry.setAttribute('aPart', new three.BufferAttribute(new Float32Array(part), 3));
  geometry.setIndex(new three.BufferAttribute(new Uint16Array(index), 1));
  return { geometry, bytes: (ring.length + part.length) * 4 + index.length * 2 };
}

/** Two balls in one mesh. */
function eyeGeometry(three: ThreeLike, bits: VetaBits): Geometry {
  const [w, h] = [40, 28];
  const position: number[] = [];
  const eye: number[] = [];
  const index: number[] = [];
  bits.eyes.forEach((e, n) => {
    const base = n * (w + 1) * (h + 1);
    for (let j = 0; j <= h; j += 1) {
      for (let i = 0; i <= w; i += 1) {
        const [a, b] = [(i / w) * Math.PI * 2, (j / h) * Math.PI];
        position.push(Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a));
        eye.push(e.x, e.y, e.z, e.r);
        if (i < w && j < h) {
          const v = base + j * (w + 1) + i;
          index.push(v, v + w + 1, v + 1, v + 1, v + w + 1, v + w + 2);
        }
      }
    }
  });
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('aEye', new three.BufferAttribute(new Float32Array(eye), 4));
  geometry.setIndex(new three.BufferAttribute(new Uint16Array(index), 1));
  return geometry;
}

export function createVetaScene(three: ThreeLike, canvas: HTMLCanvasElement, options: VetaSceneOptions): VetaScene {
  const { bits, palette } = options;
  const owned: Disposable[] = [];
  const own = <T extends Disposable>(item: T): T => {
    owned.push(item);
    return item;
  };
  /** Bytes of the buffers and textures that were handed over since the last call. */
  let counted = 0;
  const takeCount = () => {
    const bytes = counted;
    counted = 0;
    return bytes;
  };
  const attribute = (array: Float32Array | Uint8Array | Int8Array, size: number, normalized = false, instanced = false) => {
    counted += array.byteLength;
    return new three[instanced ? 'InstancedBufferAttribute' : 'BufferAttribute'](array, size, normalized);
  };
  const indexed = (geometry: Geometry, index: Uint16Array | Uint32Array) => {
    counted += index.byteLength;
    geometry.setIndex(new three.BufferAttribute(index, 1));
    return geometry;
  };
  const morphing = (morphs: Float32Array[], count: number) => {
    const made = morphTexture(three, morphs, count);
    counted += made.bytes;
    return made;
  };

  const renderer = new three.WebGLRenderer({
    canvas,
    antialias: false,
    depth: false,
    stencil: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  renderer.setPixelRatio(1);

  const color = (css: string, gain = 1) => {
    const c = new three.Color(css);
    return new three.Vector3(c.r * gain, c.g * gain, c.b * gain);
  };
  /** Token colours are bluish; under a bluish light they would add up to a blue woman. Metal keeps a third of it. */
  const metal = (css: string, keep: number, gain = 1) => {
    const c = new three.Color(css);
    const grey = c.r * 0.25 + c.g * 0.65 + c.b * 0.1;
    return new three.Vector3(lerp(grey, c.r, keep) * gain, lerp(grey, c.g, keep) * gain, lerp(grey, c.b, keep) * gain);
  };
  const eyes = bits.eyes.map((e) => new three.Vector3(e.x, e.y, e.z)) as [unknown, unknown];
  const shape = new Float32Array(SHAPE_NAMES.length);
  const trace = new Float32Array(TRACE);
  const ticks = new Float32Array(TICK_DEG.length);
  const streamOn = new Float32Array(MAX_STREAMS);
  const goals = Array.from({ length: MAX_STREAMS }, () => new three.Vector3());
  const ringSize: { y: number; radius: number } = { ...FRAME.full.ring };
  const ringAt = (deg: number) =>
    [Math.cos(deg * DEG) * ringSize.radius, ringSize.y + Math.sin(deg * DEG) * ringSize.radius, RING_Z] as const;

  /** One object, shared by every material: a value is set once and is right everywhere. */
  const u = {
    uHead: { value: new Float32Array(9) },
    uShift: { value: new three.Vector3() },
    uBreath: { value: 0 },
    uOpen: { value: 0 },
    uShape: { value: shape },
    uKeyColor: { value: metal(palette.key, 0.7, 1.15) },
    uSteel: { value: metal(palette.steel, 0.2, 1.05) },
    uGun: { value: metal(palette.gun, 0.4) },
    uIce: { value: color(palette.ice) },
    uHot: { value: color(palette.hot) },
    uRed: { value: color(palette.red) },
    uPower: { value: 1 },
    uOff: { value: 0 },
    uHard: { value: 0 },
    uCell: { value: 0.0115 },
    uFlow: { value: 0 },
    uFall: { value: 0 },
    uFloor: { value: -1.87 },
    uDrift: { value: 0 },
    uSwing: { value: [0, 0] },
    uClosed: { value: 0 },
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uEyes: { value: 0 },
    uEyeL: { value: eyes[0] },
    uEyeR: { value: eyes[1] },
    uGaze: { value: new three.Vector3(0, 0, 1) },
    uAperture: { value: 0.4 },
    uLid: { value: 0 },
    uSizeStep: { value: bits.sizeStep },
    uPixel: { value: 0.001 },
    uRing: { value: new three.Vector3(0, ringSize.y, RING_Z) },
    uRadius: { value: ringSize.radius },
    uTrace: { value: trace },
    uListen: { value: 0 },
    uTick: { value: ticks },
    uAlert: { value: 0 },
    uOrbit: { value: ORBIT },
    uStream: { value: streamOn },
    uGoal: { value: goals },
  };

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(FOV, 1, 4, 24);
  const add = (geometry: Geometry, vert: string, frag: string, extra: Uniforms = {}, more: Record<string, unknown> = {}): MeshLike => {
    const material = own(
      new three.RawShaderMaterial({
        glslVersion: three.GLSL3,
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: { ...u, ...extra },
        side: three.DoubleSide,
        blending: three.NoBlending,
        ...more,
      }),
    );
    const mesh = new three.Mesh(own(geometry), material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  // The solid under the bits.
  {
    const { solid } = bits;
    const morph = morphing(solid.morphs, solid.count);
    own(morph.texture);
    const normal = new Int8Array(solid.count * 4);
    for (let i = 0; i < solid.count * 3; i += 1) normal[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(solid.normal[i]! * 127);
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', attribute(solid.position, 3));
    geometry.setAttribute('aNrm', attribute(normal, 4, true));
    geometry.setAttribute('aLight', attribute(solid.light, 4, true));
    indexed(geometry, solid.count < 65536 ? new Uint16Array(solid.index) : solid.index);
    add(geometry, glsl.SOLID_VERT, glsl.SOLID_FRAG, {
      uMorph: { value: morph.texture },
      uRows: { value: morph.rows },
      uScale: { value: morph.scale },
    });
  }

  // What depends on the size she is drawn at: the bits, the hair, brows and lashes. Filled by `drawAs`.
  const cloudMorph = { uMorph: { value: null }, uRows: { value: 1 }, uScale: { value: new Float32Array(SHAPE_NAMES.length) } } as Uniforms;
  const cloud = add(cubeCorner(three), glsl.BITS_VERT, glsl.BITS_FRAG, cloudMorph);
  add(eyeGeometry(three, bits), glsl.EYE_VERT, glsl.EYE_FRAG);
  // How many of the samples a strand covers comes from alpha, so roots and tips are soft. No sorting needed.
  const hair = add(new three.BufferGeometry(), glsl.HAIR_VERT, glsl.HAIR_FRAG, {}, { alphaToCoverage: true });
  const fibres = add(new three.BufferGeometry(), glsl.FIBRE_VERT, glsl.FIBRE_FRAG, cloudMorph, {
    transparent: true,
    blending: three.NormalBlending,
    depthWrite: false,
  });
  let level: { name: Level; bytes: number; bits: number; strands: number; items: Disposable[] } | null = null;
  const drawAs = (name: Level) => {
    if (level?.name === name) return;
    level?.items.forEach((item) => item.dispose());
    takeCount();
    const set = bits.set(name);
    const morph = morphing(set.morphs, set.count);
    cloudMorph.uMorph!.value = morph.texture;
    cloudMorph.uRows!.value = morph.rows;
    cloudMorph.uScale!.value = morph.scale;

    cloud.geometry = cubeCorner(three);
    cloud.geometry.setAttribute('aPos', attribute(set.position, 3, false, true));
    cloud.geometry.setAttribute('aNrm', attribute(set.normal, 4, true, true));
    cloud.geometry.setAttribute('aData', attribute(set.data, 4, false, true));
    cloud.geometry.instanceCount = set.count;

    const grown = growHair(bits.guides, name);
    hair.geometry = new three.BufferGeometry();
    hair.geometry.setAttribute('position', attribute(grown.position, 3));
    hair.geometry.setAttribute('aTangent', attribute(grown.tangent, 4, true));
    hair.geometry.setAttribute('aPack', attribute(grown.strand, 4, true));
    indexed(hair.geometry, grown.index);

    const fine = growFibres(set, bits.eyes, name);
    fibres.geometry = new three.BufferGeometry();
    fibres.geometry.setAttribute('aRoot', attribute(fine.root, 3));
    fibres.geometry.setAttribute('aGrowth', attribute(fine.grow, 4, true));
    fibres.geometry.setAttribute('aStrand', attribute(fine.strand, 4, true));
    fibres.geometry.setAttribute('aBit', attribute(fine.bit, 1));
    indexed(fibres.geometry, fine.index);

    level = {
      name,
      bytes: takeCount(),
      bits: set.count + ORBIT + MAX_STREAMS * STREAM_BITS,
      strands: grown.strands + fine.strands,
      items: [morph.texture, cloud.geometry, hair.geometry, fibres.geometry],
    };
  };

  const ring = ringGeometry(three);
  counted += ring.bytes;
  const halo = add(ring.geometry, glsl.RING_VERT, glsl.RING_FRAG);
  if (plain) halo.visible = false;

  const mind = cubeCorner(three);
  mind.instanceCount = ORBIT + MAX_STREAMS * STREAM_BITS;
  const mindMesh = add(mind, glsl.MIND_VERT, glsl.MIND_FRAG);

  // Screen passes: the picture, four levels of bloom, the final mix.
  const screen = new three.BufferGeometry();
  screen.setAttribute('position', new three.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  own(screen);
  const screenMesh = (fragment: string, uniforms: Uniforms, blending: unknown = three.NoBlending) => {
    const material = own(
      new three.RawShaderMaterial({
        glslVersion: three.GLSL3,
        vertexShader: glsl.SCREEN_VERT,
        fragmentShader: fragment,
        uniforms,
        blending,
        depthTest: false,
        depthWrite: false,
        transparent: blending === three.AdditiveBlending,
      }),
    );
    const mesh = new three.Mesh(screen, material);
    mesh.frustumCulled = false;
    return mesh;
  };
  const pass = (fragment: string, uniforms: Uniforms, blending?: unknown) => {
    const stage = new three.Scene();
    stage.add(screenMesh(fragment, uniforms, blending));
    return { stage, uniforms };
  };
  const fixedBytes = takeCount();
  // Three small floats in 4 bytes. Where a driver cannot draw into them, half floats in 8.
  const gl = renderer.getContext();
  const small = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const texel = small ? 4 : 8;
  const linear = {
    type: small ? three.UnsignedInt101111Type : three.HalfFloatType,
    format: small ? three.RGBFormat : three.RGBAFormat,
    minFilter: three.LinearFilter,
    magFilter: three.LinearFilter,
    generateMipmaps: false,
  };
  const picture = own(new three.WebGLRenderTarget(4, 4, { ...linear, samples: 4, depthBuffer: true }));
  const levels: Target[] = [0, 1, 2, 3, 4].map(() => own(new three.WebGLRenderTarget(4, 4, { ...linear, depthBuffer: false })));
  const down = pass(glsl.DOWN_FRAG, { uSource: { value: null }, uTexel: { value: [1, 1] }, uCut: { value: 0 } });
  const up = pass(
    glsl.UP_FRAG,
    { uSource: { value: null }, uTexel: { value: [1, 1] }, uGain: { value: 1 } },
    three.AdditiveBlending,
  );
  const final = pass(glsl.FINAL_FRAG, { uSource: { value: picture.texture }, uBloom: { value: levels[0]!.texture }, uGlow: { value: 0.5 } });
  const air = {
    uGround: { value: color(palette.ground) },
    uHaze: { value: color(palette.gun, 0.115) },
    uCentre: { value: [0.5, 0.6] },
    uAspect: { value: 1 },
    uBreadth: { value: 1 },
  };
  // Part of her scene, drawn first: a second render into the picture would resolve all its samples twice.
  const back = screenMesh(glsl.BACK_FRAG, air);
  back.renderOrder = -1;
  scene.add(back);

  // ------------------------------------------------------------ state
  let data: VetaSceneData = { state: 'offline' };
  let reduced = false;
  let paused = false;
  let gone = false;
  let shown = false;
  let raf = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let clock = 0;
  const now: Pose = poseFor('offline');
  const mouth = { open: 0, wide: 0, round: 0 };
  const gaze = { x: 0.1, y: 0, toX: 0.1, toY: 0, next: 0 };
  const jump = { x: 0, y: 0, toX: 0, toY: 0, next: 0 };
  const strand = { x: { at: 0, speed: 0 }, z: { at: 0, speed: 0 } };
  const follow = { x: 0, y: 0 };
  const random = seeded(Math.floor(Math.random() * 2 ** 31));
  let blinkAt = 1.4;
  let traceClock = 0;
  let heard = 0;
  let traffic = 0;
  let lastKey = '';
  let targetBytes = 0;
  let drawn: { drawCalls: number; triangles: number } | null = null;

  const setHead = (yaw: number, pitch: number, roll: number) => {
    const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
    // Column-major R = Ry * Rx * Rz.
    u.uHead.value.set([
      cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz,
      -cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz,
      sy * cx, -sx, cy * cx,
    ]);
  };

  /** Moves everything `dt` seconds on. With `dt` null all values jump to where they belong. */
  const step = (dt: number | null) => {
    const goal = poseFor(data.state);
    const still = dt === null;
    const move = (from: number, to: number, ms: number) => (still ? to : approach(from, to, dt, ms));
    for (const key of Object.keys(goal) as (keyof Pose)[]) now[key] = move(now[key], goal[key], BLEND_MS);
    if (!still) clock += dt;
    const awake = 1 - now.off;

    const said = mouthFor(data);
    // Fast enough for syllables, slow enough to hide the steps of a 30 Hz source.
    for (const key of ['open', 'wide', 'round'] as const) mouth[key] = move(mouth[key], said[key], 90);
    heard = move(heard, heardLevel(data), 70);
    const want = trafficFor(data);
    traffic = move(traffic, want, 400);

    // Lids
    let lid = 0;
    if (!still) {
      if (clock > blinkAt + 0.3) blinkAt = clock + nextBlink(random);
      lid = blinkCurve(clock - blinkAt) * (data.state === 'offline' ? 0 : 1);
    }
    const closed = Math.min(1, now.blink + (1 - now.blink) * lid);

    // Eyes: a new small point of interest every few seconds, pulled a little toward the pointer, never held on the viewer.
    if (still) {
      gaze.x = gaze.toX = 0.12;
      gaze.y = gaze.toY = 0;
      follow.x = follow.y = jump.x = jump.y = 0;
    } else {
      if (clock > gaze.next && awake > 0.5) {
        const wide = data.state === 'thinking' ? 0.2 : data.state === 'idle' ? 0.13 : 0.05;
        gaze.toX = (random() - 0.35) * 2 * wide;
        gaze.toY = (random() - 0.5) * wide + (data.state === 'thinking' ? 0.09 : 0);
        gaze.next = clock + 0.9 + 2.6 * random();
      }
      gaze.x = approach(gaze.x, gaze.toX, dt, 85);
      gaze.y = approach(gaze.y, gaze.toY, dt, 85);
      // Between two points of interest the eye is never quite at rest.
      if (clock > jump.next && awake > 0.5) {
        const next = nextSaccade(random);
        [jump.toX, jump.toY, jump.next] = [next.x, next.y, clock + next.wait];
      }
      jump.x = approach(jump.x, jump.toX, dt, 34);
      jump.y = approach(jump.y, jump.toY, dt, 34);
      const at = data.pointer && awake > 0.5 ? data.pointer : { x: 0, y: 0 };
      follow.x = approach(follow.x, at.x, dt, 380);
      follow.y = approach(follow.y, at.y, dt, 380);
    }
    const breath = still ? 0 : Math.sin((clock * Math.PI * 2) / 5.2) * awake;
    const sway = still ? 0 : awake * (Math.sin(clock * 0.37) * 0.012 + Math.sin(clock * 0.23 + 1.7) * 0.012);
    const yaw = now.yaw + sway + follow.x * 0.045;
    const pitch = now.pitch - follow.y * 0.025 + breath * 0.004 - mouth.open * 0.012;
    setHead(yaw, pitch, now.roll + sway * 0.5);
    // The loose strand hangs from her temple, about half a unit in front of the axis her head turns on.
    const [strandX, strandZ] = [yaw * 0.5 + now.roll * 0.4, pitch * 0.6 + now.near * 0.3];
    if (still) {
      strand.x = { at: strandX, speed: 0 };
      strand.z = { at: strandZ, speed: 0 };
    } else {
      strand.x = swing(strand.x, strandX, dt);
      strand.z = swing(strand.z, strandZ, dt);
    }
    u.uSwing.value = [clamp((strand.x.at - strandX) * 1.5, 0.16), clamp((strand.z.at - strandZ) * 0.9, 0.12)];
    // The gaze is in head space: take the turn of the head back out, so she looks past the viewer, not at a wall.
    const [gx, gy] = [-yaw * 0.86 + gaze.x + jump.x + follow.x * 0.2, pitch * 0.8 + gaze.y + jump.y + follow.y * 0.12];
    (u.uGaze.value as { set: (x: number, y: number, z: number) => void }).set(Math.sin(gx), Math.sin(gy), Math.cos(gx) * Math.cos(gy));

    const w: Record<(typeof SHAPE_NAMES)[number], number> = {
      blinkL: closed,
      blinkR: Math.min(1, closed * 1.02),
      browUp: now.browUp,
      browDown: now.browDown,
      jaw: mouth.open * 0.62 * (1 - 0.35 * mouth.round),
      wide: mouth.wide * 0.5,
      round: mouth.round * 0.85,
      smileL: now.smile * (1 - 0.6 * mouth.round),
      smileR: (now.smile + now.smirk) * (1 - 0.6 * mouth.round),
    };
    SHAPE_NAMES.forEach((name, i) => (shape[i] = w[name]));

    u.uShift.value.set(0, -0.05 * now.near, 0.9 * now.near);
    u.uBreath.value = breath;
    u.uOpen.value = now.open;
    u.uPower.value = now.power;
    u.uOff.value = now.off;
    u.uHard.value = now.hard;
    u.uEyes.value = now.eyes;
    u.uAperture.value = now.aperture;
    u.uLid.value = closed * 0.7;
    u.uClosed.value = clamp((closed - 0.2) / 0.8, 1);
    u.uListen.value = now.listen;
    u.uAlert.value = now.alert;
    u.uPulse.value = traffic;
    if (!still) {
      u.uTime.value = clock;
      // Loose bits leave and come home slowly while she is awake; columns fall slowly, faster when data moves.
      u.uDrift.value += dt * awake * 0.085;
      u.uFall.value += dt * awake * (0.035 + 0.16 * traffic);
      u.uFlow.value = (u.uFlow.value + dt * traffic * 0.9) % 4096;
      // The ring keeps the level of the last moments. It is what was heard, not a pattern.
      traceClock += dt;
      while (traceClock > 1 / 40) {
        traceClock -= 1 / 40;
        trace.copyWithin(1, 0);
        trace[0] = heard;
      }
    } else trace.fill(heard);

    const reading = data.state === 'offline' ? [] : (data.modules ?? []);
    MODULES.forEach((m, i) => (ticks[i] = move(ticks[i]!, reading.includes(m.id) ? 1 : 0, 320)));
    const streams = streamsFor(data);
    for (let i = 0; i < MAX_STREAMS; i += 1) {
      const on = i < streams.length;
      streamOn[i] = move(streamOn[i]!, on ? 1 : 0, 400);
      if (!on) continue;
      const tick = streams[i]!;
      const [x, y, z] = ringAt(tick >= 0 ? TICK_DEG[tick]! : 45 - i * 22.5);
      goals[i]!.set(x, y, z);
    }
    mindMesh.visible = now.open > 0.01;
  };

  const blit = (what: ReturnType<typeof pass>, target: Target | null, clear: boolean) => {
    renderer.setRenderTarget(target);
    if (clear) renderer.clear();
    renderer.render(what.stage, camera);
  };

  const draw = () => {
    if (!width || !height) return;
    renderer.info.reset();
    renderer.setClearColor(new three.Color(palette.ground), 1);
    renderer.setRenderTarget(picture);
    renderer.clear();
    renderer.render(scene, camera);
    // Bloom: down four times, up three times.
    let [w, h] = [width, height];
    levels.forEach((target, i) => {
      down.uniforms.uSource!.value = i ? levels[i - 1]!.texture : picture.texture;
      down.uniforms.uTexel!.value = [1 / w, 1 / h];
      down.uniforms.uCut!.value = i ? 0 : 0.8;
      blit(down, target, true);
      [w, h] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    });
    for (let i = levels.length - 1; i > 0; i -= 1) {
      up.uniforms.uSource!.value = levels[i]!.texture;
      up.uniforms.uTexel!.value = [2 ** (i + 1) / width, 2 ** (i + 1) / height];
      up.uniforms.uGain!.value = 0.72;
      blit(up, levels[i - 1]!, false);
    }
    blit(final, null, true);
    drawn = { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    if (!shown) {
      shown = true;
      options.onFrame?.();
    }
  };

  const tick = (time: number) => {
    raf = 0;
    if (paused || gone) return;
    // A tab that was away must not make her jump.
    const dt = last ? Math.min((time - last) / 1000, 0.05) : 1 / 60;
    last = time;
    step(dt);
    draw();
    if (!reduced) raf = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (paused || gone || raf) return;
    last = 0;
    if (!reduced) raf = requestAnimationFrame(tick);
    else {
      // A still frame, drawn again only because something changed.
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (paused || gone) return;
        step(null);
        draw();
      });
    }
  };

  step(null);

  return {
    update(next) {
      data = next;
      const key = JSON.stringify([next.state, next.level, next.visemes, next.modules, next.toolCalls]);
      if (reduced && key !== lastKey) wake();
      lastKey = key;
    },
    setReducedMotion(on) {
      if (reduced === on) return;
      reduced = on;
      cancelAnimationFrame(raf);
      raf = 0;
      wake();
    },
    resize(w, h, dpr) {
      if (gone) return;
      const dock = w <= DOCK_SIDE;
      const name: Level = dock || h * Math.min(dpr || 1, 2) <= DOCK_SIDE ? 'dock' : 'full';
      const changed = level?.name !== name;
      drawAs(name);
      const frame = dock ? FRAME.dock : pageFrame(h);
      ringSize.y = frame.ring.y;
      ringSize.radius = frame.ring.radius;
      (u.uRing.value as { y: number }).y = ringSize.y;
      u.uRadius.value = ringSize.radius;
      const kept = fixedBytes + level!.bytes;
      // Sharp enough samples from the screen itself need fewer samples inside a pixel.
      const samples = dock && dpr > 1.25 ? 2 : 4;
      const each = pixelBytes(
        texel,
        realSamples(gl, small ? gl.R11F_G11F_B10F : gl.RGBA16F, samples),
        realSamples(gl, gl.DEPTH_COMPONENT24, samples),
      );
      const room = dock ? Math.max(1, (DOCK_BYTES - kept) / each) : MAX_PIXELS;
      const ratio = Math.min(dpr || 1, 2, Math.sqrt(room / Math.max(1, w * h)));
      const [pw, ph] = [Math.max(1, Math.floor(w * ratio)), Math.max(1, Math.floor(h * ratio))];
      if (!changed && pw === width && ph === height) return;
      [width, height] = [pw, ph];
      renderer.setSize(pw, ph, false);
      if (picture.samples !== samples) {
        picture.dispose();
        picture.samples = samples;
      }
      picture.setSize(pw, ph);
      levels.forEach((target, i) => target.setSize(Math.max(1, pw >> (i + 1)), Math.max(1, ph >> (i + 1))));
      const tall = Math.max(frame.height, frame.width / (pw / ph));
      const middle = Math.max(frame.top - tall / 2, -0.35);
      fitCamera(camera, pw / ph, tall, middle);
      u.uFloor.value = Math.max(-1.87, middle - tall / 2);
      u.uPixel.value = (2 * Math.tan((FOV * DEG) / 2)) / ph;
      u.uCell.value = (5.5 * tall) / ph;
      air.uAspect.value = pw / ph;
      air.uBreadth.value = 4.1 / tall;
      air.uCentre.value = [0.5 + 0.42 / (tall * (pw / ph)), 0.5 + (0.30 - middle) / tall];
      targetBytes = Math.ceil(pw * ph * each);
      wake();
    },
    pause() {
      paused = true;
      cancelAnimationFrame(raf);
      raf = 0;
    },
    resume() {
      if (!paused) return;
      paused = false;
      wake();
    },
    dispose() {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      level?.items.forEach((item) => item.dispose());
      owned.forEach((item) => item.dispose());
      renderer.dispose();
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
    stats: () =>
      drawn && level
        ? { ...drawn, level: level.name, bits: level.bits, strands: level.strands, gpuBytes: fixedBytes + level.bytes + targetBytes }
        : null,
  };
}

function pageFrame(height: number) {
  const next = PAGE_FRAMES.findIndex(([from]) => height < from);
  if (next === 0) return PAGE_FRAMES[0][1];
  if (next < 0) return FRAME.full;
  const [[from, a], [to, b]] = [PAGE_FRAMES[next - 1]!, PAGE_FRAMES[next]!];
  const t = (height - from) / (to - from);
  return {
    height: lerp(a.height, b.height, t),
    width: lerp(a.width, b.width, t),
    top: lerp(a.top, b.top, t),
    ring: { y: lerp(a.ring.y, b.ring.y, t), radius: lerp(a.ring.radius, b.ring.radius, t) },
  };
}

/**
 * How many samples a driver keeps when it is asked for `wanted`: the next count it has for this format, which can be
 * more. When it does not say, four: every WebGL2 driver has that.
 */
function realSamples(gl: WebGL2RenderingContext, format: number, wanted: number): number {
  const known = [...((gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null) ?? [])];
  const enough = known.filter((count) => count >= wanted);
  return enough.length ? Math.min(...enough) : Math.max(4, wanted);
}

/**
 * GPU memory for one pixel of the picture: colour and depth for each sample, the colour that is read and its own depth,
 * a third more for the bloom chain, and the two buffers of the canvas.
 */
function pixelBytes(texel: number, colour: number, depth: number): number {
  return colour * texel + depth * 4 + texel + 4 + texel / 3 + 8;
}

function fitCamera(camera: Camera, aspect: number, tall: number, middle: number) {
  const distance = tall / 2 / Math.tan((FOV * DEG) / 2);
  camera.aspect = aspect;
  camera.near = distance - 2.6;
  camera.far = distance + 3;
  camera.position.set(0, middle + 0.05, distance);
  camera.lookAt(0, middle, 0);
  camera.updateProjectionMatrix();
}
