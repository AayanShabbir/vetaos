import type { StationId } from '../../data/shell';

export const modules = [
  'life',
  'school',
  'fitness',
  'money',
  'knowledge',
  'engine',
  'settings',
] as const;
export type ModuleId = StationId;
export const states = ['offline', 'idle', 'listening', 'thinking', 'speaking', 'alert'] as const;
export type AvatarState = (typeof states)[number];
export interface AvatarProps {
  state: AvatarState;
  level?: number;
  visemes?: { open: number; wide: number; round: number };
  modules?: readonly ModuleId[];
  toolCalls?: number;
  label?: string;
}

export const unit = (v = 0) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
export const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);
export const angles = [112, 65, 18, -25, -60, -123, -183] as const;
export const tick = (i: number) => (angles[i]! * Math.PI) / 180;

export function destinations(data: AvatarProps) {
  const ids = data.modules ?? [];
  const count = Number.isFinite(data.toolCalls)
    ? Math.min(16384, Math.max(0, Math.floor(data.toolCalls!)))
    : 0;
  return data.state === 'thinking' && ids.length
    ? Array.from({ length: count }, (_, i) => ids[i % ids.length]!)
    : [];
}

export function readPose(data: AvatarProps) {
  const v = data.visemes;
  return [
    ...states.map((state) => Number(data.state === state)),
    unit(data.level),
    unit(v?.open ?? data.level),
    unit(v?.wide),
    unit(v?.round),
    ...modules.map((id) => Number(data.modules?.includes(id) ?? false)),
  ];
}

