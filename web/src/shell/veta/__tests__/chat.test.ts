import { describe, expect, it, vi } from 'vitest';
import { createVetaChat, describeVeta, type VetaChat } from '../chat';
import { NO_BRAIN, offlineClient, type VetaClient, type VetaDelta, type VetaScreen } from '../client';
import { isPlace } from '../place';

const SCREEN: VetaScreen = { station: 'life', tab: 'today', label: 'Life', path: '/life' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const last = (chat: VetaChat) => chat.getSnapshot().turns.at(-1)!;
const says = (chat: VetaChat) => describeVeta(chat.getSnapshot());

/** Plays the deltas, then waits for the stop unless `open` is false. */
function client(deltas: readonly VetaDelta[], { open = false, ...rest }: Partial<VetaClient> & { open?: boolean } = {}): VetaClient {
  return {
    feed: 'SAMPLE',
    async *ask(_text, _screen, signal) {
      yield* deltas;
      if (open) await new Promise((resolve) => signal.addEventListener('abort', resolve));
    },
    ...rest,
  };
}

const ACTION: VetaDelta = { type: 'action', action: { confirmId: 'c1', say: 'Move a task', changes: ['Due date'] } };

describe('Veta chat store', () => {
  it('keeps an offline message as not sent, says why, and counts the tries', async () => {
    const chat = createVetaChat(offlineClient);
    expect(says(chat)).toEqual({ state: 'offline', words: 'Offline: no brain connected yet' });
    chat.send('  Hello  ', SCREEN);
    await settle();
    expect(last(chat)).toMatchObject({ ask: 'Hello', status: 'not_sent', text: '', error: { code: 'no_brain', say: NO_BRAIN } });
    chat.retry(last(chat).id, SCREEN);
    await settle();
    expect(chat.getSnapshot().turns).toHaveLength(1);
    expect(last(chat)).toMatchObject({ status: 'not_sent', attempts: 2 });
    expect(says(chat).state).toBe('offline');
  });

  it('sends a kept message when a brain arrives and the owner tries again', async () => {
    const chat = createVetaChat(offlineClient);
    chat.send('Hello', SCREEN);
    await settle();
    chat.setClient(client([{ type: 'text', text: 'Hi' }, { type: 'done' }]));
    expect(last(chat).status).toBe('not_sent');
    chat.retry(last(chat).id, SCREEN);
    await settle();
    expect(last(chat)).toMatchObject({ status: 'done', text: 'Hi', error: null });
  });

  it('gives the client the text, the screen and a signal', async () => {
    const ask = vi.fn(offlineClient.ask);
    createVetaChat({ ...offlineClient, ask }).send('Hello', SCREEN);
    await settle();
    expect(ask).toHaveBeenCalledExactlyOnceWith('Hello', SCREEN, expect.any(AbortSignal));
  });

  it('puts her state in words from the deltas', async () => {
    const chat = createVetaChat(client([{ type: 'tool_start', id: 't', module: 'Plan', tool: 'read tasks' }], { open: true }));
    chat.send('Hello', SCREEN);
    expect(says(chat).words).toBe('Thinking');
    await settle();
    expect(says(chat)).toEqual({ state: 'working', words: 'Working in Plan: read tasks' });
  });

  it('shows the running answer over an older action that still waits', async () => {
    let asked = 0;
    const chat = createVetaChat({
      feed: 'SAMPLE',
      async *ask(_text, _screen, signal) {
        asked += 1;
        if (asked === 1) {
          yield ACTION;
          yield { type: 'done' };
          return;
        }
        yield { type: 'tool_start', id: 't', module: 'Plan', tool: 'read tasks' };
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
      },
    });
    chat.send('First', SCREEN);
    await settle();
    expect(says(chat).state).toBe('waiting');
    chat.send('Second', SCREEN);
    await settle();
    expect(says(chat)).toEqual({ state: 'working', words: 'Working in Plan: read tasks' });
    chat.stop();
    expect(says(chat).state).toBe('waiting');
  });

  it('stops saying that she waits once the owner has decided', async () => {
    const decide = () => Promise.resolve({ ok: true } as const);
    const chat = createVetaChat(client([ACTION], { open: true, decide }));
    chat.send('Hello', SCREEN);
    await settle();
    expect(says(chat).state).toBe('waiting');
    await chat.confirm(last(chat).id, 'c1');
    expect(says(chat).state).toBe('thinking');
  });

  it('gives the reason that the client gives for being offline', () => {
    const chat = createVetaChat({ ...offlineClient, offline: 'the gateway refused the connection' });
    expect(says(chat)).toEqual({ state: 'offline', words: 'Offline: the gateway refused the connection' });
  });

  it('stops at once, drops what comes later, and never calls an unfinished tool done', async () => {
    let late!: () => void;
    const chat = createVetaChat({
      feed: 'SAMPLE',
      async *ask() {
        yield { type: 'text', text: 'one' };
        yield { type: 'tool_start', id: 't', module: 'Plan', tool: 'read' };
        yield ACTION;
        await new Promise<void>((resolve) => (late = resolve));
        yield { type: 'text', text: ' two' };
      },
    });
    chat.send('Hello', SCREEN);
    await settle();
    chat.stop();
    expect(last(chat).status).toBe('stopped');
    late();
    await settle();
    expect(last(chat)).toMatchObject({ status: 'stopped', text: 'one', tools: [{ status: 'unknown' }], actions: [{ status: 'withdrawn' }] });
  });

  it('keeps a message sent during an answer instead of dropping it', async () => {
    const chat = createVetaChat(client([{ type: 'text', text: 'one' }], { open: true }));
    chat.send('First', SCREEN);
    await settle();
    chat.send('Second', SCREEN);
    expect(chat.getSnapshot().turns.map((turn) => turn.status)).toEqual(['running', 'not_sent']);
    expect(last(chat).error?.code).toBe('busy');
  });

  it.each([
    ['a late error', client([{ type: 'text', text: 'a' }, { type: 'error', code: 'x', say: 'Gone.' }]), 'Gone.'],
    ['an end without done', client([{ type: 'text', text: 'a' }]), 'The answer ended before it was complete.'],
  ])('fails on %s, keeps the text, and tries again as a new message', async (_name, broken, say) => {
    const chat = createVetaChat(broken);
    chat.send('Hello', SCREEN);
    await settle();
    expect(last(chat)).toMatchObject({ status: 'failed', text: 'a', error: { say } });
    expect(says(chat).state).toBe('failed');
    chat.retry(last(chat).id, SCREEN);
    chat.retry('veta-turn-1', SCREEN);
    await settle();
    expect(chat.getSnapshot().turns).toHaveLength(2);
    expect(chat.getSnapshot().turns[0]).toMatchObject({ text: 'a', retried: true });
  });

  it('says that a message is of unknown fate when the link throws first', async () => {
    const chat = createVetaChat({
      feed: 'LIVE',
      // eslint-disable-next-line require-yield
      async *ask() {
        throw new Error('secret detail');
      },
    });
    chat.send('Hello', SCREEN);
    await settle();
    expect(last(chat)).toMatchObject({ status: 'failed', error: { say: expect.stringContaining('unknown if the message arrived') } });
  });

  it('confirms once, only on request, and reports what came back', async () => {
    const decide = vi.fn<NonNullable<VetaClient['decide']>>().mockResolvedValue({ ok: false, say: 'The task is locked.' });
    const chat = createVetaChat(client([ACTION, { type: 'done' }], { decide }));
    chat.send('Hello', SCREEN);
    await settle();
    expect(decide).not.toHaveBeenCalled();
    expect(says(chat).state).toBe('waiting');
    void chat.confirm(last(chat).id, 'c1');
    void chat.confirm(last(chat).id, 'c1');
    await settle();
    expect(decide).toHaveBeenCalledExactlyOnceWith('c1', 'confirm');
    expect(last(chat).actions[0]).toMatchObject({ status: 'refused', result: 'The task is locked.' });
  });

  it('calls a confirmation unknown when the link breaks, never done', async () => {
    const chat = createVetaChat(client([ACTION, { type: 'done' }], { decide: () => Promise.reject(new Error('gone')) }));
    chat.send('Hello', SCREEN);
    await settle();
    await chat.confirm(last(chat).id, 'c1');
    expect(last(chat).actions[0]?.status).toBe('unknown');
  });

  it('cannot confirm without a way to do it, without changes, or with a changed card', async () => {
    const noWay = createVetaChat(client([ACTION, { type: 'done' }]));
    noWay.send('Hello', SCREEN);
    await settle();
    await noWay.confirm(last(noWay).id, 'c1');
    expect(last(noWay).actions[0]).toMatchObject({ status: 'pending', blocked: expect.any(String) });

    const decide = vi.fn(() => Promise.resolve({ ok: true } as const));
    const silent: VetaDelta = { type: 'action', action: { confirmId: 'c2', say: 'Something', changes: [] } };
    const swapped: VetaDelta = { type: 'action', action: { confirmId: 'c1', say: 'Other', changes: ['Other'] } };
    const chat = createVetaChat(client([ACTION, swapped, silent, { type: 'done' }], { decide }));
    chat.send('Hello', SCREEN);
    await settle();
    await chat.confirm(last(chat).id, 'c2');
    expect(decide).not.toHaveBeenCalled();
    expect(last(chat).actions.map((action) => action.say)).toEqual(['Move a task', 'Something']);
  });
});

describe('isPlace', () => {
  it.each(['/engine/plan', '/life?life=week'])('opens %s', (path) => expect(isPlace(path)).toBe(true));
  it.each(['//example.com', '/\\example.com', '/\t/example.com', 'javascript:alert(1)', 'engine', ''])('refuses %j', (path) =>
    expect(isPlace(path)).toBe(false),
  );
});
