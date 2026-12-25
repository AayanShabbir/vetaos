import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerReadResult, LedgerRun } from '../../../ledger/ledgerContract';
import { CALL, FAILED, KINDS } from './lines';
import { SAMPLE_LINES, SAMPLE_SPAN, sampleSession } from './streamSample';
import { createStreamStore, type StreamStore } from './streamStore';

const LINES = 12_000;
let close = () => {};

async function openStore(): Promise<StreamStore> {
  const store = createStreamStore({ sampleLines: LINES });
  close = store.open();
  await vi.waitFor(() => expect(store.get().loading).toBe(false));
  return store;
}

type Run = Partial<LedgerRun> & Pick<LedgerRun, 'run_id' | 'state'>;
const read = (runs: readonly Run[], fetched_at = '2026-01-01T10:00:00Z'): LedgerReadResult => ({
  state: 'live',
  source: 'engine_ledger',
  fetched_at,
  runs: runs.map((run) => ({ command_id: 'build', receipt_ref: null, started_at: '2026-01-01T09:00:00Z', ended_at: null, ...run })),
});

async function openLedger(runs: readonly Run[]): Promise<StreamStore> {
  const store = await openStore();
  store.readLedger('live', read(runs));
  await vi.waitFor(() => expect(store.get().loading).toBe(false));
  return store;
}

