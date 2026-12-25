import { planFixture } from '../../../../data/enginePlan';
import { HOUR, MINUTE, endedSince, heldBy, runSignal, runsFromLedger, runway, spanShort, worstRun, type DeckRun } from '../overviewRuns';
import { DEMO_SNAPSHOT } from '../../../../data/savant';
import { GITHUB_SAMPLE } from '../../github/githubSample';
import type { GitHubView } from '../../github/useGitHub';
import { heroReactorState, sampleToolStates, statusOf } from '../heroReactor';
import { needsYou, overviewNeeds, rankNeeds, toolsThatNeedYou, type Need } from '../overviewNeeds';
import { SAMPLE_RUNS } from '../overviewStory';
import { beatCells, drawnTo, runLanes } from '../runWaterfallModel';

const NOW = Date.UTC(2026, 11, 23, 12);
const run = (id: string, over: Partial<DeckRun> = {}): DeckRun => ({
  id,
  title: id,
  tool: null,
  state: 'succeeded',
  start: NOW - 30 * MINUTE,
  end: NOW - 20 * MINUTE,
  ...over,
});

describe('when a plan runs out', () => {
  const plan = { used: 50, limit: 100, perHour: 10, now: NOW, resetsAt: NOW + 8 * HOUR };

  it('is the hour at the present rate, unless the plan starts again first', () => {
    expect(runway(plan)).toEqual({ state: 'out', at: NOW + 5 * HOUR });
    expect(runway({ ...plan, resetsAt: NOW + 5 * HOUR })).toEqual({ state: 'lasts' });
    expect(runway({ ...plan, perHour: 0 })).toEqual({ state: 'lasts' });
  });

  it('is now when it is used up, and unknown when the use or the rate is', () => {
    expect(runway({ ...plan, used: 100, perHour: null })).toEqual({ state: 'out', at: NOW });
    expect(runway({ ...plan, used: null })).toEqual({ state: 'unknown' });
    expect(runway({ ...plan, perHour: null })).toEqual({ state: 'unknown' });
  });
});

