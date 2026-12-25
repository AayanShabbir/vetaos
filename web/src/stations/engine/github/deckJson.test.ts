import { describe, expect, it } from 'vitest';
import { fromDeckJson } from './deckJson';
import { stationsOf, checkColumns, verdictOf } from './deckModel';
import { DECK_SAMPLE } from './deckSample';
// What the Rust serializer printed for the made-up repository of its own tests, with the years cut to four days.
import FIXTURE from './deckJson.test.fixture.json';

const copy = () => structuredClone(FIXTURE) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('the deck JSON', () => {
  it('reads every part that veta-github prints', () => {
    const deck = fromDeckJson(FIXTURE);
    expect(deck.pulls.source).toEqual({ state: 'live', asOf: '2026-12-25T12:00:00Z' });
    expect(deck.pulls.data?.map((pull) => [pull.number, pull.state])).toEqual([[12, 'open'], [11, 'draft'], [1, 'merged'], [2, 'closed']]);
    expect(deck.issues.data).toMatchObject({ staleAfterDays: 30 });
    expect(deck.issues.data?.items.map((issue) => issue.stale)).toEqual([false, true, true, null]);
    expect(deck.actions.data?.matrix[0]?.rows[0]?.cells.map((run) => run?.state)).toEqual(['running', 'pass', 'fail']);
    expect(deck.actions.data?.slowest?.[0]).toMatchObject({ job: 'unit', median: 120, max: 180 });
    expect(deck.actions.data?.flaky?.[0]).toMatchObject({ failedRunId: 102, tests: [{ path: 'tests/a.py', line: 9 }] });
    expect(deck.year.data?.byRepo[0]?.days).toHaveLength(4);
    expect(deck.unreleased.data?.[0]).toMatchObject({ tag: 'v1/a', count: 2 });
    expect(deck.unreleased.data?.[0]?.commits?.map((commit) => commit.kind)).toEqual(['agent', 'person']);
  });

  it('keeps null as not known, and never makes it 0 or a pass', () => {
    const deck = fromDeckJson(FIXTURE);
    expect(deck.rate).toEqual({ source: { state: 'unknown', asOf: null, reason: 'GitHub has not said it yet' }, data: null });
    const closed = deck.pulls.data![3]!;
    expect([closed.checks, closed.review, closed.conflicts, closed.behind, closed.files]).toEqual([null, null, null, null, null]);
    const lint = stationsOf(deck.pulls.data![0]!, checkColumns([deck.pulls.data![0]!], 9))[1];
    expect(lint).toEqual({ name: 'lint', state: 'unknown', word: 'lint not known' });
    const raw = copy();
    raw.commits.by_repo[0].days[0].total = null;
    raw.unreleased.items[0].count = null;
    expect(fromDeckJson(raw).year.data?.byRepo[0]?.days[0]?.total).toBeNull();
    expect(fromDeckJson(raw).unreleased.data?.[0]?.count).toBeNull();
  });

  it('does not call a pull request ready when one of its checks is not known', () => {
    const raw = copy();
    Object.assign(raw.pulls.items[0], { conflicts: false, checks: [{ name: 'unit', state: 'pass' }, { name: 'lint', state: null }] });
    expect(verdictOf(fromDeckJson(raw).pulls.data![0]!)).toEqual({ tone: 'idle', word: 'checks not known' });
  });

  it('does not take a day or a time that is not in the calendar', () => {
    const raw = copy();
    raw.commits.by_repo[0].days[0].date = '2026-02-30';
    raw.generated_at = 'soon';
    expect(fromDeckJson(raw).year.source.state).toBe('unknown');
    expect(fromDeckJson(raw).generatedAt).toBeNull();
  });

  it('tells an empty list from a part that was not read', () => {
    const raw = copy();
    raw.pulls.items = [];
    raw.issues.items = null;
    const deck = fromDeckJson(raw);
    expect(deck.pulls.data).toEqual([]);
    expect(deck.issues.data).toBeNull();
    expect(deck.issues.source.state).toBe('unknown');
  });

  it('shows a kept copy as stale, with its reason', () => {
    const raw = copy();
    raw.actions.source = { state: 'stale', as_of: '2026-12-25T09:00:00Z', reason: 'GitHub could not be reached' };
    expect(fromDeckJson(raw).actions.source).toEqual({ state: 'stale', asOf: '2026-12-25T09:00:00Z', reason: 'GitHub could not be reached' });
  });

  it.each([
    ['a word it does not know', (raw: ReturnType<typeof copy>) => (raw.pulls.items[0].state = 'new-word')],
    ['a negative count', (raw: ReturnType<typeof copy>) => (raw.pulls.items[0].number = -1)],
    ['a missing title', (raw: ReturnType<typeof copy>) => delete raw.pulls.items[0].title],
    ['a list that is not one', (raw: ReturnType<typeof copy>) => (raw.pulls.items = {})],
  ])('drops only the part with %s', (_, spoil) => {
    const raw = copy();
    spoil(raw);
    const deck = fromDeckJson(raw);
    expect(deck.pulls).toMatchObject({ source: { state: 'unknown' }, data: null });
    expect(deck.issues.data).not.toBeNull();
  });

  it('refuses a row of runs that is shorter than its commits', () => {
    const raw = copy();
    raw.actions.matrix[0].rows[0].cells.pop();
    expect(fromDeckJson(raw).actions.source.state).toBe('unknown');
  });

  it.each([null, 'text', [], {}, { version: 2 }])('says unknown for %j', (value) => {
    const deck = fromDeckJson(value);
    expect(deck.pulls.source.state).toBe('unknown');
    expect(deck.rate.data).toBeNull();
  });

  it('reads the sample through the same door, and all of it says sample', () => {
    const { generatedAt, ...parts } = fromDeckJson(DECK_SAMPLE);
    expect(generatedAt).toBe('2026-12-24T20:00:00Z');
    for (const part of Object.values(parts)) {
      expect(part.source).toEqual({ state: 'sample', asOf: null });
      expect(part.data).not.toBeNull();
    }
  });
});
