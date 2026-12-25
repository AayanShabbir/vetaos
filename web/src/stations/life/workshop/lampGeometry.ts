/**
 * The example bench lamp as plain geometry, in millimetres. Every view on the sheet is drawn from this one
 * list. Nobody measured it: the sizes are examples, shown under SAMPLE only.
 */
export type Vec = readonly [x: number, y: number, z: number];
export type Point = readonly [x: number, y: number];
export type Project = (at: Vec) => Point;

/** A face or a line, in drawing order: what comes later covers what came before. */
export interface Shape {
  d: string;
  kind: 'top' | 'side' | 'front' | 'line' | 'faint';
}

export interface Solid {
  /** The part it belongs to; null for what the parts sit on. */
  part: string | null;
  shapes: Shape[];
}

export const SIZE = { long: 120, deep: 80, tray: 16, board: 1.6, lamp: 34 };

const COS = Math.cos(Math.PI / 6);

/** Isometric: x runs down to the right, y down to the left, z up. */
export const isometric: Project = ([x, y, z]) => [(x - y) * COS, (x + y) / 2 - z];

export const path = (points: readonly Point[], close = true) =>
  `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}${close ? 'z' : ''}`;

function box(project: Project, [x, y, z]: Vec, [w, d, h]: Vec): Shape[] {
  const at = (dx: number, dy: number, dz: number) => project([x + dx * w, y + dy * d, z + dz * h]);
  return [
    { kind: 'front', d: path([at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)]) },
    { kind: 'side', d: path([at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1)]) },
    { kind: 'top', d: path([at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1)]) },
  ];
}

function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const point of list) {
      while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, point) <= 0) out.pop();
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function ring(project: Project, middle: Vec, radius: number, axis: 'x' | 'z'): Point[] {
  return Array.from({ length: 48 }, (_, index) => {
    const angle = (index / 48) * Math.PI * 2;
    const a = radius * Math.cos(angle);
    const b = radius * Math.sin(angle);
    const [x, y, z] = middle;
    return project(axis === 'z' ? [x + a, y + b, z] : [x, y + a, z + b]);
  });
}

function cylinder(project: Project, from: Vec, length: number, radius: number, axis: 'x' | 'z'): Shape[] {
  const end: Vec = axis === 'z' ? [from[0], from[1], from[2] + length] : [from[0] + length, from[1], from[2]];
  const far = ring(project, from, radius, axis);
  const near = ring(project, end, radius, axis);
  return [
    { kind: 'side', d: path(hull([...far, ...near])) },
    { kind: 'top', d: path(near) },
  ];
}

/** The half of a band round a lying cylinder that faces the viewer. */
function band(project: Project, [x, y, z]: Vec, radius: number): Shape {
  const points: Point[] = [];
  for (let step = 0; step <= 16; step += 1) {
    const angle = -Math.PI / 4 + (step / 16) * Math.PI;
    points.push(project([x, y + radius * Math.cos(angle), z + radius * Math.sin(angle)]));
  }
  return { kind: 'line', d: path(points, false) };
}

export const LEVELS = { tray: 0, board: 50, lamp: 104 };

/** Where the callout of a part touches it, at the board's own height. */
export const ANCHORS: Record<string, Vec> = {
  'part-r1': [38, 36, 20],
  'part-r3': [84, 16, 9],
  'part-c2': [90, 54, 25],
};

function tray(project: Project, z: number): Solid {
  const { long, deep, tray: high } = SIZE;
  const wall = 4;
  const top = z + high;
  const floor = z + 3;
  const line = (points: Vec[]) => path(points.map(project), points.length > 2);
  return {
    part: null,
    shapes: [
      ...box(project, [0, 0, z], [long, deep, high]),
      {
        kind: 'front',
        d: line([
          [wall, wall, top],
          [long - wall, wall, top],
          [long - wall, deep - wall, top],
          [wall, deep - wall, top],
        ]),
      },
      { kind: 'line', d: line([[wall, wall, top], [wall, wall, floor]]) },
      {
        kind: 'faint',
        d: path(
          (
            [
              [wall, deep - wall - (high - 3), floor],
              [wall, wall, floor],
              [long - wall - (high - 3), wall, floor],
            ] as Vec[]
          ).map(project),
          false,
        ),
      },
    ],
  };
}

