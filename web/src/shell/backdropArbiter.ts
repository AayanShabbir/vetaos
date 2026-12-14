import type { EngineTabId, StationId } from '../data/shell';
import type { EarthBackdropMode } from '../hooks/useOptics';

export type BackdropOwner = 'solar' | 'earth' | 'none';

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
  engineTab: EngineTabId;
  documentHidden: boolean;
  earthBackdrop: EarthBackdropMode;
}

/** Every station shares one backdrop composition; Engine keeps its own tabs. */
export const STATION_BACKDROP_FOCUS: SolarFocusTarget = 'overview';

export function resolveSolarFocus(domain: StationId): SolarFocusTarget {
  // Life is the Sun close-up; the other stations keep the overview. Engine's tabs decide their own backdrop.
  if (domain === 'engine' || domain === 'life') return 'sun';
  return STATION_BACKDROP_FOCUS;
}

export function resolveBackdropOwner(input: BackdropArbiterInput): BackdropOwner {
  if (input.documentHidden) {
    return 'none';
  }
  if (input.domain !== 'engine') {
    return 'solar';
  }
  if (input.engineTab === 'orbital') {
    return 'earth';
  }
  if (input.engineTab === 'overview') {
    return 'solar';
  }
  return input.earthBackdrop === 'on' ? 'earth' : 'none';
}
