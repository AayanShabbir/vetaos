import type {
  VetaAction,
  VetaClient,
  VetaDelta,
  VetaRunState,
  VetaScreen,
  VetaSource,
  VetaState,
} from './client';

export interface VetaToolRun {
  id: string;
  module: string;
  tool: string;
  /** "unknown": the answer ended before the tool reported back. */
  status: 'running' | 'done' | 'failed' | 'unknown';
  say?: string;
}

export interface VetaPrepared extends VetaAction {
  /** "withdrawn": the answer ended early, so it can no longer be confirmed. */
  status: 'pending' | 'confirming' | 'confirmed' | 'cancelled' | 'refused' | 'unknown' | 'withdrawn';
  /** Why Confirm cannot be pressed, or null when it can. */
  blocked: string | null;
  result?: string;
}

/** One message of the owner and everything that came back for it. */
export interface VetaTurn {
  id: string;
  ask: string;
  status: 'running' | 'done' | 'stopped' | 'failed' | 'not_sent';
  run: VetaRunState;
  text: string;
  tools: readonly VetaToolRun[];
  sources: readonly VetaSource[];
  actions: readonly VetaPrepared[];
  error: { code: string; say: string } | null;
  attempts: number;
  /** A failed answer keeps its record; its second try is a new turn. */
  retried: boolean;
}

export interface VetaChatSnapshot {
  client: VetaClient;
  turns: readonly VetaTurn[];
}

export interface VetaChat {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => VetaChatSnapshot;
  setClient: (client: VetaClient) => void;
  /** A message sent while an answer runs is kept as "not sent", never dropped. */
  send: (text: string, screen: VetaScreen) => void;
  retry: (turnId: string, screen: VetaScreen) => void;
  stop: () => void;
  confirm: (turnId: string, confirmId: string) => Promise<void>;
  cancel: (turnId: string, confirmId: string) => void;
}

const newTurn = (id: string, ask: string): VetaTurn => ({
  id,
  ask,
  status: 'running',
  run: 'thinking',
  text: '',
  tools: [],
  sources: [],
  actions: [],
  error: null,
  attempts: 1,
  retried: false,
});

export function endTurn(
  turn: VetaTurn,
  status: Exclude<VetaTurn['status'], 'running'>,
  error: VetaTurn['error'] = null,
): VetaTurn {
  return {
    ...turn,
    status,
    error,
    tools: turn.tools.map((tool) => (tool.status === 'running' ? { ...tool, status: 'unknown' } : tool)),
    actions:
      status === 'done'
        ? turn.actions
        : turn.actions.map((action) => (action.status === 'pending' ? { ...action, status: 'withdrawn' } : action)),
  };
}

export function applyDelta(turn: VetaTurn, delta: VetaDelta, canDecide: boolean): VetaTurn {
  switch (delta.type) {
    case 'state':
      return { ...turn, run: delta.state };
    case 'text':
      return { ...turn, run: 'speaking', text: turn.text + delta.text };
    case 'source':
      return turn.sources.some((source) => source.id === delta.source.id)
        ? turn
        : { ...turn, sources: [...turn.sources, delta.source] };
    case 'tool_start':
      return {
        ...turn,
        run: 'working',
        tools: [...turn.tools, { id: delta.id, module: delta.module, tool: delta.tool, status: 'running' }],
      };
    case 'tool_end':
      return {
        ...turn,
        run: 'thinking',
        tools: turn.tools.map((tool) =>
          tool.id === delta.id ? { ...tool, status: delta.ok ? 'done' : 'failed', say: delta.say } : tool,
        ),
      };
    case 'action': {
      // The first one wins: a card must never change under the owner's finger.
      if (turn.actions.some((action) => action.confirmId === delta.action.confirmId)) return turn;
      const blocked = !delta.action.changes.length
        ? 'Veta did not say what will change.'
        : canDecide
          ? null
          : 'This connection cannot confirm actions yet.';
      return { ...turn, run: 'waiting', actions: [...turn.actions, { ...delta.action, status: 'pending', blocked }] };
    }
    case 'done':
      return endTurn(turn, 'done');
    case 'error':
      return endTurn(turn, 'failed', { code: delta.code, say: delta.say });
  }
}