function board(project: Project, z: number): Solid[] {
  const { long, deep, board: thick } = SIZE;
  const top = z + thick;
  const inset = 5;
  const lines: Shape[] = (
    [
      [[14, 32, top], [20, 32, top]],
      [[14, 40, top], [20, 40, top]],
      [[56, 28, top], [62, 28, top], [62, 16, top], [66, 16, top]],
      [[56, 40, top], [72, 40, top], [80, 54, top], [84, 54, top]],
      [[102, 16, top], [108, 16, top], [108, 54, top], [99, 54, top]],
      [[38, 52, top], [38, 66, top], [90, 66, top], [90, 63, top]],
    ] as Vec[][]
  ).map((points) => ({ kind: 'faint', d: path(points.map(project), false) }));
  const holes: Shape[] = [
    [8, 8],
    [long - 8, 8],
    [long - 8, deep - 8],
    [8, deep - 8],
  ].map(([x, y]) => ({ kind: 'line', d: path(ring(project, [x!, y!, top], 2.4, 'z')) }));
  const fins: Shape[] = [];
  for (let fin = 0; fin < 5; fin += 1) fins.push(...box(project, [22 + fin * 7, 20, top + 7], [3, 32, 9]));
  return [
    {
      part: null,
      shapes: [
        ...box(project, [inset, inset, z], [long - 2 * inset, deep - 2 * inset, thick]),
        ...lines,
        ...holes,
        ...box(project, [8, 28, top], [7, 18, 8]),
      ],
    },
    { part: 'part-r1', shapes: [...box(project, [20, 18, top], [36, 36, 7]), ...fins] },
    {
      part: 'part-r3',
      shapes: [
        { kind: 'line', d: path([project([66, 16, top]), project([66, 16, top + 5]), project([72, 16, top + 5])], false) },
        ...cylinder(project, [72, 16, top + 5], 24, 4.5, 'x'),
        ...[77, 81, 85, 91].map((x) => band(project, [x, 16, top + 5], 4.5)),
        { kind: 'line', d: path([project([96, 16, top + 5]), project([102, 16, top + 5]), project([102, 16, top])], false) },
      ],
    },
    {
      part: 'part-c2',
      shapes: [
        ...cylinder(project, [90, 54, top], 22, 9, 'z'),
        { kind: 'line', d: path([project([84, 54, top + 22]), project([96, 54, top + 22])], false) },
        { kind: 'line', d: path([project([90, 48, top + 22]), project([90, 60, top + 22])], false) },
      ],
    },
  ];
}

function lamp(project: Project, z: number): Solid {
  const middle: Vec = [SIZE.long / 2, SIZE.deep / 2, z];
  const [x, y] = middle;
  const lights: Shape[] = Array.from({ length: 12 }, (_, index) => {
    const angle = (index / 12) * Math.PI * 2;
    return {
      kind: 'line',
      d: path(ring(project, [x + 25 * Math.cos(angle), y + 25 * Math.sin(angle), z + 8], 2.6, 'z')),
    };
  });
  return {
    part: null,
    shapes: [
      ...cylinder(project, middle, 8, SIZE.lamp, 'z'),
      { kind: 'line', d: path(ring(project, [x, y, z + 8], 30, 'z')) },
      { kind: 'line', d: path(ring(project, [x, y, z + 8], 18, 'z')) },
      ...lights,
      { kind: 'faint', d: path(ring(project, [x, y, z + 8], 6, 'z')) },
    ],
  };
}

