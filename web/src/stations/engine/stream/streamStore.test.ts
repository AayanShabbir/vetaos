import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILED, KINDS } from './lines';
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
});

it('makes a sample of the length the screen says', () => {
  const session = sampleSession();
  let after = 0;
  for (let index = 0; index < SAMPLE_LINES; index += 1) ({ after } = session.next());
  expect(Math.round(after)).toBe(SAMPLE_SPAN);
});
