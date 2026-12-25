import type { ReactorStages, ReactorState, ReactorTool, ReactorToolState } from './types';

/** Pure numbers and words behind the picture, so the canvas and the list can never disagree. */

export const TAU = Math.PI * 2;
export const MAX_TOOLS = 12;
/** A tool shows one line for each active run up to here; the exact number is always in the text. */
export const MAX_LINES = 8;
const DEG = Math.PI / 180;
const ZERO_SLOT = 7 * DEG;
const UNKNOWN_SLOT = 11 * DEG;
const GAP = 1.1 * DEG;

export interface ArcSlot {
  id: string;
  /** Radians, clockwise from the top. */
  from: number;
  to: number;
  /** False: the length says nothing, because the share is not known. */
  measured: boolean;
}

export interface ArcLayout {
  slots: ArcSlot[];
  /** The part of the ring that stands for 100% of the day's work. 0: nothing is measured. */
  scale: number;
}

const has = (value: number | null): value is number => value !== null && Number.isFinite(value);

/**
 * Shares run clockwise from the top, in the order given. Tools with no work today, or with an unknown share,
 * get a small slot at the end, outside the scale, so that one tick on the ring is always 1%.
 */
export function layoutArcs(all: readonly ReactorTool[]): ArcLayout {
  const tools = all.slice(0, MAX_TOOLS);
  const worked = tools.filter((tool) => has(tool.share) && tool.share > 0);
  const rest = tools.filter((tool) => !worked.includes(tool));
  const allUnknown =
    rest.length > 0 && rest.length === tools.length && rest.every((tool) => !has(tool.share));
  const width = (tool: ReactorTool) =>
    allUnknown ? TAU / rest.length : has(tool.share) ? ZERO_SLOT : UNKNOWN_SLOT;
  const reserved = rest.reduce((sum, tool) => sum + width(tool), 0);
  const sum = worked.reduce((total, tool) => total + tool.share!, 0);
  const scale = worked.length ? TAU - reserved : 0;
  const slots: ArcSlot[] = [];
  const push = (tool: ReactorTool, at: number, size: number) => {
    const gap = Math.min(has(tool.share) ? GAP : GAP * 2.4, size * 0.16);
    slots.push({ id: tool.id, from: at + gap, to: at + size - gap, measured: has(tool.share) });
  };
  let at = 0;
  for (const tool of worked) {
    const size = (tool.share! / Math.max(1, sum)) * scale;
    push(tool, at, size);
    at += size;
  }
  at = TAU - reserved;
  for (const tool of rest) {
    push(tool, at, width(tool));
    at += width(tool);
  }
  return { slots, scale };
}

/** 0 to 1. A log scale: one event a second must be visible beside forty. */
export function brightness(eventsPerSecond: number): number {
  if (!Number.isFinite(eventsPerSecond) || eventsPerSecond <= 0) return 0;
  return Math.min(1, Math.log2(1 + eventsPerSecond) / Math.log2(1 + 24));
}

export const STAGES = [
  { key: 'waiting', label: 'Queued' },
  { key: 'running', label: 'Running' },
  { key: 'checking', label: 'Checking' },
  { key: 'needsYou', label: 'Needs you' },
  { key: 'doneToday', label: 'Done' },
] as const satisfies readonly { key: keyof ReactorStages; label: string }[];

export const CELLS = 18;

/** A stage's marks: a long mark is ten requests, a short one is one. Full at 99; the number itself is always shown. */
export function cellsFor(count: number): { tens: number; units: number } {
  const n = Math.min(99, Math.max(0, Math.floor(count)));
  return { tens: Math.floor(n / 10), units: n % 10 };
}

export type Mark = 'dot' | 'ring' | 'diamond' | 'triangle' | 'dash' | 'question';

export const STATE_WORD: Record<ReactorToolState, string> = {
  running: 'Running',
  idle: 'Idle',
  waiting: 'Needs you',
  failed: 'Failed',
  'signed-out': 'Signed out',
  unknown: 'Not known',
};