export const EXPLODED: readonly Solid[] = [
  tray(isometric, LEVELS.tray),
  ...board(isometric, LEVELS.board),
  lamp(isometric, LEVELS.lamp),
];

/** The lines the pieces slide along when they go together. Lower ones are hidden behind what is above. */
export const GUIDES: ReadonlyArray<{ after: 'tray' | 'board'; d: string }> = [
  ...([[8, 72], [112, 8], [112, 72]] as const).map(([x, y]) => ({
    after: 'tray' as const,
    d: path([isometric([x, y, SIZE.tray]), isometric([x, y, LEVELS.board])], false),
  })),
  ...([[60, 74], [94, 40], [26, 40]] as const).map(([x, y]) => ({
    after: 'board' as const,
    d: path([isometric([x, y, LEVELS.board + SIZE.board]), isometric([x, y, LEVELS.lamp])], false),
  })),
];

/** The room the exploded view takes, in its own units. */
export const BOUNDS = { left: -70, right: 106, top: -90, bottom: 101 };


const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

/** The board from above. */
export const PLAN: readonly Solid[] = [
  {
    part: null,
    shapes: [
      { kind: 'top', d: rect(5, 5, 110, 70) },
      ...[
        [14, 32, 20, 32],
        [14, 40, 20, 40],
      ].map(([a, b, c, d]) => ({ kind: 'faint' as const, d: `M${a} ${b}L${c} ${d}` })),
      { kind: 'faint', d: 'M56 28H62V16H66M56 40H72L80 54H84M102 16H108V54H99M38 54V66H90V63' },
      { kind: 'line', d: [circle(8 + 2, 10, 2.4), circle(110, 10, 2.4), circle(110, 70, 2.4), circle(10, 70, 2.4)].join('') },
      { kind: 'front', d: rect(8, 28, 7, 18) },
    ],
  },
  {
    part: 'part-r1',
    shapes: [
      { kind: 'front', d: rect(20, 18, 36, 36) },
      ...[0, 1, 2, 3, 4].map((fin) => ({ kind: 'side' as const, d: rect(22 + fin * 7, 20, 3, 32) })),
    ],
  },
  {
    part: 'part-r3',
    shapes: [
      { kind: 'line', d: 'M66 16H72M96 16H102' },
      { kind: 'side', d: rect(72, 11.5, 24, 9) },
      { kind: 'line', d: 'M77 11.500v9M81 11.500v9M85 11.500v9M91 11.500v9' },
    ],
  },
  {
    part: 'part-c2',
    shapes: [
      { kind: 'side', d: circle(90, 54, 9) },
      { kind: 'line', d: 'M84 54H96M90 48V60' },
    ],
  },
];

/** The lamp put together, from the front. */
export const FRONT: readonly Solid[] = [
  {
    part: null,
    shapes: [
      { kind: 'front', d: rect(0, -16, 120, 16) },
      { kind: 'top', d: rect(5, -20, 110, 1.6) },
      { kind: 'side', d: rect(8, -28, 7, 8) },
    ],
  },
  { part: 'part-r3', shapes: [{ kind: 'side', d: rect(72, -29.5, 24, 9) }, { kind: 'line', d: 'M66 -20V-25H72M96 -25H102V-20' }] },
  {
    part: 'part-r1',
    shapes: [
      { kind: 'front', d: rect(20, -27, 36, 7) },
      ...[0, 1, 2, 3, 4].map((fin) => ({ kind: 'side' as const, d: rect(22 + fin * 7, -36, 3, 9) })),
    ],
  },
  { part: 'part-c2', shapes: [{ kind: 'side', d: rect(81, -42, 18, 22) }] },
  {
    part: null,
    shapes: [
      { kind: 'top', d: rect(26, -58, 68, 8) },
      { kind: 'faint', d: 'M30 -50V-20M90 -50V-42' },
    ],
  },
];
