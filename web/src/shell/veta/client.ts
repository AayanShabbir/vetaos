import type { StationId } from '../../data/shell';

/** What Veta is doing. The avatar and the state line both read this one value. */
export type VetaState = 'offline' | 'idle' | 'thinking' | 'working' | 'speaking' | 'waiting' | 'failed';

/** The states an answer can be in while it runs. */
export type VetaRunState = Extract<VetaState, 'thinking' | 'working' | 'speaking' | 'waiting'>;

/** Where the owner is when the question is asked. */
export interface VetaScreen {
  /** "veta" when her page was opened by its address and no screen is below it. */
  station: StationId | 'veta';
  tab: string;
  label: string;
  path: string;
}

export interface VetaSource {
  id: string;
  label: string;
  /** A place inside VetaOS, for example "/engine/plan". Anything else is shown but does not open. */
  path: string;
}

export interface VetaAction {
  confirmId: string;
  say: string;
  /** Each thing that will change, in plain words. */
  changes: readonly string[];
}

export type VetaDelta =
  | { type: 'state'; state: VetaRunState }
  | { type: 'text'; text: string }
  | { type: 'source'; source: VetaSource }
  | { type: 'tool_start'; id: string; module: string; tool: string }
  | { type: 'tool_end'; id: string; module: string; ok: boolean; say?: string }
  | { type: 'action'; action: VetaAction }
  | { type: 'done' }
  | { type: 'error'; code: string; say: string };

export type VetaDecision = { ok: true } | { ok: false; say: string };

export interface VetaClient {
  /** How far the answers can be trusted. Shown beside her state. */
  readonly feed: 'LIVE' | 'STALE' | 'SAMPLE' | 'UNKNOWN';
  /** Why nobody can answer: the end of the sentence "Offline: …". Leave it out when a brain is connected. */
  readonly offline?: string;
  /** An error as the first delta means that the message was never taken in. */
  ask(text: string, screen: VetaScreen, signal: AbortSignal): AsyncIterable<VetaDelta>;
  /** Without this, a prepared action can be read and cancelled but not confirmed. */
  decide?(confirmId: string, decision: 'confirm' | 'cancel'): Promise<VetaDecision>;
}

export const NO_BRAIN = 'Veta has no brain connected yet.';

/** The only client that exists for now. */
export const offlineClient: VetaClient = {
  feed: 'UNKNOWN',
  offline: 'no brain connected yet',
  async *ask() {
    yield { type: 'error', code: 'no_brain', say: NO_BRAIN };
  },
};
