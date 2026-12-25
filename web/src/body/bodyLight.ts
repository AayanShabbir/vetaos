import { NONE_REGION, type Skin } from './bodyAsset';
import type { Vec3 } from './bodyMotion';

/** A spot inside a muscle of the left side that shines when the muscle is hot. */
export interface Emitter {
  region: number;
  /** The ground is at y = 0. */
  at: Vec3;
  /** Its share of the skin. */
  size: number;
}

/** Two spots for each muscle: the middles of its two halves along its longest side. The even dots stand for the skin. */
export function findEmitters(dots: Skin, reach: number, ground: number): Emitter[] {
  const spots: Vec3[][] = Array.from({ length: NONE_REGION }, () => []);
  let all = 0;
  for (let i = 0; i < dots.count; i += 1) {
    if (dots.place[i * 4]! <= 0) continue;
    all += 1;
    const [x, y, z] = [0, 1, 2].map((k) => (dots.place[i * 4 + k]! / 32767) * reach) as Vec3;
    spots[dots.region[i * 4]!]?.push([x, y - ground, z]);
  }
  return spots.flatMap((mine, region) => {
    if (!mine.length) return [];
    const middle = mean(mine);
    const spread = [0, 1, 2].map((k) => mine.reduce((sum, p) => sum + (p[k]! - middle[k]!) ** 2, 0));
    const axis = spread.indexOf(Math.max(...spread));
    const halves = [mine.filter((p) => p[axis]! <= middle[axis]!), mine.filter((p) => p[axis]! > middle[axis]!)];
    return halves.filter((half) => half.length).map((half) => ({ region, at: mean(half), size: half.length / all }));
  });
}

const mean = (points: Vec3[]): Vec3 =>
  [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k]!, 0) / points.length) as Vec3;

/** Strain and injury of a muscle at a height, as the scan plane has left them. */
export type Reading = (region: number, y: number) => { strain: number; injured: number };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Fills the uniforms with the brightest spots, strongest first. A power of 0 ends the list. */
export function shine(
  emitters: readonly Emitter[],
  read: Reading,
  colors: { ember: Vec3; emberHot: Vec3; red: Vec3 },
  spots: Float32Array,
  tints: Float32Array,
): void {
  const room = tints.length / 3;
  const lit = emitters
    .map((emitter) => {
      const { strain, injured } = read(emitter.region, emitter.at[1]);
      const power = Math.max(smooth(0.3, 1, strain) ** 1.5, injured * 0.5) * Math.sqrt(emitter.size);
      return { emitter, strain, injured, power };
    })
    .filter(({ power }) => power > 1e-3)
    .sort((a, b) => b.power - a.power)
    .slice(0, room);
  spots.fill(0);
  lit.forEach(({ emitter, strain, injured, power }, i) => {
    spots.set([...emitter.at, power], i * 4);
    const hot = smooth(0.66, 1, strain) * 0.6;
    tints.set(
      colors.ember.map((c, k) => (c + (colors.emberHot[k]! - c) * hot) * (1 - injured) + colors.red[k]! * injured),
      i * 3,
    );
  });
}
