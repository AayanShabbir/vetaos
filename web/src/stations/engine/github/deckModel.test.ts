import { describe, expect, it } from 'vitest';
import { isDay, runsNote, staleNote, checkColumns, clock, fromBridge, frontOf, mergePulls, shownPulls, stationsOf, verdictOf } from './deckModel';
import type { CheckState, Pull } from './githubContract';
import { GITHUB_SAMPLE } from './githubSample';
import { ageAt, labelLanes } from './IssuesPanel';
import { mergeLineLayout } from './mergeLineLayout';
import { FRESH_MS, aged, isOld } from './freshness';
import { rowHeight } from './RunsPanel';
import { daysFromBridge, deckView } from './useGitHubDeck';
import { fromDeckJson } from './deckJson';
import FIXTURE from './deckJson.test.fixture.json';
import { dayUnder, wholeYear } from './YearPanel';

const checks = (...states: CheckState[]) => states.map((state, i) => ({ name: `c${i}`, state }));
const pull = (p: Partial<Pull> = {}) =>
  fromBridge({ ...GITHUB_SAMPLE.pulls[2]!, checks: checks('pass', 'pass'), review: 'approved', ...p });

describe('where a pull request stands', () => {
  it.each([
    [{}, 'ready', 'can merge'],
    [{ checks: checks('fail', 'running') }, 'fail', 'c0 failed'],
    [{ checks: checks('fail', 'fail') }, 'fail', '2 checks failed'],
    [{ mergeable: false }, 'wait', 'has conflicts'],
    [{ mergeable: null }, 'idle', 'conflicts not known'],
    [{ state: 'draft' as const }, 'idle', 'draft'],
    [{ checks: checks('pass', 'running') }, 'run', 'c1 running'],
    [{ review: 'none' as const }, 'wait', 'needs review'],
    [{ review: 'changes' as const }, 'wait', 'changes asked'],
    [{ state: 'merged' as const }, 'ok', 'merged'],
  ])('%j is %s', (change, tone, word) => {
    expect(verdictOf(pull(change))).toEqual({ tone, word });
  });

  it('stops the line at the first station that is not passed', () => {
    const stop = (change: Partial<Pull>) => {
      const one = pull(change);
      const stations = stationsOf(one, checkColumns([one], 9));
      return stations[frontOf(stations)]!.name;
    };
    expect(stop({ checks: checks('pass', 'fail') })).toBe('c1');
    expect(stop({ checks: checks('skipped', 'pass'), review: 'none' })).toBe('review');
    expect(stop({ mergeable: null })).toBe('conflicts');
    expect(stop({})).toBe('merge');
  });

  it('keeps the checks with news when there is no room for all, and the rest shows its worst', () => {
    const many = pull({ checks: checks('pass', 'pass', 'pass', 'fail', 'pass') });
    const columns = checkColumns([many], 3);
    expect(columns.names).toContain('c3');
    expect(columns.names.length + 1).toBe(3);
    expect(stationsOf(many, columns)[2]).toMatchObject({ name: '+3', state: 'pass' });
  });

  it('takes the desktop app at its word and adds only age and author', () => {
    const own = GITHUB_SAMPLE.pulls[2]!;
    const deck = { ...fromBridge(own), own: null, ageDays: 9, author: 'somebody', review: 'changes' as const };
    const other = { ...deck, key: 'example/vetaos#90', number: 90 };
    const [mine, theirs] = mergePulls([own], [deck, other]);
    expect(mine).toMatchObject({ ageDays: 9, author: 'somebody', review: 'approved', own });
    expect(theirs).toMatchObject({ number: 90, own: null });
  });

  it('falls back to closed ones only when none is open', () => {
    expect(shownPulls([pull(), pull({ state: 'merged' })])).toMatchObject({ open: true, list: { length: 1 } });
    expect(shownPulls([pull({ state: 'merged' })])).toMatchObject({ open: false, list: { length: 1 } });
  });
});

