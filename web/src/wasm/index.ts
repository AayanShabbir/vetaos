/**
 * The maths of rust/veta-fit and rust/veta-analyze for the screens. One worker for the whole app, started
 * with the first question; each module is loaded with the first question that needs it.
 */
import { createClient } from './client';
import { makeUseBody } from './useBody';

const app = createClient();
export const {
  bodyDay,
  bodyState,
  bodyPreview,
  bodyHistory,
  bodyOverview,
  holdEvents,
  fingerprint,
  criticalPath,
  forecast,
  risk,
  blast,
} = app;

export const useBody = makeUseBody(app.bodyOverview);

export { createClient, type RustMaths } from './client';

export type { BodyShown } from './useBody';
export { FIT_REASONS, overviewBody, toBodyState, unknownOverview } from './adapters';
export type { HeldEvents } from './client';
export type * from './types';
