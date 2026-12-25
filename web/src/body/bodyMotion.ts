/** The sums of STANCE in bodyShaders.ts, for the points the page has to follow (leader line, picking). */
export interface Stance {
  shift: number;
  breath: number;
}
export type Vec3 = [number, number, number];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (y: number, middle: number, width: number) => Math.exp(-(((y - middle) / width) ** 2));

/** `at` has the ground at y = 0. */
export function stand([x, y, z]: Vec3, n: Vec3, { shift, breath }: Stance): Vec3 {
  const hip = smooth(0.4, 9, y) * (1 - 0.72 * smooth(9, 14, y));
  y += 0.03 * shift * x * bump(y, 9, 2.4) - 0.02 * shift * x * smooth(11, 13.4, y);
  x += 0.24 * hip * shift;
  z += 0.3 * smooth(0.2, 0.9, -x) * bump(y, 5, 1.9);
  const turn = 0.15 * smooth(14, 15.5, y);
  [x, z] = [Math.cos(turn) * x + Math.sin(turn) * z, Math.cos(turn) * z - Math.sin(turn) * x];
  const chest = bump(y, 12.3, 1.3) * (1 - smooth(1.5, 2, Math.abs(x))) * 0.055 * breath;
  return [x + n[0] * chest, y + n[1] * chest + 0.035 * breath * smooth(11, 13.5, y), z + n[2] * chest];
}

const BREATH_S = 5.2;
const SHIFT_S = 23;

/** Slow, uneven and small. `seconds` is null for a still figure. */
export function stanceAt(seconds: number | null): Stance {
  if (seconds === null) return { shift: 0.7, breath: 0.4 };
  const lung = (1 - Math.cos((seconds / BREATH_S) * 2 * Math.PI)) / 2;
  return { shift: 0.7 + 0.24 * Math.sin((seconds / SHIFT_S) * 2 * Math.PI), breath: lung ** 1.4 };
}

/** One beat as the light on the chest: a sharp rise, a small second push, then rest. */
export function beatAt(seconds: number, bpm: number): { light: number; ring: number } {
  const length = 60 / bpm;
  const t = seconds % length;
  const light = Math.exp(-(((t - 0.06) / 0.05) ** 2)) + 0.4 * Math.exp(-(((t - 0.3) / 0.06) ** 2)) + 0.18;
  return { light, ring: t * 3.2 };
}
