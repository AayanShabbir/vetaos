import { seeded, type VetaBits } from './bits';
import { growHair } from './hair';
import {
  approach,
  blinkCurve,
  heardLevel,
  MAX_STREAMS,
  mouthFor,
  nextBlink,
  poseFor,
  RING_GAP,
  SHAPE_NAMES,
  streamsFor,
  TICK_DEG,
  trafficFor,
  MODULES,
  type Pose,
  type VetaData,
} from './model';
import * as glsl from './shaders';
import type { Camera, Disposable, Geometry, Node3D, Target, ThreeLike, Uniforms } from './three';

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
  stats: () => VetaStats;
}

/** Units: her head is about 2 high. The frame shows this much height, or this much width when it is narrow. */
const FRAME = { height: 4.05, width: 3.25, middle: 0.0, fov: 20 } as const;
const RING = { x: 0, y: 0.42, z: -0.62, radius: 1.46 } as const;
/** About one 3440x1440 screen. A larger one is drawn at this size and scaled up. */
const MAX_PIXELS = 5_200_000;
const TRACE = 64;
const ORBIT = 640;
const STREAM_BITS = 110;
const BLEND_MS = 450;
const DEG = Math.PI / 180;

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

/** Blend shapes as a texture: 2048 wide, one block of rows for each shape. */
function morphTexture(three: ThreeLike, morphs: Float32Array[], count: number) {
  const rows = Math.ceil(count / 2048);
  const data = new Uint16Array(2048 * rows * morphs.length * 4);
  morphs.forEach((morph, m) => {
    const base = 2048 * rows * m * 4;
    for (let i = 0; i < count * 3; i += 1) {
      if (morph[i]) data[base + Math.floor(i / 3) * 4 + (i % 3)] = three.DataUtils.toHalfFloat(morph[i]!);
    }
  });
  const texture = new three.DataTexture(data, 2048, rows * morphs.length, three.RGBAFormat, three.HalfFloatType);
  texture.needsUpdate = true;
  return { texture, rows, bytes: data.byteLength };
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
  let bufferBytes = 0;
  const attribute = (array: Float32Array | Uint8Array | Int8Array, size: number, instanced = false, normalized = false) => {
    bufferBytes += array.byteLength;
    return new three[instanced ? 'InstancedBufferAttribute' : 'BufferAttribute'](array, size, normalized);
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
  const ringAt = (deg: number, r: number = RING.radius) =>
    [RING.x + Math.cos(deg * DEG) * r, RING.y + Math.sin(deg * DEG) * r, RING.z] as const;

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
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uEyes: { value: 0 },
    uEyeL: { value: eyes[0] },
    uEyeR: { value: eyes[1] },
    uGaze: { value: new three.Vector3(0, 0, 1) },
    uAperture: { value: 0.4 },
    uLid: { value: 0 },
    uSizeStep: { value: bits.bits.sizeStep },
    uSpread: { value: 1 },
    uPixel: { value: 0.001 },
    uRing: { value: new three.Vector3(RING.x, RING.y, RING.z) },
    uRadius: { value: RING.radius },
    uTrace: { value: trace },
    uListen: { value: 0 },
    uTick: { value: ticks },
    uAlert: { value: 0 },
    uOrbit: { value: ORBIT },
    uStream: { value: streamOn },
    uGoal: { value: goals },
  };

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(FRAME.fov, 1, 4, 24);
  const add = (geometry: Geometry, vert: string, frag: string, extra: Uniforms = {}, more: Record<string, unknown> = {}): Node3D => {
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
  const { solid } = bits;
  const solidMorph = morphTexture(three, solid.morphs, solid.count);
  own(solidMorph.texture);
  {
    const light = new Float32Array(solid.count * 2);
    for (let i = 0; i < light.length; i += 1) light[i] = solid.light[i]! / 255;
    // Collar points are marked in the same number, so no second attribute is needed.
    const collarFrom = solid.collarFrom;
    for (let i = collarFrom; i < solid.count; i += 1) light[i * 2 + 1]! += 2;
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', attribute(solid.position, 3));
    geometry.setAttribute('normal', attribute(solid.normal, 3));
    geometry.setAttribute('aLight', attribute(light, 2));
    geometry.setIndex(new three.BufferAttribute(solid.index, 1));
    bufferBytes += solid.index.byteLength;
    add(geometry, glsl.SOLID_VERT, glsl.SOLID_FRAG, { uMorph: { value: solidMorph.texture }, uRows: { value: solidMorph.rows } });
  }

  // The bits.
  const bitsMorph = morphTexture(three, bits.bits.morphs, bits.bits.count);
  own(bitsMorph.texture);
  const cloud = cubeCorner(three);
  cloud.setAttribute('aPos', attribute(bits.bits.position, 3, true));
  cloud.setAttribute('aNrm', attribute(bits.bits.normal, 4, true, true));
  cloud.setAttribute('aData', attribute(bits.bits.data, 4, true));
  cloud.instanceCount = bits.bits.count;
  add(cloud, glsl.BITS_VERT, glsl.BITS_FRAG, { uMorph: { value: bitsMorph.texture }, uRows: { value: bitsMorph.rows } });

  add(eyeGeometry(three, bits), glsl.EYE_VERT, glsl.EYE_FRAG);

  const hair = growHair(bits.guides);
  {
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', attribute(hair.position, 3));
    geometry.setAttribute('aTangent', attribute(hair.tangent, 3));
    geometry.setAttribute('aStrand', attribute(hair.strand, 4));
    geometry.setAttribute('aKind', attribute(hair.kind, 1));
    geometry.setIndex(new three.BufferAttribute(hair.index, 1));
    bufferBytes += hair.index.byteLength;
    // Colour is written whole; how many of the four samples it covers comes from alpha. No sorting needed.
    add(geometry, glsl.HAIR_VERT, glsl.HAIR_FRAG, {}, {
      alphaToCoverage: true,
      blending: three.CustomBlending,
      blendSrc: three.OneFactor,
      blendDst: three.ZeroFactor,
      blendEquationAlpha: three.MaxEquation,
      blendSrcAlpha: three.OneFactor,
      blendDstAlpha: three.OneFactor,
    });
  }

  const ring = ringGeometry(three);
  bufferBytes += ring.bytes;
  add(ring.geometry, glsl.RING_VERT, glsl.RING_FRAG);

  const mind = cubeCorner(three);
  mind.instanceCount = ORBIT + MAX_STREAMS * STREAM_BITS;
  const mindMesh = add(mind, glsl.MIND_VERT, glsl.MIND_FRAG);

  // Screen passes: the picture, four levels of bloom, the final mix.
  const screen = new three.BufferGeometry();
  screen.setAttribute('position', new three.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  own(screen);
  const pass = (fragment: string, uniforms: Uniforms, blending: unknown = three.NoBlending) => {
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
    const stage = new three.Scene();
    const mesh = new three.Mesh(screen, material);
    mesh.frustumCulled = false;
    stage.add(mesh);
    return { stage, uniforms };
  };
  const linear = { type: three.HalfFloatType, minFilter: three.LinearFilter, magFilter: three.LinearFilter };
  const picture = own(new three.WebGLRenderTarget(4, 4, { ...linear, samples: 4, depthBuffer: true }));
  const levels: Target[] = [0, 1, 2, 3, 4].map(() => own(new three.WebGLRenderTarget(4, 4, { ...linear, depthBuffer: false })));
  const down = pass(glsl.DOWN_FRAG, { uSource: { value: null }, uTexel: { value: [1, 1] }, uCut: { value: 0 } });
  const up = pass(
    glsl.UP_FRAG,
    { uSource: { value: null }, uTexel: { value: [1, 1] }, uGain: { value: 1 } },
    three.AdditiveBlending,
  );
  const final = pass(glsl.FINAL_FRAG, {
    uSource: { value: picture.texture },
    uBloom: { value: levels[0]!.texture },
    uGround: { value: color(palette.ground) },
    uHaze: { value: color(palette.gun, 0.075) },
    uCentre: { value: [0.5, 0.6] },
    uAspect: { value: 1 },
    uBreadth: { value: 1 },
    uGlow: { value: 0.55 },
  });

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
  const follow = { x: 0, y: 0 };
  const random = seeded(Math.floor(Math.random() * 2 ** 31));
  let blinkAt = 1.4;
  let traceClock = 0;
  let level = 0;
  let traffic = 0;
  let lastKey = '';
  const stats: VetaStats = { drawCalls: 0, triangles: 0, bits: 0, strands: hair.strands, gpuBytes: 0 };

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
    level = move(level, heardLevel(data), 70);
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
      follow.x = follow.y = 0;
    } else {
      if (clock > gaze.next && awake > 0.5) {
        const wide = data.state === 'thinking' ? 0.2 : data.state === 'idle' ? 0.13 : 0.05;
        gaze.toX = (random() - 0.35) * 2 * wide;
        gaze.toY = (random() - 0.5) * wide + (data.state === 'thinking' ? 0.09 : 0);
        gaze.next = clock + 0.9 + 2.6 * random();
      }
      gaze.x = approach(gaze.x, gaze.toX, dt, 85);
      gaze.y = approach(gaze.y, gaze.toY, dt, 85);
      const at = data.pointer && awake > 0.5 ? data.pointer : { x: 0, y: 0 };
      follow.x = approach(follow.x, at.x, dt, 380);
      follow.y = approach(follow.y, at.y, dt, 380);
    }
    const breath = still ? 0 : Math.sin((clock * Math.PI * 2) / 5.2) * awake;
    const sway = still ? 0 : awake * (Math.sin(clock * 0.37) * 0.012 + Math.sin(clock * 0.23 + 1.7) * 0.012);
    const yaw = now.yaw + sway + follow.x * 0.045;
    const pitch = now.pitch - follow.y * 0.025 + breath * 0.004 - mouth.open * 0.012;
    setHead(yaw, pitch, now.roll + sway * 0.5);
    // The gaze is in head space: take the turn of the head back out, so she looks past the viewer, not at a wall.
    const [gx, gy] = [-yaw * 0.80 + gaze.x + follow.x * 0.2, pitch * 0.8 + gaze.y + follow.y * 0.12];
    (u.uGaze.value as { set: (x: number, y: number, z: number) => void }).set(Math.sin(gx), Math.sin(gy), Math.cos(gx) * Math.cos(gy));

    const w: Record<(typeof SHAPE_NAMES)[number], number> = {
      blinkL: closed,
      blinkR: Math.min(1, closed * 1.02),
      browUp: now.browUp,
      browDown: now.browDown,
      jaw: mouth.open * 0.62 * (1 - 0.35 * mouth.round),
      wide: mouth.wide * 0.5,
      round: mouth.round * 0.85,
      smile: now.smile * (1 - 0.6 * mouth.round),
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
    u.uListen.value = now.listen;
    u.uAlert.value = now.alert;
    u.uPulse.value = traffic;
    if (!still) {
      u.uTime.value = clock;
      u.uFlow.value = (u.uFlow.value + dt * traffic * 0.9) % 4096;
      // The ring keeps the level of the last moments. It is what was heard, not a pattern.
      traceClock += dt;
      while (traceClock > 1 / 40) {
        traceClock -= 1 / 40;
        trace.copyWithin(1, 0);
        trace[0] = level;
      }
    } else trace.fill(level);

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
    renderer.setClearColor(new three.Color(palette.ground), 0);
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
    stats.drawCalls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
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
      const ratio = Math.min(dpr || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
      const [pw, ph] = [Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio))];
      if (pw === width && ph === height) return;
      [width, height] = [pw, ph];
      renderer.setSize(pw, ph, false);
      picture.setSize(pw, ph);
      levels.forEach((target, i) => target.setSize(Math.max(1, pw >> (i + 1)), Math.max(1, ph >> (i + 1))));
      fitCamera(camera, pw / ph);
      const tall = Math.max(FRAME.height, FRAME.width / (pw / ph));
      u.uPixel.value = (2 * Math.tan((FRAME.fov * DEG) / 2)) / ph;
      // On a small picture there are more bits than pixels: draw fewer, larger ones.
      const unitPx = ph / tall;
      const share = Math.min(1, Math.max(0.16, ((unitPx * 0.0085) / 1.35) ** 2));
      cloud.instanceCount = Math.round(bits.bits.count * share);
      u.uCell.value = 5.5 / unitPx;
      u.uSpread.value = Math.min(2.3, 1 / Math.sqrt(share));
      final.uniforms.uAspect!.value = pw / ph;
      final.uniforms.uBreadth!.value = (FRAME.height * 1.02) / tall;
      stats.bits = cloud.instanceCount;
      const half = 8;
      const chain = levels.reduce((sum, _, i) => sum + (pw >> (i + 1)) * (ph >> (i + 1)) * half, 0);
      stats.gpuBytes = bufferBytes + solidMorph.bytes + bitsMorph.bytes + pw * ph * (4 * half + 4 * 4 + half) + chain;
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
      owned.forEach((item) => item.dispose());
      renderer.dispose();
      const gl = renderer.getContext();
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
    stats: () => ({ ...stats }),
  };
}

function fitCamera(camera: Camera, aspect: number) {
  const tall = Math.max(FRAME.height, FRAME.width / aspect);
  const distance = tall / 2 / Math.tan((FRAME.fov * DEG) / 2);
  camera.aspect = aspect;
  camera.position.set(0, FRAME.middle + 0.05, distance);
  camera.lookAt(0, FRAME.middle, 0);
  camera.updateProjectionMatrix();
}