/** Worst first. */
const RANK: readonly ReactorToolState[] = [
  'failed',
  'waiting',
  'signed-out',
  'unknown',
  'running',
  'idle',
];
const CORE_WORD: Record<ReactorToolState, { word: string; mark: Mark }> = {
  failed: { word: 'Failed', mark: 'triangle' },
  waiting: { word: 'Waiting', mark: 'diamond' },
  'signed-out': { word: 'Sign-in', mark: 'dash' },
  unknown: { word: 'Unknown', mark: 'question' },
  running: { word: 'Running', mark: 'dot' },
  // Nothing is running: the count is 0, so the word is what there are none of.
  idle: { word: 'Running', mark: 'ring' },
};

export interface Core {
  state: ReactorToolState;
  /** How many the word stands for: "1 Failed", "2 Waiting", "13 Running". A dash when that is not known. */
  count: string;
  word: string;
  mark: Mark;
}

/** Pixels of the core's picture for one outer radius. */
const FACE_UNIT = 2048;

/**
 * What the core has room for, at 12 px or more: the mark and the word, the word, or on a very small machine
 * only the mark. The word is then written beside the source. A letter of Geist Mono is 0.6 of its size wide.
 */
export function coreText(word: string, radius: number) {
  const letter = Math.max(104, (12.2 / Math.max(1, radius)) * FACE_UNIT);
  const width = word.length * letter * 0.6;
  const text = width + letter < 940 ? 'both' : width < 860 ? 'word' : 'mark';
  return { letter, text } as const;
}

/**
 * The worst state on the machine, from the tools and from the counts that no tool explains, and how many are in
 * it. The runs alive are the count only when nothing is worse: "2" above "Failed" must never mean two running.
 */
export function coreOf({ tools, stages, alive }: ReactorState): Core {
  const present = new Set<ReactorToolState>(tools.map((tool) => tool.state));
  if (stages && stages.needsYou > 0) present.add('waiting');
  if (alive === null) present.add('unknown');
  else present.add(alive > 0 ? 'running' : 'idle');
  const state = RANK.find((item) => present.has(item)) ?? 'unknown';
  const inState = tools.filter((tool) => tool.state === state).length;
  let count: number | null = inState;
  if (state === 'waiting') count = Math.max(inState, stages?.needsYou ?? 0);
  else if (state === 'running' || state === 'idle') count = alive;
  else if (state === 'unknown' && alive === null) count = null;
  return { state, count: count === null ? '—' : String(count), ...CORE_WORD[state] };
}

const list = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export interface Fault {
  state: ReactorToolState;
  text: string;
}

export interface Answer {
  /** Who waits for the owner. It is said first. Null: nobody. */
  needs: string | null;
  work: string;
  wrong: Fault[];
}

/** The answers in words: who needs the owner, is it working, on what, and is anything wrong. Worst first. */
export function answerOf(state: ReactorState): Answer {
  const { tools, alive, source, stages } = state;
  const named = (kind: ReactorToolState) =>
    tools.filter((tool) => tool.state === kind).map((tool) => tool.name);
  const waiting = named('waiting');
  const asked = stages?.needsYou ?? 0;
  let needs: string | null = null;
  if (waiting.length) needs = `${list(waiting)} ${waiting.length === 1 ? 'needs' : 'need'} you.`;
  else if (asked > 0) needs = `${plural(asked, 'request')} ${asked === 1 ? 'needs' : 'need'} you.`;

  // A tool that waits for the owner is not working, although its runs are alive.
  const busy = tools.filter((tool) => tool.active > 0 && tool.state !== 'waiting');
  const on = busy.length ? ` on ${list(busy.map((tool) => tool.name))}` : '';
  let work: string;
  if (alive === null) work = 'It is not known if anything is running.';
  else if (alive === 0) work = needs ? 'Nothing is running.' : 'Idle. Nothing is running.';
  else if (!waiting.length) work = `Working: ${plural(alive, 'run')}${on}.`;
  else if (busy.length)
    work = `Working: ${plural(
      busy.reduce((sum, tool) => sum + tool.active, 0),
      'run',
    )}${on}.`;
  else if (stages?.running === 0 && asked >= alive)
    work = `${plural(alive, 'run')} ${alive === 1 ? 'waits' : 'wait'}.`;
  else work = `${plural(alive, 'run')} ${alive === 1 ? 'is' : 'are'} alive.`;
  if (source.state === 'stale') {
    if (needs) needs = `At the last reading: ${needs}`;
    else work = `At the last reading: ${work.charAt(0).toLowerCase()}${work.slice(1)}`;
  }

  const wrong: Fault[] = [];
  const failed = named('failed');
  const out = named('signed-out');
  const unknown = named('unknown');
  if (failed.length) wrong.push({ state: 'failed', text: `${list(failed)} failed` });
  if (out.length)
    wrong.push({
      state: 'signed-out',
      text: `${list(out)} ${out.length === 1 ? 'is' : 'are'} signed out`,
    });
  if (!tools.length) wrong.push({ state: 'unknown', text: 'No tools were read' });
  else if (unknown.length === tools.length)
    wrong.push({ state: 'unknown', text: 'No tool has reported its state' });
  else if (unknown.length)
    wrong.push({ state: 'unknown', text: `The state of ${list(unknown)} is not known` });
  return { needs, work, wrong };
}