// One instanced draw. Each grain has a centre, surface frame, shape masks and
// material parameters. Collar, dissolving columns and flight paths are analytic.
export function portrait(bytes: ArrayBuffer) {
  if (bytes.byteLength !== 584000) throw new Error('Invalid portrait length');
  const raw = new DataView(bytes);
  const batch = () => ({
    centres: [] as number[],
    frames: [] as number[],
    masks: [] as number[],
    finish: [] as number[],
  });
  const fine = batch(),
    coarse = batch();
  let seed = 90573;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function add(
    kind: number,
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    size: number,
    tone: number,
    aux = 0,
    bits = 0,
  ) {
    const { centres, frames, masks, finish } = kind === 2 && size > 1.25 ? coarse : fine;
    centres.push(x, y, z, kind);
    frames.push(nx, ny, nz, size);
    masks.push((bits & 7) / 7, ((bits >> 3) & 7) / 7, ((bits >> 6) & 7) / 7, ((bits >> 9) & 7) / 7);
    finish.push(tone, random(), random(), aux);
  }
  for (let i = 0; i < bytes.byteLength; i += 10) {
    const x = raw.getUint16(i, true),
      y = raw.getUint16(i + 2, true),
      z = raw.getUint16(i + 4, true);
    const a = raw.getUint8(i + 6) / 127.5 - 1,
      b = raw.getUint8(i + 7) / 127.5 - 1;
    const h = 1 - Math.abs(a) - Math.abs(b),
      u = Math.max(-h, 0);
    add(
      0,
      (x & 4095) / 12 - 192,
      (y & 4095) / 12 - 192,
      (z & 4095) / 12 - 192,
      a - Math.sign(a) * u,
      b - Math.sign(b) * u,
      h,
      raw.getUint8(i + 8) / 48,
      raw.getUint8(i + 9) / 255,
      0,
      (x >> 12) | ((y >> 12) << 4) | ((z >> 12) << 8),
    );
  }
  for (const side of [-1, 1]) {
    // Standing collar. The two dipped edges meet at a centre clasp.
    for (let i = 0; i < 150; i++) {
      const a = ((i + 0.5) / 150) * 1.95;
      for (let j = 0; j < 55; j++) {
        const t = j / 54,
          radius = 57 + t * t * 23;
        const bevel = j === 0 || j === 3 || (j === 43 && i < 68) || (i === 2 && j < 40);
        const panel = i < 5 || j < 4 || (i > 74 && i < 81);
        add(
          1,
          side * radius * Math.sin(a),
          -104 - 27 * Math.cos(a) - t * 54 + Math.sin(a) * t * 10,
          -65 + radius * Math.cos(a),
          side * Math.sin(a),
          0.15 + t * 0.5,
          Math.cos(a),
          bevel ? 1.25 : 1.12,
          bevel ? 1.12 : panel ? 0.45 : 0.23 + 0.08 * Math.cos(a * 10),
          j,
        );
      }
    }
    // Shoulder mantle falls away into vertical strings of different lengths.
    for (let i = 0; i < 575; i++) {
      const x = side * (random() * 210),
        out = Math.abs(x) / 210;
      const depth = random(),
        z = 46 - 149 * depth - 46 * out;
      const y =
        -168 -
        39 * out ** 1.75 +
        15 * Math.sin(depth * Math.PI) +
        20 * Math.exp(-((out - 0.21) ** 2) / 0.02);
      const end = 10 + random() * 55;
      for (let j = 0; j < end; j += 1.8 + random() * 1.6) {
        if (random() < 0.08 + j * 0.009 + out ** 4 * 0.6) continue;
        add(
          2,
          x,
          y - j,
          z,
          side * out,
          1 - j / 40,
          1 - depth,
          0.48 + random() * 1.85,
          (0.24 + 0.7 * random()) * (1 - j / 85) * (1 - out ** 4),
          random(),
        );
      }
    }
    for (let i = 0; i < 112; i++) {
      const x = side * (62 + random() * 52),
        top = 60 - random() * 135;
      for (let j = 0; j < 100; j += 2 + random() * 6) {
        if (random() < (Math.abs(x) - 60) / 59) continue;
        add(
          2,
          x,
          top - j,
          -94 - random() * 12,
          side,
          0.45,
          0.6,
          0.38 + random() * 1.26,
          random() * 0.76,
          random(),
        );
      }
    }
    add(3, side * 31, -1, 15, 0, 0, 1, 1, 1);
  }
  // Pearl inlay along the ridge of the shoulder armour. Break up at the
  // outer edge instead of ending on a hard rectangular crop.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 210; i++) {
      const t = i / 210;
      for (let row = 0; row < 15; row++) {
        const x = side * (59 + 132 * t + row * 0.38);
        const y = -138 - 50 * t ** 0.68 - row * 1.24;
        if (random() < t ** 2 * 0.75 + row * 0.024) continue;
        const trim = row === 0 || row === 3 || i % 43 === 0;
        add(
          2,
          x,
          y,
          -44 + row * 5,
          side * 0.38,
          1 - row * 0.055,
          0.5,
          trim ? 0.94 : 1.38,
          (trim ? 1.15 : 0.23 + random() * 0.27) * (1 - 0.76 * t),
          0.22,
        );
      }
    }
  }
  for (let i = 0; i < 1100; i++)
    add(4, 0, 0, 0, 0, 0, 1, 0.38 + random() * 1.58, random(), i / 1100);
  // The inner rail is recessed, so parallax exposes it only through the
  // opening panels. Cross-ribs keep the opening legible on dark displays.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 96; i++) {
      const y = 22 + i * 0.94;
      for (let j = 0; j < 19; j++) {
        const x = 62 - 0.38 * y + j;
        const z = 11 - 0.009 * (y - 32) ** 2 - 0.009 * x * x;
        const rail = j === 5 || j === 10 || j === 16;
        add(
          5,
          s * x,
          y,
          z,
          0,
          0,
          1,
          rail ? 0.88 : 1.06,
          rail ? 0.55 : i % 7 === 0 ? 0.28 : 0.085,
          i / 96,
        );
      }
    }
  }
  return { fine, coarse, random };
}

type Point = [number, number, number];

