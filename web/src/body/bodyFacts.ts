import type { BodyState, RegionState, Source } from './bodyTypes';

const UNKNOWN = 'Unknown';

/** A share as it may be shown: 0..1, or null when it is missing or not a number. */
export const share = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : null;

export const percent = (value: number | null): string => {
  const known = share(value);
  return known === null ? UNKNOWN : `${Math.round(known * 100)}%`;
};

/** How long ago, in the largest whole unit. */
export function ago(at: string | null, now: number): string {
  const then = at === null ? NaN : Date.parse(at);
  if (Number.isNaN(then)) return UNKNOWN;
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 172_800) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} days ago`;
}

const SOURCE_WORDS: Record<Source['state'], string> = {
  live: 'LIVE',
  stale: 'STALE',
  sample: 'SAMPLE',
  unknown: 'UNKNOWN',
};
export const sourceWord = (source: Source): string => SOURCE_WORDS[source.state];

/** The source in one short line. An old reading always says how old it is. */
export function sourceLine(source: Source, now: number): string {
  const word = sourceWord(source);
  if (source.state !== 'stale') return word;
  const age = ago(source.asOf, now);
  return age === UNKNOWN ? `${word} · age unknown` : `${word} · ${age.replace(' ago', '')}`;
}

export const strainWord = (region: RegionState): string => {
  if (region.injured) return 'Injured';
  const known = share(region.strain);
  if (known === null) return UNKNOWN;
  // By the number as it is shown, so 50% never has two different words.
  const strain = Math.round(known * 100) / 100;
  if (strain < 0.2) return 'Rested';
  if (strain < 0.5) return 'Light';
  return strain < 0.75 ? 'Loaded' : 'High';
};

export function overallText(state: BodyState): string {
  const { recovered, strain, usual } = state.overall;
  const range = usual ? `, usual ${percent(usual[0])} to ${percent(usual[1])}` : '';
  return `Recovered ${percent(recovered)}. Strain ${percent(strain)}${range}. Estimate.`;
}
