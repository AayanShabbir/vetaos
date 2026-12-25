import { KIND, seeded, type BitSet, type Eye, type Level, type VetaBits } from './bits';

/** Middle of the skull; hair is lifted away from it. Same point as Scalp.CENTRE in build.py. */
const CENTRE = [0, 0.42, -0.12] as const;
/** Strands grown from each guide line: swept hair, knot, loose strand. */
const CHILDREN = { full: [17, 5, 7], dock: [8, 3, 5] } as const;
/** Every second point is enough for a strand that is 150 px long. */
const STRIDE = { full: 1, dock: 2 } as const;

export interface HairMesh {
  position: Float32Array;
  /** xyz direction, w kind; signed bytes. */
  tangent: Int8Array;
  /** side, place along the strand, random, depth in the hair from scalp to surface; all 0..255 */
  strand: Uint8Array;
  index: Uint32Array;
  strands: number;
}

/** Grows fine filaments between the guide lines. Each is a flat ribbon that the shader turns to the camera. */
export function growHair(guides: VetaBits['guides'], level: Level = 'full'): HairMesh {
  const { points: fine, kind } = guides;
  const points = Math.ceil((fine - 1) / STRIDE[level]) + 1;
  const random = seeded(41);
  const plan: { a: number; b: number; w: number; depth: number; kind: number }[] = [];
  for (let g = 0; g < guides.count; g += 1) {
    const k = kind[g]! as 0 | 1 | 2;
    // Neighbours of the same kind; the swept hair closes into a ring around the head.
    let next = g + 1;
    if (kind[next] !== k) next = k === 0 ? 0 : g;
    for (let c = 0; c < CHILDREN[level][k]; c += 1) plan.push({ a: g, b: next, w: random(), depth: Math.sqrt(random()), kind: k });
  }
  const total = plan.length * points * 2;
  const mesh: HairMesh = {
    position: new Float32Array(total * 3),
    tangent: new Int8Array(total * 4),
    strand: new Uint8Array(total * 4),
    index: new Uint32Array(plan.length * (points - 1) * 6),
    strands: plan.length,
  };
  const line = new Float32Array(points * 3);
  plan.forEach((s, n) => {
    const seed = random();
    const phase = random() * 6.28;
    const begin = s.kind === 0 ? 0.2 * random() ** 1.6 : 0;
    const side = (random() - 0.5) * (s.kind === 0 ? 0.03 : 0.02);
    for (let i = 0; i < points; i += 1) {
      // Roots are scattered behind the hairline, so it has no edge like a cap has.
      const t = begin + (i / (points - 1)) * (1 - begin);
      const cell = Math.min(fine - 2, Math.floor(t * (fine - 1)));
      const f = t * (fine - 1) - cell;
      const at = (g: number, c: number) => {
        const o = (g * fine + cell) * 3 + c;
        return guides.position[o]! * (1 - f) + guides.position[o + 3]! * f;
      };
      const p = [0, 1, 2].map((c) => at(s.a, c) * (1 - s.w) + at(s.b, c) * s.w) as [number, number, number];
      if (s.kind === 0) {
        const out = p.map((v, c) => v - CENTRE[c]!);
        const length = Math.hypot(...out) || 1;
        // Strands leave the skin at once and gather in soft layers; a slow wave keeps them from looking ruled.
        const body = Math.min(1, t * 3.2) * (1 - 0.35 * t);
        const lift = 0.004 + (s.depth - 0.7) * 0.05 * body + Math.sin(t * 7 + phase) * 0.0045 * body;
        for (let c = 0; c < 3; c += 1) p[c]! += (out[c]! / length) * lift;
        p[0] += Math.sin(t * 4 + phase) * side * body;
      } else {
        const wave = Math.sin(t * 6 + phase) * side * (s.kind === 2 ? 0.25 + t : 0.8);
        p[0] += wave;
        p[2] += Math.cos(t * 5 + phase) * side * 0.8;
      }
      line.set(p, i * 3);
    }
    for (let i = 0; i < points; i += 1) {
      const from = Math.max(0, i - 1) * 3;
      const to = Math.min(points - 1, i + 1) * 3;
      const d = [0, 1, 2].map((c) => line[to + c]! - line[from + c]!);
      const length = Math.hypot(...d) || 1;
      for (let e = 0; e < 2; e += 1) {
        const v = (n * points + i) * 2 + e;
        for (let c = 0; c < 3; c += 1) {
          mesh.position[v * 3 + c] = line[i * 3 + c]!;
          mesh.tangent[v * 4 + c] = Math.round((d[c]! / length) * 127);
        }
        mesh.tangent[v * 4 + 3] = s.kind;
        mesh.strand.set([e, i / (points - 1), seed, s.depth].map((x) => Math.round(x * 255)), v * 4);
      }
      if (i < points - 1) {
        const v = (n * points + i) * 2;
        mesh.index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], (n * (points - 1) + i) * 6);
      }
    }
  });
  return mesh;
}