// Narrow screen-facing ribbons, with arclength-like coordinates along each
// lock. Strands share a guide but not a phase, width, or highlight.
export function coiffure(random: () => number) {
  const points: number[] = [],
    strand: number[] = [],
    indices: number[] = [];
  function curve(guide: Point[], width: number, light: number, group: number) {
    const count = (guide.length - 1) * 7,
      phase = random();
    for (let i = 0; i <= count; i++) {
      const u = i / count,
        f = u * (guide.length - 1),
        k = Math.floor(f),
        t = f - k;
      const get = (offset: number) => guide[Math.min(guide.length - 1, Math.max(0, k + offset))]!;
      const [a, b, c, d] = [-1, 0, 1, 2].map(get) as [Point, Point, Point, Point];
      const p = b.map(
        (v, m) =>
          v +
          0.5 *
            t *
            (c[m]! -
              a[m]! +
              t * (2 * a[m]! - 5 * v + 4 * c[m]! - d[m]! + t * (3 * (v - c[m]!) + d[m]! - a[m]!))),
      );
      const n = points.length / 3;
      if (i) indices.push(n - 2, n - 1, n, n, n - 1, n + 1);
      for (const side of [-1, 1]) {
        points.push(...p);
        strand.push(side * width, u, light, group + phase * 0.99);
      }
    }
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < 185; j++) {
      const t = random(),
        f = random() * 4,
        lift = random() * 9,
        q = random();
      curve(
        [
          [s * (t * 65), 62 - t * t * 44 + f + Math.sin(7 * t) * 2, 20 - 40 * t * t],
          [s * (73 * t) - 8, 87 - 40 * t * t + f, 11 - 38 * t * t + lift],
          [s * (74 * t) - 6, 110 - 44 * t * t + lift, -13 - 24 * t],
          [s * (7 + 52 * t), 121 - 23 * t * t + lift * 0.5, -56],
          [s * (12 + 12 * t), 125 + f, -86],
        ],
        0.14 + q * 0.42,
        0.12 + q ** 4 * 0.66,
        0,
      );
    }
    for (let j = 0; j < 55; j++) {
      const t = random(),
        q = random();
      curve(
        [
          [s * (66 + t * 6), -35 + t * 59, -64],
          [s * (77 + t * 4), 26 + t * 26, -52],
          [s * (62 + t * 9), 78 + t * 11, -60],
          [s * 22, 119, -82],
        ],
        0.16 + q * 0.42,
        0.13 + q ** 5 * 0.58,
        0,
      );
    }
  }
  for (let j = 0; j < 190; j++) {
    const a = random() * Math.PI * 2,
      r = 10 + random() * 26,
      q = random(),
      guide: Point[] = [];
    for (let k = 0; k <= 14; k++) {
      const b = (k / 14) * Math.PI * 2;
      const radius = r + 8 * Math.cos(a + 2 * b);
      guide.push([
        radius * Math.cos(b) + 7 * Math.sin(b),
        136 + radius * 0.67 * Math.sin(b) + 6 * Math.cos(a + b),
        -78 + 20 * Math.sin(a + 2 * b) + 8 * Math.cos(b),
      ]);
    }
    curve(guide, 0.2 + q * 0.45, 0.09 + q ** 4 * 0.7, 1);
  }
  for (let i = 0; i < 66; i++) {
    const t = random(),
      q = random();
    curve(
      [
        [-29, 126, -62],
        [-30 + t * 12, 142, -55],
        [-18 + t * 25, 151, -49],
        [4 + t * 21, 146, -43],
        [26, 130 + t * 10, -46],
        [18, 123, -49],
      ],
      0.26 + q * 0.37,
      0.16 + q ** 4 * 0.65,
      1,
    );
  }
  for (let j = 0; j < 32; j++) {
    const q = random(),
      t = random() * 6;
    curve(
      [
        [52 + t, 46, 1],
        [69 + t, 32, -3],
        [71 + t, 3, 5],
        [64 + t, -26, 16],
        [69 + t, -54, 21],
        [83 + t, -81, 13],
        [82 + t, -107, 8],
        [73 + t * 0.3, -133, 12],
      ],
      0.13 + q * 0.34,
      0.16 + q ** 5 * 0.84,
      2,
    );
  }
  return { points, strand, indices };
}