/** The words need this much beside the machine, or above it. */
const WORDS = { width: 288, height: 148 } as const;
/** The table with the space before it. */
const TABLE_WIDTH = 664;
/** Under this width there is no room for names beside the ring, only for their marks. */
export const NARROW = 520;
const ROOM = { names: { side: 134, top: 38 }, marks: { side: 26, top: 26 } } as const;

/** The ring's outer radius on a stage of this size, in CSS pixels. */
export function ringRadius(width: number, height: number, marks = width < NARROW): number {
  const { side, top } = marks ? ROOM.marks : ROOM.names;
  return Math.max(marks ? 40 : 72, Math.min(width / 2 - side, height / 2 - top));
}

export interface Arrangement {
  /** The words stand beside the machine, not above it. */
  beside: boolean;
  /** The table is open. */
  table: boolean;
  /** The table stands under the machine, because beside it there is no room. */
  stacked: boolean;
  /** Only marks around the ring, no names. */
  marks: boolean;
}

/**
 * Everything about the layout, from the panel's size and the owner's wish alone. It never reads a width that
 * it changes itself, so it cannot swing back and forth. The words go where the machine stays largest, and the
 * table opens by itself only when that costs nothing.
 */
export function arrange(
  width: number,
  height: number,
  wanted: boolean | null = null,
  compact = false,
): Arrangement {
  if (compact) return { beside: false, table: false, stacked: true, marks: true };
  const besideRing = ringRadius(width - WORDS.width, height);
  const aboveRing = ringRadius(width, height - WORDS.height);
  const beside = besideRing >= aboveRing;
  const room = beside ? width - WORDS.width : width;
  const tall = beside ? height : height - WORDS.height;
  const left = room - TABLE_WIDTH;
  const free = left >= NARROW && ringRadius(left, tall) >= Math.max(besideRing, aboveRing) - 1;
  const table = wanted ?? free;
  const stacked = left < NARROW;
  return { beside, table, stacked, marks: (table && !stacked ? left : room) < NARROW };
}

export const NOT_KNOWN = 'Not known';
export const countText = (value: number) => (Number.isFinite(value) ? String(value) : NOT_KNOWN);
export const rateText = (value: number) =>
  Number.isFinite(value)
    ? `${value >= 10 ? Math.round(value) : Number(value.toFixed(1))}/s`
    : NOT_KNOWN;
export function percentText(value: number | null): string {
  if (!has(value)) return NOT_KNOWN;
  const pct = Math.max(0, value) * 100;
  return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}

/** Local time; with the date when it is another day than the reading. */
export function timeText(iso: string | null, reference: string | null): string {
  const ms = iso === null ? Number.NaN : Date.parse(iso);
  if (!Number.isFinite(ms)) return NOT_KNOWN;
  const at = new Date(ms);
  const time = at.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const day = reference === null ? null : new Date(Date.parse(reference)).toDateString();
  return at.toDateString() === day
    ? time
    : `${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}
