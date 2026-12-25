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

/** Life is the only station with a solar view, and that view is the Sun close-up. */
export const SOLAR_FOCUS: SolarFocusTarget = 'sun';

/**
 * Who draws behind the content. Every station stands on the plain window ground except Life (its Sun)
 * and the Engine Map (its Earth). `earthBackdrop` stays in the input for the callers that store it.
 */
export function resolveBackdropOwner(input: BackdropArbiterInput): BackdropOwner {
  if (input.documentHidden) return 'none';
  if (input.domain === 'life') return 'solar';
  if (input.domain === 'engine' && input.engineTab === 'orbital') return 'earth';
  return 'none';
}