describe('the drawing', () => {
  it('fits its lanes above main at every size', () => {
    for (const [width, height, pulls] of [[840, 480, 7], [2100, 980, 7], [520, 430, 30], [840, 480, 1]] as const) {
      const at = mergeLineLayout(width, height, pulls, 100, 40);
      expect(at.lanes).toBeGreaterThan(0);
      expect(at.laneTop(at.lanes)).toBeLessThanOrEqual(at.trunk);
      expect(at.slot(9, 10)).toBeLessThan(at.bus);
      expect(at.commitX(at.commits - 1)).toBeGreaterThan(0);
      expect(at.branchX(400)).toBeGreaterThan(0);
      expect(at.laneHeight).toBeGreaterThanOrEqual(48);
    }
  });

  it('starts a lane at the commit it was branched from', () => {
    const at = mergeLineLayout(840, 480, 3, 18, 5);
    expect(at.branchX(5)).toBe(at.commitX(5));
  });
});

describe('days, ages and labels', () => {
  it('shows the days before the first known day as not known, never as 0', () => {
    const year = wholeYear([
      { date: '2026-12-24', value: 3 },
      { date: '2026-12-25', value: 0 },
    ]);
    expect(year).toHaveLength(365);
    expect(year[0]).toEqual({ date: '2025-12-26', value: null });
    expect(year.slice(-3)).toEqual([
      { date: '2026-12-23', value: null },
      { date: '2026-12-24', value: 3 },
      { date: '2026-12-25', value: 0 },
    ]);
    expect(wholeYear([])).toEqual([]);
  });

  it('finds the day under the cursor of the year', () => {
    const field = (now: number, columns: number) => {
      const element = document.createElement('div');
      element.setAttribute('aria-valuenow', String(now));
      element.setAttribute('aria-valuemax', String(columns * 7 - 1));
      return element;
    };
    // 24 December 2026 is a Thursday; the first day is the Thursday before it.
    expect(dayUnder(field(3 * 2 + 1, 2), '2026-12-17')).toBe('2026-12-24');
    expect(dayUnder(field(3 * 2, 2), '2026-12-17')).toBe('2026-12-17');
    expect(dayUnder(null, '2026-12-17')).toBeNull();
  });

  it('dates the days of the desktop app back from its reading', () => {
    const days = daysFromBridge([1, 0, 3], '2026-12-24T11:00:00Z');
    expect(days?.map((day) => [day.date, day.total, day.agent])).toEqual([['2026-12-22', 1, null], ['2026-12-23', 0, null], ['2026-12-24', 3, null]]);
    expect(daysFromBridge([1], null)).toBeNull();
  });

  it('puts an issue in the lane of each of its labels', () => {
    const issue = (number: number, labels: string[]) => ({ key: `o/n#${number}`, repo: 'o/n', number, title: '', author: null, labels, ageDays: 1, idleDays: 1, stale: false });
    const lanes = labelLanes([issue(1, ['bug', 'web']), issue(2, ['bug']), issue(3, [])], 6);
    expect(lanes.map((lane) => [lane.label, lane.items.length])).toEqual([['bug', 2], ['web', 1], ['no label', 1]]);
    expect([ageAt(0), ageAt(365), ageAt(9000)]).toEqual([0, 1, 1]);
  });

  it('writes a time as a clock', () => {
    expect([clock(0), clock(372), clock(3840)]).toEqual(['0:00', '6:12', '1:04:00']);
  });
});

