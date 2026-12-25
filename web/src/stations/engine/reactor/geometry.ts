import type { Geometry, ReactorThree } from './three';

/** Radii and heights of the machine. The outer edge is 1; z points at the viewer. */
export const R = {
  arc: 0.829,
  arcInner: 0.738,
  stageCells: 0.606,
  stageText: 0.545,
  scaleText: 0.973,
  core: 0.285,
} as const;
/** Half the radial size of a tool with no active run, and what each run adds. */
export const ARC_HALF = 0.021;
export const LINE_PITCH = 0.0158;
export const CHANNEL_FLOOR = -0.055;

/** What the metal shader engraves on a surface. */
const PART = {
  plain: 0,
  scale: 1,
  channel: 2,
  land: 3,
  stages: 4,
  rotor: 5,
  collar: 6,
  well: 7,
  trench: 8,
} as const;

type Point = readonly [r: number, z: number, part?: number];

/** The fixed body as one cut through the machine, from the outer edge to the centre. */
const BODY: readonly Point[] = [
  [1.0, -0.17, PART.plain],
  [1.0, 0.05, PART.plain],
  [0.992, 0.06, PART.scale],
  [0.932, 0.06, PART.plain],
  [0.924, 0.052, PART.plain],
  [0.92, CHANNEL_FLOOR, PART.channel],
  [0.738, CHANNEL_FLOOR, PART.plain],
  [0.735, 0.024, PART.plain],
  [0.728, 0.032, PART.land],
  [0.704, 0.032, PART.plain],
  [0.697, 0.025, PART.plain],
  [0.694, -0.13, PART.trench],
  [0.665, -0.13, PART.plain],
  [0.661, 0.038, PART.plain],
  [0.653, 0.047, PART.stages],
  [0.497, 0.047, PART.plain],
  [0.489, 0.039, PART.plain],
  [0.486, -0.13, PART.trench],
  [0.392, -0.13, PART.plain],
  [0.389, 0.06, PART.plain],
  [0.381, 0.069, PART.collar],
  [0.352, 0.069, PART.plain],
  [0.346, 0.065, PART.collar],
  [0.3, 0.026, PART.plain],
  [0.292, 0.012, PART.plain],
  [0.288, -0.1, PART.well],
  [0, -0.1],
];

const ROTOR: readonly Point[] = [
  [0.474, -0.1, PART.plain],
  [0.474, 0.012, PART.plain],
  [0.467, 0.019, PART.rotor],
  [0.414, 0.019, PART.plain],
  [0.407, 0.012, PART.plain],
  [0.407, -0.1],
];

/** Highest metal at a radius. */
function heightAt(r: number): number {
  let top = -1;
  for (let i = 0; i + 1 < BODY.length; i += 1) {
    const [r0, z0] = BODY[i]!;
    const [r1, z1] = BODY[i + 1]!;
    if (r > r0 || r < r1 || r0 === r1) continue;
    top = Math.max(top, z0 + ((z1 - z0) * (r0 - r)) / (r0 - r1));
  }
  return top;
}

const PROFILE_STEP = 0.004;
const PROFILE = Array.from({ length: Math.ceil(1 / PROFILE_STEP) + 1 }, (_, i) =>
  heightAt(Math.min(1, i * PROFILE_STEP)),
);

/** How steep you must look up from a point to clear the metal around it, outward and inward. */
function horizons(r: number, z: number): [number, number] {
  let out = 0;
  let inward = 0;
  PROFILE.forEach((height, i) => {
    const distance = i * PROFILE_STEP - r;
    if (Math.abs(distance) < 0.003 || Math.abs(distance) > 0.35) return;
    const slope = (height - z) / Math.abs(distance);
    if (distance > 0) out = Math.max(out, slope);
    else inward = Math.max(inward, slope);
  });
  return [out, inward];
}

const SPIN_STEPS = 384;
const MAX_STEP = 0.02;

