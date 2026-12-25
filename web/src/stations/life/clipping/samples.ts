/**
 * Example material for the Clipping graphics: a sound level, a list of shots and a queue. No file was
 * read. A formula makes the level, so the picture is the same each time. Shown under SAMPLE only.
 */

/** Length of the example source, in seconds. */
export const LENGTH = 144;
/** Sound readings for each second. */
export const RATE = 10;

export type ShotKind = 'open' | 'headland' | 'pier' | 'close' | 'mast' | 'dunes';

export interface Shot {
  from: number;
  kind: ShotKind;
  name: string;
}

export const SHOTS: readonly Shot[] = [
  { from: 0, kind: 'open', name: 'Open water' },
  { from: 22, kind: 'headland', name: 'Headland' },
  { from: 48, kind: 'pier', name: 'Pier' },
  { from: 67, kind: 'close', name: 'Swell' },
  { from: 86, kind: 'mast', name: 'Mast' },
  { from: 112, kind: 'dunes', name: 'Dunes' },
];

export function shotAt(second: number): number {
  let index = 0;
  SHOTS.forEach((shot, at) => {
    if (shot.from <= second) index = at;
  });
  return index;
}

export function hash(...at: number[]): number {
  let value = 2166136261;
  for (const part of at) value = Math.imul(value ^ (part + 173), 16777619);
  value ^= value >>> 13;
  value = Math.imul(value, 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/** How loud each shot is, how fast its swell comes, and how rough it sounds. */
const SOUND: Record<ShotKind, readonly [loud: number, swell: number, rough: number]> = {
  open: [0.34, 9, 0.3],
  headland: [0.46, 7, 0.4],
  pier: [0.55, 5, 0.6],
  close: [0.86, 4, 0.5],
  mast: [0.4, 11, 0.7],
  dunes: [0.24, 13, 0.5],
};

/** Sound level from 0 to 1, `RATE` for each second. */
export const LEVELS: readonly number[] = Array.from({ length: LENGTH * RATE }, (_, index) => {
  const second = index / RATE;
  const shot = SHOTS[shotAt(second)]!;
  const [loud, swell, rough] = SOUND[shot.kind];
  const wave = Math.abs(Math.sin((second * Math.PI) / swell)) ** 1.6;
  const edge = Math.min(1, (second - shot.from) / 0.8 + 0.25);
  const level = loud * (0.28 + 0.72 * wave) * (1 - rough + rough * hash(index, 7)) * edge;
  return Math.min(1, Math.max(0.02, level));
});

export type StageState = 'done' | 'waits' | 'next';

export const STAGES = ['Cut', 'Render', 'Rights', 'Approval', 'Copy'] as const;

export interface QueueItem {
  id: string;
  title: string;
  length: string;
  /** How far it is, one for each of `STAGES`. */
  stages: readonly StageState[];
  /** What it waits for, in words. */
  waits: string;
}

export const QUEUE: readonly QueueItem[] = [
  {
    id: 'coastal-3',
    title: 'Coastal cut v3',
    length: '01:36',
    stages: ['done', 'waits', 'next', 'next', 'next'],
    waits: 'Interrupted, partial kept. Your consent to replay the render',
  },
  {
    id: 'pier-1',
    title: 'Pier short v1',
    length: '00:19',
    stages: ['done', 'done', 'waits', 'next', 'next'],
    waits: 'Your approval of the source licence',
  },
  {
    id: 'swell-1',
    title: 'Swell loop v1',
    length: '00:12',
    stages: ['waits', 'next', 'next', 'next', 'next'],
    waits: 'An out point',
  },
];
