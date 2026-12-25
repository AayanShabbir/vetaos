import type { StationId } from '../data/shell';

export type BackdropOwner = 'solar' | 'none';

export type SolarFocusTarget =
  | 'earth'
  | 'mars'
  | 'jupiter'
  | 'venus'
  | 'saturn'
  | 'mercury'
  | 'sun'
  | 'overview';

export interface BackdropArbiterInput {
  domain: StationId;
  documentHidden: boolean;
}

/** Life is the only station with a solar view, and that view is the Sun close-up. */
export const SOLAR_FOCUS: SolarFocusTarget = 'sun';

/** Who draws behind the content: the Sun behind Life, and nothing behind any other station. */
export function resolveBackdropOwner({ domain, documentHidden }: BackdropArbiterInput): BackdropOwner {
  return domain === 'life' && !documentHidden ? 'solar' : 'none';
}
