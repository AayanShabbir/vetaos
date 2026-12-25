import { seeded, type VetaBits } from './bits';

/** Middle of the skull; hair is lifted away from it. Same point as Scalp.CENTRE in build.py. */
const CENTRE = [0, 0.42, -0.12] as const;
/** Strands grown from each guide line: swept hair, knot, loose strand. */
const CHILDREN = [17, 5, 7] as const;

export interface HairMesh {
  position: Float32Array;
  tangent: Float32Array;
  /** side -1..1, place along the strand 0..1, random 0..1, depth in the hair 0 (scalp)..1 (surface) */
  strand: Float32Array;
  kind: Uint8Array;
  index: Uint32Array;
  strands: number;
}

/** Grows fine filaments between the guide lines. Each is a flat ribbon that the shader turns to the camera. */
export function growHair(guides: VetaBits['guides']): HairMesh {
  const { points, kind } = guides;
  const random = seeded(41);
  const plan: { a: number; b: number; w: number; depth: number; kind: number }[] = [];
  for (let g = 0; g < guides.count; g += 1) {
    const k = kind[g]! as 0 | 1 | 2;
    // Neighbours of the same kind; the swept hair closes into a ring around the head.
    let next = g + 1;
    if (kind[next] !== k) next = k === 0 ? 0 : g;
    for (let c = 0; c < CHILDREN[k]; c += 1) plan.push({ a: g, b: next, w: random(), depth: Math.sqrt(random()), kind: k });
  }
  const total = plan.length * points * 2;
  const mesh: HairMesh = {
    position: new Float32Array(total * 3),
    tangent: new Float32Array(total * 3),
    strand: new Float32Array(total * 4),
    kind: new Uint8Array(total),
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
      const cell = Math.min(points - 2, Math.floor(t * (points - 1)));
      const f = t * (points - 1) - cell;
      const at = (g: number, c: number) => {
        const o = (g * points + cell) * 3 + c;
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
          mesh.tangent[v * 3 + c] = d[c]! / length;
        }
        mesh.strand.set([e * 2 - 1, i / (points - 1), seed, s.depth], v * 4);
        mesh.kind[v] = s.kind;
      }
      if (i < points - 1) {
        const v = (n * points + i) * 2;
        mesh.index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], (n * (points - 1) + i) * 6);
      }
    }
  });
  return mesh;
}