describe('the stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    close();
    vi.useRealTimers();
  });

  it('loses no line in a pause, and shows them in order after it', async () => {
    const store = await openStore();
    vi.advanceTimersByTime(3000);
    store.pause();
    const { until, count } = store.get();
    expect(until).toBe(count);
    const before = [...store.get().lines];
    vi.advanceTimersByTime(30 * 60_000);
    const held = store.get();
    expect(held.until).toBe(until);
    expect(held.hits).toHaveLength(until);
    expect(held.count).toBeGreaterThan(count + 1000);
    expect(held.held).toBe(held.count - until);
    store.pause();
    const after = store.get();
    expect(after.until).toBe(held.count);
    expect(after.hits).toHaveLength(held.count);
    expect(after.lines.slice(0, before.length)).toEqual(before);
    // The session is the same each time, so a line that was dropped or doubled would show here.
    const session = sampleSession();
    const wanted = Array.from({ length: held.count }, () => session.next().text);
    expect(after.lines.map((line) => line.text)).toEqual(wanted);
    expect(after.lines.every((line, index) => !index || line.at >= after.lines[index - 1]!.at)).toBe(true);
  });

  it('keeps a filter that is changed during a pause at the same place', async () => {
    const store = await openStore();
    store.pause();
    const { until } = store.get();
    vi.advanceTimersByTime(10 * 60_000);
    store.toggleKind(FAILED);
    const { hits, held, lines } = store.get();
    expect([...hits].every((place) => place < until && lines[place]!.kind === FAILED)).toBe(true);
    store.pause();
    expect(store.get().hits).toHaveLength(hits.length + held);
  });

  it('takes in what was due while the screen was closed', async () => {
    const store = await openStore();
    const { count } = store.get();
    close();
    vi.advanceTimersByTime(60 * 60_000);
    expect(store.get().count).toBe(count);
    close = store.open();
    vi.advanceTimersByTime(2000);
    expect(store.get().count).toBeGreaterThan(count + 5000);
  });

  it('finds the first failure, the next one, and only those that match', async () => {
    const store = await openStore();
    const { lines } = store.get();
    const failures = lines.flatMap((line, place) => (line.kind === FAILED ? [place] : []));
    expect(failures.length).toBeGreaterThan(1);
    expect(store.failureAfter(-1)).toBe(failures[0]);
    expect(store.failureAfter(failures[0]!)).toBe(failures[1]);
    store.toggleKind(KINDS.indexOf('says'));
    expect(store.failureAfter(-1)).toBeNull();
  });

  it('turns the ledger into starts and ends only, and says nothing it does not know', async () => {
    const store = await openStore();
    const base = { command_id: 'build', receipt_ref: null };
    store.readLedger('live', {
      state: 'live',
      source: 'engine_ledger',
      fetched_at: '2026-01-01T10:00:00Z',
      runs: [
        { ...base, run_id: 'b', state: 'running', started_at: '2026-01-01T09:30:00Z', ended_at: null },
        { ...base, run_id: 'a', state: 'failed', started_at: '2026-01-01T09:00:00Z', ended_at: '2026-01-01T09:10:00Z' },
      ],
    });
    await vi.waitFor(() => expect(store.get().loading).toBe(false));
    const { feed, lines, names, doing } = store.get();
    expect(feed).toBe('ledger');
    expect(lines.map((line) => [names.runs[line.run]!.name, KINDS[line.kind], line.took])).toEqual([
      ['a', 'call', null],
      ['a', 'failed', 600_000],
      ['b', 'call', null],
    ]);
    expect(doing).toEqual(['running', 'quiet']);
  });

  it('calls a run running, done or failed only when the ledger says so', async () => {
    const ended_at = '2026-01-01T09:10:00Z';
    const store = await openLedger([
      { run_id: 'a', state: 'queued', started_at: '2026-01-01T09:01:00Z' },
      { run_id: 'b', state: 'stopping', started_at: '2026-01-01T09:02:00Z' },
      { run_id: 'c', state: 'unknown', started_at: '2026-01-01T09:03:00Z' },
      { run_id: 'd', state: 'running', started_at: '2026-01-01T09:04:00Z' },
      { run_id: 'e', state: 'cancelled', ended_at },
      { run_id: 'f', state: 'unknown', ended_at },
      { run_id: 'g', state: 'succeeded', ended_at },
    ]);
    const { doing, lines, names } = store.get();
    expect(doing).toEqual(['quiet', 'quiet', 'quiet', 'running', 'quiet', 'quiet', 'quiet']);
    const last = (name: string) => {
      const line = lines.filter(({ run }) => names.runs[run]!.name === name).at(-1)!;
      return [KINDS[line.kind], line.text];
    };
    expect(last('a')).toEqual(['state', 'build is queued']);
    expect(last('b')).toEqual(['state', 'build is stopping']);
    expect(last('c')).toEqual(['state', 'build: state not known']);
    expect(last('e')).toEqual(['state', 'build cancelled']);
    expect(last('f')).toEqual(['state', 'build ended, result not known']);
    expect(last('g')).toEqual(['done', 'build succeeded']);
  });

  it('keeps the filter and the choice on the same run when a new read moves it', async () => {
    const old: Run = { run_id: 'old', state: 'running', started_at: '2026-01-01T09:30:00Z' };
    const store = await openLedger([old]);
    store.toggleRun(0);
    store.goTo(0);
    store.readLedger('live', read([{ run_id: 'new', state: 'running' }, old], '2026-01-01T10:01:00Z'));
    await vi.waitFor(() => expect(store.get().names.runs).toHaveLength(2));
    const { question, chosen, lines, names } = store.get();
    expect([...question.runs!].map((run) => names.runs[run]!.name)).toEqual(['old']);
    expect(names.runs[lines[chosen!.to]!.run]!.name).toBe('old');
  });

  it('does not count past the time of the ledger read, and stays on the ledger when a read fails', async () => {
    const store = await openLedger([{ run_id: 'a', state: 'running' }]);
    vi.advanceTimersByTime(60_000);
    expect(store.get().now).toBe(Date.parse('2026-01-01T10:00:00Z'));
    store.readLedger('unavailable', { state: 'unavailable' });
    await vi.waitFor(() => expect(store.get().count).toBe(0));
    expect(store.get().feed).toBe('ledger');
  });

  it('holds from the first full picture when the pause began while the lines were read', async () => {
    const store = createStreamStore({ sampleLines: LINES });
    close = store.open();
    store.pause();
    await vi.waitFor(() => expect(store.get().loading).toBe(false));
    expect(store.get()).toMatchObject({ until: LINES, held: 0 });
    expect(store.get().hits).toHaveLength(LINES);
    vi.advanceTimersByTime(10 * 60_000);
    expect(store.get().until).toBe(LINES);
    expect(store.get().held).toBeGreaterThan(0);
  });

  it('ends a pause that finds no line, so that the next read is shown', async () => {
    const store = createStreamStore({ sampleLines: LINES });
    close = store.open();
    store.readLedger('idle', null);
    store.pickFeed('ledger');
    store.pause();
    expect(store.get()).toMatchObject({ loading: true, pausedAt: expect.any(Number) });
    await vi.waitFor(() => expect(store.get().loading).toBe(false));
    expect(store.get()).toMatchObject({ count: 0, pausedAt: null });
    store.readLedger('live', read([{ run_id: 'a', state: 'running' }]));
    await vi.waitFor(() => expect(store.get().count).toBe(1));
  });

  it('drops the choice when the filter leaves the line out', async () => {
    const store = await openStore();
    const call = store.get().lines.findIndex((line) => line.kind === CALL);
    store.goTo(call);
    store.toggleKind(CALL);
    expect(store.get().chosen?.to).toBe(call);
    store.toggleKind(CALL);
    store.toggleKind(FAILED);
    expect(store.get().chosen).toBeNull();
    expect(store.copied()).toHaveLength(store.get().hits.length);
  });

  it('finds only a line inside the time that is asked, and an open failure first', async () => {
    const store = await openLedger([
      { run_id: 'a', state: 'failed', command_id: 'test', ended_at: '2026-01-01T09:10:00Z' },
      { run_id: 'b', state: 'running', started_at: '2026-01-01T09:30:00Z' },
    ]);
    const at = (time: string) => Date.parse(`2026-01-01T${time}:00Z`);
    expect(store.lineIn(at('09:20'), at('09:30'))).toBeNull();
    expect(store.lineIn(at('09:40'), at('09:50'))).toBeNull();
    expect(store.lineIn(at('09:00'), at('09:20'))).toBe(1);
    expect(store.lineIn(at('09:00'), at('09:40'), ({ run }) => run === 1)).toBe(2);
    store.lookAt(at('09:20'));
    expect(store.get()).toMatchObject({ chosen: null, look: 2, follow: false });
  });

  it('keeps a failure open until the same work ends well', async () => {
    const failed: Run = { run_id: 'a', state: 'failed', command_id: 'test', ended_at: '2026-01-01T09:10:00Z' };
    const store = await openLedger([failed, { run_id: 'b', state: 'succeeded', command_id: 'lint', ended_at: '2026-01-01T09:20:00Z' }]);
    expect(store.get().open.size).toBe(1);
    store.readLedger('live', read([failed, { run_id: 'c', state: 'succeeded', command_id: 'test', started_at: '2026-01-01T09:15:00Z', ended_at: '2026-01-01T09:20:00Z' }]));
    await vi.waitFor(() => expect(store.get().names.runs[1]!.name).toBe('c'));
    expect(store.get().failures).toHaveLength(1);
    expect(store.get().open.size).toBe(0);
  });

  it('has no timer while the page is hidden or the ledger is shown, and takes in what was due', async () => {
    const store = await openStore();
    const { count } = store.get();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10 * 60_000);
    expect(store.get().count).toBe(count);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(1000);
    expect(store.get().count).toBeGreaterThan(count);
    store.pickFeed('ledger');
    await vi.waitFor(() => expect(store.get().loading).toBe(false));
    expect(vi.getTimerCount()).toBe(0);
    hidden.mockRestore();
  });
});

it('makes a sample of the length the screen says', () => {
  const session = sampleSession();
  let after = 0;
  for (let index = 0; index < SAMPLE_LINES; index += 1) ({ after } = session.next());
  expect(Math.round(after)).toBe(SAMPLE_SPAN);
});
