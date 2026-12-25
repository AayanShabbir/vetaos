import type { Tone } from '../kit/kit';

export type SourceState = 'live' | 'stale' | 'sample' | 'unknown';

/** Where the data of a panel comes from, and how fresh it is. */
export type Source = { state: SourceState; asOf: string | null; reason?: string };

/** The kit's tones, plus `run` for what is running at this moment. */
export type DeckTone = Tone | 'run';

/** A state in words. The parts never judge a number: the screen passes the verdict with its word. */
export interface Signal {
  tone: DeckTone;
  word: string;
}

/** A number that was not read is null. It is never 0. */
export type Reading = number | null;

export type Range = readonly [low: number, high: number];

export const TONE_COLOR: Record<DeckTone, string> = {
  ok: 'var(--hv-status-working)',
  run: 'var(--apple-blue-label)',
  wait: 'var(--hv-status-attention)',
  fail: 'var(--hv-status-offline)',
  idle: 'var(--text-tertiary)',
};
