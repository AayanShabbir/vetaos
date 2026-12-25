/* The room seen down its middle aisle, in one-point perspective. One bay for each check, first check farthest away. */

export interface Bay {
  /** Half size of the door frame at the bay's far end, in px from the centre. */
  frame: { x: number; y: number };
  /** Right side only; the left side is its mirror. SVG points and paths. */
  cabinet: string;
  /** The cabinet's end, seen in the gap before the next one. */
  cheek: string;
  shelves: string;
  /** The lamp on the ceiling and its reflection on the floor. */
  lamp: string;
  gleam: string;
}

const SHELVES = 16;
/** Where a cabinet stands in its bay (0 far, 1 near) and between ceiling (-1) and floor (1). */
const FAR = 0.07;
const NEAR = 0.9;
const TOP = -0.78;
const FOOT = 0.97;

type Point = readonly [x: number, y: number];
const text = ([x, y]: Point) => `${x.toFixed(1)},${y.toFixed(1)}`;
const polygon = (...points: Point[]) => points.map(text).join(' ');

/**
 * `a` and `b` are half the width and height of the opening at the far end, where the text stands.
 * The nearest frame always lies outside the window, so the viewer stands inside the room.
 */
export function buildAisle(width: number, height: number, a: number, b: number, count: number): Bay[] {
  const nearest = Math.max(width / 2 / a, height / 2 / b) * 1.12;
  // Equal depth for each bay: 1/scale falls in equal steps.
  const scale = (depth: number) => 1 / (1 + (1 / nearest - 1) * Math.min(1, depth / count));
  /** A point in the room: x and y from -1 to 1 across the aisle, at a depth counted in bays. */
  const at = (x: number, y: number, depth: number): Point => [x * a * scale(depth), y * b * scale(depth)];

  return Array.from({ length: count }, (_, i) => {
    const [far, near] = [i + FAR, i + NEAR];
    const plate = (y: number) =>
      polygon(at(-0.12, y, i + 0.12), at(0.12, y, i + 0.12), at(0.12, y, i + 0.86), at(-0.12, y, i + 0.86));
    const [edge, top] = at(1, TOP, near);
    const [next] = at(1, TOP, i + 1 + FAR);
    const foot = at(1, FOOT, near)[1];
    const shelves = Array.from({ length: SHELVES - 1 }, (_, k) => {
      const y = TOP + ((k + 1) / SHELVES) * (FOOT - TOP);
      return `M${text(at(1, y, far + 0.07))}L${text(at(1, y, near - 0.07))}`;
    });
    return {
      frame: { x: a * scale(i), y: b * scale(i) },
      cabinet: polygon(at(1, TOP, far), at(1, TOP, near), at(1, FOOT, near), at(1, FOOT, far)),
      cheek: polygon([edge, top], [next, top], [next, foot], [edge, foot]),
      shelves: shelves.join(''),
      lamp: plate(-1),
      gleam: plate(1),
    };
  });
}
