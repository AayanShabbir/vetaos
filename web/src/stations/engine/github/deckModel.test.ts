import { describe, expect, it } from 'vitest';
import { checkColumns, clock, fromBridge, frontOf, mergePulls, shownPulls, stationsOf, verdictOf } from './deckModel';
import type { CheckState, Pull } from './githubContract';
import { GITHUB_SAMPLE } from './githubSample';
import { ageAt, labelLanes } from './IssuesPanel';
import { mergeLineLayout } from './mergeLineLayout';
import { daysFromBridge } from './useGitHubDeck';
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