export interface FibreMesh {
  root: Float32Array;
  /** xyz the way it grows, w its length; signed bytes, 127 is a quarter of a unit. */
  grow: Int8Array;
  /** side, place along the strand, random, 0 brow / 128 upper lash / 255 lower lash */
  strand: Uint8Array;
  /** The bit at the root: the strand moves with it. */
  bit: Float32Array;
  index: Uint16Array;
  strands: number;
}

const FIBRE_POINTS = 5;

/** Brows and lashes, one thin strand at a time, grown from the bits that build.py put along the brow and the lids. */
export function growFibres(set: BitSet, eyes: readonly Eye[], level: Level = 'full'): FibreMesh {
  const random = seeded(97);
  const plan: { bit: number; grow: [number, number, number]; length: number; kind: number }[] = [];
  const unit = (v: [number, number, number], length: number) => {
    const l = Math.hypot(...v) || 1;
    return v.map((x) => (x / l) * length) as [number, number, number];
  };
  for (let i = 0; i < set.count; i += 1) {
    const kind = set.data[i * 4 + 1]!;
    if (kind !== KIND.brow && kind !== KIND.lash && kind !== KIND.lowlash) continue;
    const [x, y] = [set.position[i * 3]!, set.position[i * 3 + 1]!];
    const [nx, ny, nz] = [0, 1, 2].map((c) => set.normal[i * 4 + c]! / 127) as [number, number, number];
    const side = Math.sign(x) || 1;
    if (kind === KIND.brow) {
      // The inner hairs stand up, the outer ones lie along the arch. Together they are a soft edge, not a stroke.
      const along = Math.min(1, Math.max(0, (Math.abs(x) - 0.13) / 0.34));
      for (let k = 0; k < (level === 'full' ? 3 : 4); k += 1) {
        const rise = 1.15 - 1.45 * along ** 0.7 + (random() - 0.5) * 0.38;
        const length = (0.052 + 0.030 * Math.sin(along * Math.PI)) * (0.7 + 0.5 * random());
        plan.push({ bit: i, grow: unit([side * (0.55 + 0.6 * along) + nx * 0.14, rise + ny * 0.14, nz * 0.16], length), length, kind: 0 });
      }
    } else {
      const eye = eyes.reduce((best, e) => (Math.abs(e.x - x) < Math.abs(best.x - x) ? e : best));
      const fan = (x - eye.x) / eye.r;
      const outer = Math.max(0, fan * side);
      const low = kind === KIND.lowlash;
      const length = (low ? 0.020 : 0.034 + 0.016 * outer) * (0.75 + 0.5 * random());
      const way: [number, number, number] = [fan * 0.75 + (random() - 0.5) * 0.22, low ? -0.55 : 0.26 + (y > eye.y ? 0.1 : 0), 0.80];
      plan.push({ bit: i, grow: unit(way, length), length, kind: low ? 1 : 0.5 });
    }
  }
  const total = plan.length * FIBRE_POINTS * 2;
  const mesh: FibreMesh = {
    root: new Float32Array(total * 3),
    grow: new Int8Array(total * 4),
    strand: new Uint8Array(total * 4),
    bit: new Float32Array(total),
    index: new Uint16Array(plan.length * (FIBRE_POINTS - 1) * 6),
    strands: plan.length,
  };
  plan.forEach((s, n) => {
    const seed = Math.round(random() * 255);
    const grow = [...s.grow, s.length].map((v) => Math.round(v * 4 * 127));
    for (let i = 0; i < FIBRE_POINTS; i += 1) {
      for (let e = 0; e < 2; e += 1) {
        const v = (n * FIBRE_POINTS + i) * 2 + e;
        mesh.root.set(set.position.subarray(s.bit * 3, s.bit * 3 + 3), v * 3);
        mesh.grow.set(grow, v * 4);
        mesh.strand.set([e * 255, Math.round((i / (FIBRE_POINTS - 1)) * 255), seed, Math.round(s.kind * 255)], v * 4);
        mesh.bit[v] = s.bit;
      }
      if (i < FIBRE_POINTS - 1) {
        const v = (n * FIBRE_POINTS + i) * 2;
        mesh.index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], (n * (FIBRE_POINTS - 1) + i) * 6);
      }
    }
  });
  return mesh;
}
