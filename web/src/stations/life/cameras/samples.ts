import type { WaterfallLane } from '../../../components/deck';

/**
 * Example readings for the Cameras graphics. No camera made them: a seeded formula does, so every
 * picture is the same each time. They are shown under SAMPLE only.
 */

/** Cells of the 16 by 9 field a zone covers, first and last included. */
interface Zone {
  id: string;
  label: string;
  x: readonly [number, number];
  y: readonly [number, number];
}

/** Hours after the start, zone, height out of 100, minutes until it has died down. */
type Movement = readonly [at: number, zone: string, height: number, minutes: number];

export interface SampleCamera {
  id: string;
  zones: readonly Zone[];
  movements: readonly Movement[];
  /** Hours after the start without any reading. */
  gap?: readonly [number, number];
}

const HOUR = 3_600_000;
export const STEP = 300_000;
export const SLOT = 1_800_000;
export const FROM = Date.UTC(2026, 0, 13, 18);
export const TO = FROM + 24 * HOUR;

const FIELD = { wide: 16, high: 9 };

export const SAMPLE_CAMERAS: readonly SampleCamera[] = [
  {
    id: 'front-entry',
    zones: [
      { id: 'door', label: 'Door', x: [6, 9], y: [2, 6] },
      { id: 'steps', label: 'Steps', x: [4, 11], y: [7, 8] },
      { id: 'window', label: 'Window', x: [11, 14], y: [2, 5] },
      { id: 'path', label: 'Path', x: [0, 4], y: [5, 8] },
    ],
    movements: [
      [0.7, 'path', 48, 15],
      [0.8, 'steps', 62, 15],
      [0.9, 'door', 57, 20],
      [3.4, 'window', 31, 25],
      [6.2, 'path', 22, 10],
      [12.6, 'path', 34, 10],
      [13.7, 'door', 74, 20],
      [13.8, 'steps', 81, 20],
      [13.9, 'path', 58, 15],
      [16.1, 'window', 28, 30],
      [19.3, 'path', 52, 15],
      [19.4, 'steps', 66, 20],
      [20, 'door', 88, 25],
      [20.05, 'steps', 93, 25],
      [20.1, 'path', 71, 20],
      [22.6, 'door', 59, 15],
      [22.7, 'steps', 47, 15],
      [23.2, 'window', 38, 30],
    ],
  },
  {
    id: 'side-gate',
    zones: [
      { id: 'gate', label: 'Gate', x: [6, 9], y: [3, 6] },
      { id: 'passage', label: 'Passage', x: [5, 10], y: [6, 8] },
      { id: 'bins', label: 'Bins', x: [1, 4], y: [5, 8] },
      { id: 'fence', label: 'Fence', x: [11, 15], y: [2, 6] },
    ],
    movements: [
      [1.2, 'fence', 26, 60],
      [4.2, 'passage', 36, 10],
      [4.3, 'bins', 44, 15],
      [12.9, 'gate', 79, 15],
      [13, 'passage', 63, 15],
      [13.1, 'bins', 84, 25],
      [15.2, 'fence', 33, 80],
      [17.6, 'fence', 41, 90],
      [18.7, 'gate', 45, 15],
      [18.8, 'passage', 52, 15],
      [21.2, 'fence', 37, 60],
      [22.1, 'gate', 68, 20],
      [22.2, 'passage', 61, 20],
    ],
    gap: [9, 10.2],
  },
];

/** A number from 0 to 1 that is always the same for the same place. */
function noise(...at: number[]): number {
  let hash = 2166136261;
  for (const part of at) hash = Math.imul(hash ^ (part + 101), 16777619);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function read(camera: SampleCamera, zone: number, step: number): number | null {
  const hour = (step * STEP) / HOUR;
  if (camera.gap && hour >= camera.gap[0] && hour < camera.gap[1]) return null;
  let value = Math.max(0, noise(zone, step, camera.id.length) * 12 - 9);
  for (const [at, id, height, minutes] of camera.movements) {
    if (id !== camera.zones[zone]!.id) continue;
    const late = (hour - at) * 60;
    if (late < -STEP / 60_000 || late > minutes * 3) continue;
    const rough = 0.8 + 0.2 * noise(step, zone, height);
    value = Math.max(value, height * rough * Math.exp(-Math.max(0, late) / minutes));
  }
  return Math.round(value);
}

const STEPS = (TO - FROM) / STEP;

export const LANES: Record<string, readonly WaterfallLane[]> = Object.fromEntries(
  SAMPLE_CAMERAS.map((camera) => [
    camera.id,
    camera.zones.map((zone, row) => ({
      id: zone.id,
      label: zone.label,
      readings: Array.from({ length: STEPS }, (_, step) => ({
        t: FROM + step * STEP,
        value: read(camera, row, step),
      })),
    })),
  ]),
);

/** The highest reading, or null when nothing was read at all. A missing reading is not a zero. */
export function highest(readings: ReadonlyArray<{ value: number | null }>): number | null {
  const known = readings.flatMap(({ value }) => (value === null ? [] : [value]));
  return known.length ? Math.max(...known) : null;
}

export interface SampleFrame {
  id: string;
  time: string;
  /** Highest reading of each zone in this half hour, null when nothing was read. */
  zones: ReadonlyArray<{ label: string; value: number }> | null;
  top: { label: string; value: number } | null;
  /** The cells that moved, as one path for each of three strengths, in a 160 by 90 field. */
  cells: readonly [string, string, string];
}

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

function drawCells(camera: SampleCamera, slot: number, values: readonly number[]) {
  const paths: [string, string, string] = ['', '', ''];
  for (let y = 0; y < FIELD.high; y += 1) {
    for (let x = 0; x < FIELD.wide; x += 1) {
      let here = 0;
      camera.zones.forEach((zone, index) => {
        if (x < zone.x[0] || x > zone.x[1] || y < zone.y[0] || y > zone.y[1]) return;
        const middleX = zone.x[0] + noise(slot, index, 1) * (zone.x[1] - zone.x[0]);
        const middleY = zone.y[0] + noise(slot, index, 2) * (zone.y[1] - zone.y[0]);
        const away = (x - middleX) ** 2 + (y - middleY) ** 2;
        here = Math.max(here, values[index]! * Math.exp(-away / 3.4));
      });
      const strength = here >= 52 ? 2 : here >= 28 ? 1 : here >= 12 ? 0 : -1;
      if (strength >= 0) paths[strength as 0 | 1 | 2] += `M${x * 10 + 1} ${y * 10 + 1}h8v8h-8z`;
    }
  }
  return paths;
}

/** One frame for each half hour, made from the same readings as the waterfall. */
export const FRAMES: Record<string, readonly SampleFrame[]> = Object.fromEntries(
  SAMPLE_CAMERAS.map((camera) => [
    camera.id,
    Array.from({ length: (TO - FROM) / SLOT }, (_, slot): SampleFrame => {
      const start = FROM + slot * SLOT;
      const highs = LANES[camera.id]!.map((lane) => {
        return highest(lane.readings.filter(({ t }) => t >= start && t < start + SLOT));
      });
      const known = highs.every((value) => value !== null);
      const zones = known
        ? camera.zones.map((zone, index) => ({ label: zone.label, value: highs[index]! }))
        : null;
      return {
        id: `${camera.id}:${slot}`,
        time: clock.format(start),
        zones,
        top: zones ? zones.reduce((best, zone) => (zone.value > best.value ? zone : best)) : null,
        cells: known ? drawCells(camera, slot, highs as number[]) : ['', '', ''],
      };
    }),
  ]),
);