export function createVetaChat(firstClient: VetaClient): VetaChat {
  let snapshot: VetaChatSnapshot = { client: firstClient, turns: [] };
  let running: { turnId: string; abort: AbortController } | null = null;
  let count = 0;
  const listeners = new Set<() => void>();
  // A confirmation goes to the client that prepared the action, also after the client was changed.
  const askedOf = new Map<string, VetaClient>();

  const set = (next: Partial<VetaChatSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  };
  const find = (turnId: string) => snapshot.turns.find((turn) => turn.id === turnId);
  const update = (turnId: string, change: (turn: VetaTurn) => VetaTurn) =>
    set({ turns: snapshot.turns.map((turn) => (turn.id === turnId ? change(turn) : turn)) });
  const setAction = (turnId: string, confirmId: string, change: Partial<VetaPrepared>) =>
    update(turnId, (turn) => ({
      ...turn,
      // Once the owner has decided, she no longer waits.
      run: turn.run === 'waiting' ? 'thinking' : turn.run,
      actions: turn.actions.map((action) => (action.confirmId === confirmId ? { ...action, ...change } : action)),
    }));
  const pending = (turnId: string, confirmId: string) =>
    find(turnId)?.actions.find((action) => action.confirmId === confirmId && action.status === 'pending');

  const run = async (turnId: string, text: string, screen: VetaScreen) => {
    const { client } = snapshot;
    const abort = new AbortController();
    running = { turnId, abort };
    askedOf.set(turnId, client);
    let heard = false;
    let end: ((turn: VetaTurn) => VetaTurn) | null = null;
    try {
      for await (const delta of client.ask(text, screen, abort.signal)) {
        if (abort.signal.aborted) return;
        if (delta.type === 'error' && !heard) {
          end = (turn) => endTurn(turn, 'not_sent', { code: delta.code, say: delta.say });
        } else if (delta.type === 'done' || delta.type === 'error') {
          end = (turn) => applyDelta(turn, delta, false);
        }
        if (end) break;
        heard = true;
        update(turnId, (turn) => applyDelta(turn, delta, Boolean(client.decide)));
      }
      end ??= (turn) => endTurn(turn, 'failed', { code: 'ended_early', say: 'The answer ended before it was complete.' });
    } catch {
      end ??= (turn) =>
        endTurn(turn, 'failed', {
          code: 'link_broke',
          say: heard ? 'The link to Veta broke.' : 'The link to Veta broke. It is unknown if the message arrived.',
        });
    }
    if (abort.signal.aborted) return;
    running = null;
    update(turnId, end);
  };

  const send = (text: string, screen: VetaScreen) => {
    const ask = text.trim();
    if (!ask) return;
    count += 1;
    const turn = newTurn(`veta-turn-${count}`, ask);
    if (running) {
      const busy = endTurn(turn, 'not_sent', { code: 'busy', say: 'Veta was still answering.' });
      set({ turns: [...snapshot.turns, busy] });
      return;
    }
    set({ turns: [...snapshot.turns, turn] });
    void run(turn.id, ask, screen);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setClient(client) {
      if (client !== snapshot.client) set({ client });
    },
    send,
    retry(turnId, screen) {
      const turn = find(turnId);
      if (!turn || running || turn.retried) return;
      if (turn.status === 'not_sent') {
        update(turnId, () => ({ ...newTurn(turnId, turn.ask), attempts: turn.attempts + 1 }));
        void run(turnId, turn.ask, screen);
      } else if (turn.status === 'failed') {
        update(turnId, (was) => ({ ...was, retried: true }));
        send(turn.ask, screen);
      }
    },
    stop() {
      if (!running) return;
      const { turnId, abort } = running;
      running = null;
      abort.abort();
      update(turnId, (turn) => endTurn(turn, 'stopped'));
    },
    async confirm(turnId, confirmId) {
      const action = pending(turnId, confirmId);
      const client = askedOf.get(turnId);
      if (!action || action.blocked || !client?.decide) return;
      setAction(turnId, confirmId, { status: 'confirming' });
      try {
        const answer = await client.decide(confirmId, 'confirm');
        setAction(turnId, confirmId, answer.ok ? { status: 'confirmed' } : { status: 'refused', result: answer.say });
      } catch {
        setAction(turnId, confirmId, { status: 'unknown' });
      }
    },
    cancel(turnId, confirmId) {
      if (!pending(turnId, confirmId)) return;
      setAction(turnId, confirmId, { status: 'cancelled' });
      // Nothing was confirmed, so nothing runs even when this notice does not arrive.
      askedOf.get(turnId)?.decide?.(confirmId, 'cancel').catch(() => undefined);
    },
  };
}

const RUN_WORDS: Record<VetaRunState, string> = {
  thinking: 'Thinking',
  working: 'Working',
  speaking: 'Answering',
  waiting: 'Waits for you',
};

/** Her state for the avatar, and the same state as one line of words. */
export function describeVeta({ client, turns }: VetaChatSnapshot): { state: VetaState; words: string } {
  const active = turns.find((turn) => turn.status === 'running');
  // A running answer comes first; an older card that still waits is named again when it ends.
  if ((active ? [active] : turns).some((turn) => turn.actions.some((action) => action.status === 'pending'))) {
    return { state: 'waiting', words: 'Waits for you: confirm or cancel' };
  }
  if (active) {
    const tool = active.tools.filter((item) => item.status === 'running').at(-1);
    return tool
      ? { state: 'working', words: `Working in ${tool.module}: ${tool.tool}` }
      : { state: active.run, words: RUN_WORDS[active.run] };
  }
  if (client.offline) return { state: 'offline', words: `Offline: ${client.offline}` };
  const last = turns.at(-1);
  if (last?.status === 'failed') return { state: 'failed', words: 'The last answer failed' };
  if (last?.status === 'stopped') return { state: 'idle', words: 'Ready: you stopped the last answer' };
  return { state: 'idle', words: 'Ready' };
}