describe('what a need holds up', () => {
  const task = (id: string, dependsOn: string[] = [], done = false) => ({ id, dependsOn, done });

  it('follows the line of work, skips what is done, and ends on a circle', () => {
    expect(heldBy([task('a'), task('b', ['a']), task('c', ['b']), task('d', ['a'], true), task('e')], 'a')).toEqual(['b', 'c']);
    expect(heldBy([task('a', ['b']), task('b', ['a'])], 'a')).toEqual(['b']);
  });

  it('ranks by that and not by age, with not known above none', () => {
    const need = (id: string, holds: string[] | null, since: number, tone: Need['tone'] = 'wait') => ({ id, holds, since, tone }) as Need;
    const ranked = rankNeeds([
      need('oldest', [], NOW - 90 * HOUR),
      need('broken', [], NOW, 'fail'),
      need('unknown', null, NOW),
      need('two', ['x', 'y'], NOW),
      need('one', ['x'], NOW - HOUR),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(['two', 'one', 'unknown', 'broken', 'oldest']);
  });

  it('asks for no approval when no pull request was read, and never guesses what a real one holds up', () => {
    const plan = planFixture.getPlan();
    const pull = { repo: 'x/y', number: 7, title: 'Seven', state: 'open', review: 'pending', canApprove: true, mergeable: true, updatedAt: new Date(NOW).toISOString() };
    const github = (over: object) => ({ source: 'live', fetchedAt: new Date(NOW).toISOString(), pulls: [], ...over }) as unknown as Parameters<typeof overviewNeeds>[1];
    expect(overviewNeeds(plan, github({})).map((need) => need.number)).not.toContain('03');
    const real = overviewNeeds(plan, github({ pulls: [pull] })).find((need) => need.number === '03')!;
    expect(real).toMatchObject({ holds: null, tool: null, title: '#7 Seven', source: { state: 'live' } });
    // Nobody knows what it holds up, so it is not put under the example that is known to hold up nothing.
    const order = overviewNeeds(plan, github({ pulls: [pull] })).map((need) => need.number);
    expect(order.indexOf('03')).toBeLessThan(order.indexOf('02'));
  });
});

describe('what needs the owner', () => {
  const plan = planFixture.getPlan();
  const sample = { ...GITHUB_SAMPLE, source: 'sample', fetchedAt: null, bridge: null } as GitHubView;

  it('is a decision and nothing else: not a failure, a sign-in or an old copy', () => {
    expect(needsYou(plan, sample).map((need) => [need.verb, need.tool])).toEqual([
      ['Decide', null],
      ['Approve', 'claude'],
      ['Approve', 'hermes'],
    ]);
    const all = overviewNeeds(plan, sample);
    expect(all.filter((need) => need.decision)).toEqual(needsYou(plan, sample));
    expect(all.filter((need) => !need.decision).map((need) => need.number)).toEqual(['05', '02', '04']);
  });

  it('counts built work once, with its pull request or without one', () => {
    const tasks = DEMO_SNAPSHOT.tasks.filter((task) => task.status !== 'done' && task.gateState === 'AWAITING APPROVAL');
    for (const needs of [needsYou(), needsYou(plan, sample)])
      expect(needs.flatMap((need) => need.task ?? []).sort()).toEqual(tasks.map((task) => task.task_id).sort());
  });

  it('gives the hero, the tool list and the runs the same tools', () => {
    const tools = [...toolsThatNeedYou()].sort();
    expect(tools).toEqual(['claude', 'hermes']);
    const marked = [...sampleToolStates()].filter(([, state]) => statusOf(state) === 'attention').map(([id]) => id);
    expect(marked.sort()).toEqual(tools);
    expect(SAMPLE_RUNS.flatMap((item) => (item.waitsFrom && item.end === null ? [item.tool] : [])).sort()).toEqual(tools);
    expect(statusOf('failed')).toBe('failed');
  });
});

describe('the hero on a live ledger', () => {
  const ledger = (...states: string[]) =>
    ({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: new Date(NOW).toISOString(),
      runs: states.map((state, i) => ({ run_id: `r${i}`, command_id: 'c', state, started_at: new Date(NOW).toISOString(), ended_at: null, receipt_ref: null })),
    }) as unknown as NonNullable<Parameters<typeof heroReactorState>[3]> & { runs: Parameters<typeof runsFromLedger>[0] };
  const alive = (...states: string[]) => {
    const read = ledger(...states);
    return heroReactorState(false, runsFromLedger(read.runs), undefined, read).alive;
  };

  it('counts the runs that are known to run, and says not known only when none is', () => {
    expect(alive('running', 'running', 'unknown')).toBe(2);
    expect(alive('succeeded', 'unknown')).toBeNull();
    expect(alive('succeeded')).toBe(0);
  });
});

describe('the runs', () => {
  it('says that a running one waits for the owner only while it runs', () => {
    expect(runSignal(run('a', { state: 'running', end: null, waitsFrom: NOW })).tone).toBe('wait');
    expect(runSignal(run('a', { waitsFrom: NOW })).word).toBe('done');
  });

  it('finds the worst state', () => {
    expect(worstRun([run('ok'), run('bad', { state: 'failed' }), run('live', { state: 'running', end: null })])?.id).toBe('bad');
    expect(worstRun([])).toBeNull();
  });

  it('counts what ended since then, the newest break first', () => {
    const since = endedSince(
      [
        run('done'),
        run('early', { end: NOW - 7 * HOUR }),
        run('first', { state: 'failed', end: NOW - 2 * HOUR }),
        run('last', { state: 'failed', end: NOW }),
        run('live', { state: 'running', end: null }),
        run('stopped', { state: 'cancelled' }),
      ],
      NOW - 6 * HOUR,
      NOW,
      12,
    );
    expect(since.done).toBe(1);
    expect(since.broken.map((item) => item.id)).toEqual(['last', 'first']);
    expect(since.bins.at(-1)).toMatchObject({ done: 1, broke: 1 });
    expect(since.bins.reduce((sum, bin) => sum + bin.done + bin.broke, 0)).toBe(3);
  });

  it('takes a ledger run as it is, without a tool the ledger did not name', () => {
    const [read] = runsFromLedger([
      { run_id: 'r', command_id: 'c', state: 'running', started_at: new Date(NOW).toISOString(), ended_at: null, receipt_ref: null },
    ]);
    expect(read).toEqual({ id: 'r', title: 'c', tool: null, state: 'running', start: NOW, end: null });
  });

  it('writes a length of time in the shortest way', () => {
    expect([27, 245, 60 * 50].map((minutes) => spanShort(minutes * MINUTE))).toEqual(['27m', '4h 05m', '2d']);
    expect(spanShort(-MINUTE)).toBe('0m');
  });
});

describe('the waterfall', () => {
  const from = NOW - HOUR;

  it('has one lane a tool in their order, then a lane for each run without one', () => {
    const lanes = runLanes(
      [run('x'), run('b1', { tool: 'b' }), run('a1', { tool: 'a' }), run('b2', { tool: 'b' }), run('old', { start: 0, end: 1 })],
      [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
      from,
      NOW,
    );
    expect(lanes.map((lane) => [lane.label, lane.runs.length])).toEqual([['A', 1], ['B', 2], ['x', 1]]);
  });

  it('does not draw an end that nobody recorded', () => {
    expect(drawnTo(run('a', { state: 'running', end: null }), NOW)).toBe(NOW);
    expect(drawnTo(run('a', { state: 'unknown', end: null }), NOW)).toBeNull();
  });

  it('shows the counted minutes only, cut to the picture and to where the run began to wait', () => {
    const live = run('a', { state: 'running', start: from - MINUTE, end: null, waitsFrom: from + 90_000, beat: [5, -1, 10, 9] });
    expect(beatCells(live, from, NOW, 10).map((cell) => [cell.from - from, cell.to - from])).toEqual([[0, MINUTE], [MINUTE, 90_000]]);
    expect(beatCells(run('b'), from, NOW, 10)).toEqual([]);
  });
});
