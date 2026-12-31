import {
  parseActionReply,
  parseCreateReply,
  parseListReply,
  parseRequestReply,
  parseResultReply,
  parseToolsReply,
  parseUsageReply,
  parseWatchReply,
  type ActionReply,
  type CreateReply,
  type EngineTools,
  type Reply,
  type RequestBatch,
  type RequestDetail,
  type RequestEvent,
  type RequestKind,
  type RequestPage,
  type RequestResult,
  type UsageDaily,
} from './requestContract';

export type NewRequest = {
  goal: string;
  kind: RequestKind;
  repo: string;
  baseSha: string;
  leadHarness: string;
  harnesses: string[];
  paths: string[];
  maxRuns: number;
  maxMinutes: number;
};

/** What the desktop preload exposes. Every reply is untrusted until it is parsed. */
export type DesktopRequestBridge = {
  create: (request: NewRequest) => Promise<unknown>;
  list: (before: string | null) => Promise<unknown>;
  read: (requestId: string) => Promise<unknown>;
  result: (requestId: string) => Promise<unknown>;
  /** `digest` is the full hash the owner saw. The desktop app refuses when the request has another one by now. */
  approve: (requestId: string, digest: string) => Promise<unknown>;
  watch: (requestId: string, after: string | null) => Promise<unknown>;
  stopBranch: (runId: string) => Promise<unknown>;
  stopRequest: (requestId: string) => Promise<unknown>;
  stopAll: () => Promise<unknown>;
  tools: () => Promise<unknown>;
  usage: (days: number | null) => Promise<unknown>;
};

export type Snapshot<T> = { state: 'live' | 'old'; fetched_at: string; data: T };

/** `last` is what was read before, always marked old. It is never filled in when nothing was read. */
export type RequestRead<T> =
  | Snapshot<T>
  | { state: 'unreachable'; since: string; message: string; last: Snapshot<T> | null }
  | { state: 'unavailable'; last: Snapshot<T> | null }
  | { state: 'denied' }
  | { state: 'rejected'; code: string };

export type WatchUpdate =
  | { state: 'live'; events: RequestEvent[]; ended: boolean }
  | Exclude<RequestRead<never>, Snapshot<never>>;

/** An Engine read that is older than this is an old copy: it can be shown, and nothing is approved on it. */
export const REQUEST_MAX_AGE_MS = 30_000;

export type RequestPolicy = { now: () => number; maxAgeMs: number; retryMs: number };

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

