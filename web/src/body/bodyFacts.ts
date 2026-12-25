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

export const strainWord = (region: RegionState): string => {
  if (region.injured) return 'Injured';
  const strain = share(region.strain);
  if (strain === null) return UNKNOWN;
  if (strain < 0.2) return 'Rested';
  if (strain < 0.5) return 'Light';
  return strain < 0.75 ? 'Loaded' : 'High';
};

export function overallText(state: BodyState): string {
  const { recovered, strain, usual } = state.overall;
  const range = usual ? `, usual ${percent(usual[0])} to ${percent(usual[1])}` : '';
  return `Recovered ${percent(recovered)}. Strain ${percent(strain)}${range}. Estimate.`;
}
