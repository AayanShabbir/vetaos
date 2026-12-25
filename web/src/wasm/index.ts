/**
 * The maths of rust/veta-fit and rust/veta-analyze for the screens. One worker for the whole app, started
 * with the first question; each module is loaded with the first question that needs it.
 */
import { createClient } from './client';

export const {
  bodyDay,
  bodyState,
  bodyPreview,
  bodyHistory,
  holdEvents,
  fingerprint,
  criticalPath,
  forecast,
  risk,
  blast,
} = createClient();

export { createClient, type RustMaths } from './client';

export { FIT_REASONS, toBodyState } from './adapters';
export type { HeldEvents } from './client';
export type * from './types';