describe('what is not known, not live, or not there', () => {
  it('knows the days of the calendar', () => {
    expect(['2026-12-24', '2028-02-29'].map(isDay)).toEqual([true, true]);
    expect(['2026-13-40', '2026-02-30', '2027-02-29', '2026-1-1', ''].map(isDay)).toEqual([false, false, false, false, false]);
  });

  it('does not call a newest run that is not known a good one', () => {
    const row = (...states: (CheckState | null | undefined)[]) => ({
      workflow: 'web',
      event: 'push',
      cells: states.map((state, id) => (state === undefined ? null : { id, attempt: 1, state, seconds: null })),
    });
    expect(runsNote([row('pass'), row(undefined, 'pass', 'fail')])).toBe('none failing now');
    expect(runsNote([row('pass'), row(null, 'pass')])).toBe('1 not known');
    expect(runsNote([row('fail'), row(null)])).toBe('1 failing now');
    expect(runsNote([row(undefined)])).toBe('no runs');
  });

  it('does not count an issue as fresh when nobody said so', () => {
    const issue = (stale: boolean | null) => ({ key: '', repo: '', number: 1, title: '', author: null, labels: [], ageDays: null, idleDays: null, stale });
    expect(staleNote([issue(null), issue(null)])).toBe('stale not known');
    expect(staleNote([issue(true), issue(null), issue(false)])).toBe('1 stale, 1 not known');
    expect(staleNote([])).toBe('0 stale');
  });

  it('calls a reading live for five minutes only, and never one without a time', () => {
    const asOf = '2026-12-25T12:00:00Z';
    const then = Date.parse(asOf);
    expect(isOld(asOf, then + FRESH_MS - 1)).toBe(false);
    expect(isOld(asOf, then + FRESH_MS)).toBe(true);
    expect(isOld(null, then)).toBe(true);
    expect(aged({ state: 'live', asOf }, true)).toEqual({ state: 'stale', asOf, reason: 'GitHub was not read again since' });
    expect(aged({ state: 'live', asOf }, false).state).toBe('live');
    expect(aged({ state: 'sample', asOf: null }, true).state).toBe('sample');
  });

  it('never shows rows of an old or a sample deck under LIVE', () => {
    const json = fromDeckJson(FIXTURE);
    const github = { source: 'live' as const, fetchedAt: '2026-12-25T12:09:00Z', bridge: null, ...GITHUB_SAMPLE };
    const from = (state: 'live' | 'stale' | 'sample') => deckView(github, { ...json, pulls: { ...json.pulls, source: { state, asOf: '2026-12-25T09:00:00Z' } } }).pulls;
    expect(from('live').source).toEqual({ state: 'live', asOf: github.fetchedAt });
    expect(from('stale').source).toMatchObject({ state: 'stale', asOf: '2026-12-25T09:00:00Z' });
    expect(from('sample').source.state).toBe('live');
    expect(from('sample').data).toHaveLength(GITHUB_SAMPLE.pulls.length);
  });

  it('is as old as its oldest row, also when that row is in a repository of its own', () => {
    const json = fromDeckJson(FIXTURE);
    const row = json.pulls.data![0]!;
    const deck = (asOf: string | null, state: 'open' | 'merged') => ({
      ...json,
      pulls: { source: { state: 'stale' as const, asOf }, data: [{ ...row, key: 'o/b#99', repo: 'o/b', number: 99, state }] },
    });
    const read = (source: 'live' | 'cached', fetchedAt: string) => ({ source, fetchedAt, bridge: null, ...GITHUB_SAMPLE });
    // Only a merged one, in a repository that the desktop app did not send.
    expect(deckView(read('live', '2026-12-25T12:00:00Z'), deck('2026-12-25T09:00:00Z', 'merged')).pulls.source).toMatchObject({ state: 'stale', asOf: '2026-12-25T09:00:00Z' });
    // Both are old: the older time counts, whichever side it is on.
    expect(deckView(read('cached', '2026-12-25T10:00:00Z'), deck('2026-12-25T11:50:00Z', 'open')).pulls.source).toMatchObject({ state: 'stale', asOf: '2026-12-25T10:00:00Z' });
    expect(deckView(read('cached', '2026-12-25T11:50:00Z'), deck('2026-12-25T10:00:00Z', 'open')).pulls.source).toMatchObject({ state: 'stale', asOf: '2026-12-25T10:00:00Z' });
    expect(deckView(read('cached', '2026-12-25T11:50:00Z'), deck(null, 'open')).pulls.source.asOf).toBeNull();
    // A row that no list shows does not make the panel old.
    const hidden = { ...deck('2026-12-25T09:00:00Z', 'merged') };
    hidden.pulls.data[0]!.repo = GITHUB_SAMPLE.pulls[0]!.repo;
    expect(deckView(read('live', '2026-12-25T12:00:00Z'), hidden).pulls.source.state).toBe('live');
  });

  it('gives the rows the height there is, within limits', () => {
    expect([rowHeight(-56, 5, 22), rowHeight(160, 5, 22), rowHeight(900, 5, 22), rowHeight(100, 0, 22)]).toEqual([22, 32, 40, 40]);
  });
});