export function createRequestAdapter(bridge: DesktopRequestBridge, policy: RequestPolicy) {
  const lastRead = new Map<string, Snapshot<unknown>>();
  let unreachableSince: string | null = null;
  let accessGeneration = 0;

  // Without access, nothing read earlier may be shown either, whichever call was refused.
  function dropIfDenied<R extends { state: string }>(reply: R): R {
    if (reply.state === 'denied') {
      lastRead.clear();
      accessGeneration += 1;
    }
    return reply;
  }

  async function call<T>(invoke: () => Promise<unknown>, parse: (raw: unknown) => Reply<T>): Promise<Reply<T>> {
    let reply: Reply<T>;
    try {
      reply = parse(await invoke());
    } catch {
      reply = { state: 'unavailable' };
    }
    if (reply.state === 'unreachable') unreachableSince ??= new Date(policy.now()).toISOString();
    // `unavailable` proves nothing about the link, so it does not end an outage.
    else if (reply.state !== 'unavailable') unreachableSince = null;
    return dropIfDenied(reply);
  }

  function failed<T>(reply: Exclude<Reply<T>, { state: 'live' }>, last: Snapshot<T> | null) {
    if (reply.state === 'unreachable') {
      const since = unreachableSince ?? new Date(policy.now()).toISOString();
      return { state: 'unreachable' as const, since, message: `Rig not reachable since ${since}`, last };
    }
    if (reply.state === 'denied' || reply.state === 'rejected') return reply as { state: 'denied' } | { state: 'rejected'; code: string };
    return { state: 'unavailable' as const, last };
  }

  async function read<T>(
    key: string,
    invoke: () => Promise<unknown>,
    parse: (raw: unknown) => Reply<T>,
  ): Promise<RequestRead<T>> {
    const started = accessGeneration;
    const reply = await call(invoke, parse);
    if (reply.state === 'live') {
      const age = policy.now() - Date.parse(reply.fetched_at);
      const snapshot: Snapshot<T> = {
        state: age >= 0 && age <= policy.maxAgeMs ? 'live' : 'old',
        fetched_at: reply.fetched_at,
        data: reply.data,
      };
      // Access was lost while this was on its way, so it may not reach the screen either.
      if (started !== accessGeneration) return { state: 'denied' };
      lastRead.set(key, snapshot);
      return snapshot;
    }
    const last = lastRead.get(key) as Snapshot<T> | undefined;
    return failed(reply, last ? { ...last, state: 'old' } : null);
  }

  // After a thrown or malformed reply nobody knows whether the action happened.
  async function act<T extends ActionReply | CreateReply>(
    invoke: () => Promise<unknown>,
    parse: (raw: unknown) => T,
  ): Promise<T | { state: 'indeterminate' }> {
    try {
      return dropIfDenied(parse(await invoke()));
    } catch {
      return { state: 'indeterminate' };
    }
  }

  const readOne = (requestId: string): Promise<RequestRead<RequestDetail>> =>
    read(`read:${requestId}`, () => bridge.read(requestId), (raw) => parseRequestReply(raw, requestId));

  /**
   * Approves the request the owner saw, and no other: it is read once more, and sent only when it still is a
   * draft with that digest. The digest goes along, so that the desktop app can hold its own read against it.
   */
  async function approve(requestId: string, digest: string): Promise<ActionReply | { state: 'indeterminate' }> {
    const now = await readOne(requestId);
    if (now.state === 'denied' || now.state === 'rejected') return now;
    if (now.state === 'unreachable') return { state: 'unreachable' };
    if (now.state !== 'live') return { state: 'unavailable' };
    if (now.data.digest !== digest) return { state: 'rejected', code: 'digest_changed' };
    if (now.data.state !== 'draft') return { state: 'rejected', code: 'not_draft' };
    return act(() => bridge.approve(requestId, digest), parseActionReply);
  }

  return {
    list: (before: string | null = null): Promise<RequestRead<RequestPage>> =>
      read(`list:${before ?? ''}`, () => bridge.list(before), parseListReply),
    read: readOne,
    result: (requestId: string): Promise<RequestRead<RequestResult>> =>
      read(`result:${requestId}`, () => bridge.result(requestId), (raw) => parseResultReply(raw, requestId)),
    create: (request: NewRequest) => act<CreateReply>(() => bridge.create(request), parseCreateReply),
    approve,
    stopBranch: (runId: string) => act(() => bridge.stopBranch(runId), parseActionReply),
    stopRequest: (requestId: string) => act(() => bridge.stopRequest(requestId), parseActionReply),
    stopAll: () => act(() => bridge.stopAll(), parseActionReply),
    tools: (): Promise<RequestRead<EngineTools>> =>
      read('tools', () => bridge.tools(), parseToolsReply),
    usage: (days: number | null = null): Promise<RequestRead<UsageDaily>> =>
      read(`usage:${days ?? ''}`, () => bridge.usage(days), parseUsageReply),

    /** Follows a request until it ends, is refused or `signal` aborts. Goes on after the last event it got. */
    async watch(requestId: string, onUpdate: (update: WatchUpdate) => void, signal: AbortSignal): Promise<void> {
      let after: string | null = null;
      while (!signal.aborted) {
        const cursor: string | null = after;
        const reply: Reply<RequestBatch> = await call(() => bridge.watch(requestId, cursor), parseWatchReply);
        if (signal.aborted) return;
        if (reply.state === 'live') {
          after = reply.data.after;
          onUpdate({ state: 'live', events: reply.data.events, ended: reply.data.ended });
          if (reply.data.ended) return;
          if (reply.data.events.length > 0) continue;
        } else {
          onUpdate(failed<never>(reply, null));
          if (reply.state === 'denied' || reply.state === 'rejected') return;
        }
        await pause(policy.retryMs, signal);
      }
    },
  };
}