/** Turns a cut into a solid ring, with hard edges and the horizons baked in for soft shadow. */
function lathe(three: ReactorThree, cut: readonly Point[]): Geometry {
  const position: number[] = [];
  const normal: number[] = [];
  const info: number[] = [];
  const index: number[] = [];
  for (let i = 0; i + 1 < cut.length; i += 1) {
    const [r0, z0, part = 0] = cut[i]!;
    const [r1, z1] = cut[i + 1]!;
    const length = Math.hypot(r1 - r0, z1 - z0);
    // Walking inward, the outside of the metal is on the left.
    const nr = (z1 - z0) / length;
    const nz = (r0 - r1) / length;
    const rows = Math.max(1, Math.ceil(length / MAX_STEP));
    const base = position.length / 3;
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const r = r0 + (r1 - r0) * t;
      const z = z0 + (z1 - z0) * t;
      const [out, inward] = horizons(r + nr * 0.004, z + nz * 0.002);
      for (let step = 0; step <= SPIN_STEPS; step += 1) {
        const a = (step / SPIN_STEPS) * Math.PI * 2;
        position.push(Math.sin(a) * r, Math.cos(a) * r, z);
        normal.push(Math.sin(a) * nr, Math.cos(a) * nr, nz);
        info.push(out, inward, part);
      }
    }
    const wide = SPIN_STEPS + 1;
    for (let row = 0; row < rows; row += 1) {
      for (let step = 0; step < SPIN_STEPS; step += 1) {
        const a = base + row * wide + step;
        index.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1);
      }
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new three.BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('aInfo', new three.BufferAttribute(new Float32Array(info), 3));
  geometry.setIndex(new three.BufferAttribute(new Uint32Array(index), 1));
  return geometry;
}

export const bodyGeometry = (three: ReactorThree) => lathe(three, BODY);
export const rotorGeometry = (three: ReactorThree) => lathe(three, ROTOR);

const ARC_STEPS = 72;
const ACROSS = 10;

/**
 * One bevelled bar, bent and sized by its instance in the vertex shader.
 * aBar: across (-1 inner, 1 outer), bevel inset (0 or 1), height (0 or 1), height inset (0 or 1).
 */
export function arcGeometry(three: ReactorThree): Geometry {
  const bar: number[] = [];
  const normal: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  const vertex = (
    u: number,
    inset: number,
    z: number,
    zInset: number,
    n: readonly number[],
    t: number,
  ) => {
    bar.push(u, inset, z, zInset);
    normal.push(n[0]!, n[1]!, n[2]!);
    along.push(t);
  };
  const strip = (
    from: readonly [number, number, number, number],
    to: readonly [number, number, number, number],
    n: readonly number[],
  ) => {
    const base = along.length;
    for (let i = 0; i <= ARC_STEPS; i += 1) {
      vertex(...from, n, i / ARC_STEPS);
      vertex(...to, n, i / ARC_STEPS);
    }
    for (let i = 0; i < ARC_STEPS; i += 1) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  const h = Math.SQRT1_2;
  strip([1, 0, 0, 0], [1, 0, 1, 1], [1, 0, 0]);
  strip([1, 0, 1, 1], [1, 1, 1, 0], [h, h, 0]);
  for (let i = 0; i < ACROSS; i += 1) {
    const u = (k: number) => 1 - (2 * k) / ACROSS;
    strip([u(i), 1, 1, 0], [u(i + 1), 1, 1, 0], [0, 1, 0]);
  }
  strip([-1, 1, 1, 0], [-1, 0, 1, 1], [-h, h, 0]);
  strip([-1, 0, 1, 1], [-1, 0, 0, 0], [-1, 0, 0]);
  for (const end of [0, 1]) {
    const base = along.length;
    for (let i = 0; i <= ACROSS; i += 1) {
      const u = 1 - (2 * i) / ACROSS;
      vertex(u, 1, 0, 0, [0, 0, end * 2 - 1], end);
      vertex(u, 1, 1, 0, [0, 0, end * 2 - 1], end);
    }
    for (let i = 0; i < ACROSS; i += 1) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new three.InstancedBufferGeometry();
  geometry.setAttribute('aBar', new three.BufferAttribute(new Float32Array(bar), 4));
  geometry.setAttribute('normal', new three.BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('aAlong', new three.BufferAttribute(new Float32Array(along), 1));
  geometry.setIndex(new three.BufferAttribute(new Uint32Array(index), 1));
  return geometry;
}

/** A flat strip from -1 to 1, cut along its length so an instance can bend it round the ring. */
export function plateGeometry(three: ReactorThree, steps: number, instanced: boolean): Geometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const x = (i / steps) * 2 - 1;
    position.push(x, -1, 0, x, 1, 0);
    if (i < steps) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geometry = instanced ? new three.InstancedBufferGeometry() : new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(new three.BufferAttribute(new Uint32Array(index), 1));
  return geometry;
}
