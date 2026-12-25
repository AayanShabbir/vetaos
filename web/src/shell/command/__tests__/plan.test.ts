import { describe, expect, it } from 'vitest';
import type { SavantTask } from '../../../data/savant';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { LedgerRun } from '../../../ledger/ledgerContract';
import type { RequestDetail, RequestRow } from '../../../requests/requestContract';
import { EXAMPLE_REQUESTS } from '../../../stations/engine/approval/requestExample';
import { readAction, type ActionInfo } from '../actionInfo';
import { catalog, search } from '../catalog';
import { buildData, type DataInput } from '../data';
import { parse } from '../grammar';
import { planOf, type PlanContext } from '../plan';

const AT = '2026-12-24T10:00:00Z';
const detail = (id: string, state: RequestDetail['state'], runs: [id: string, tool: string, state: string][]): RequestDetail => ({
  ...EXAMPLE_REQUESTS[1]!,
  request_id: id,
  goal: `Goal of ${id}`,
  state,
  runs: runs.map(([run_id, harness, runState]) => ({ ...EXAMPLE_REQUESTS[1]!.runs[0]!, run_id, harness, state: runState })),
});
const row = (item: RequestDetail, created_at = AT): RequestRow => {
  const { request_id, state, reason, checked, kind, goal, repo, lead_harness, harnesses, runs_used, max_runs } = item;
  return { request_id, state, reason, checked, kind, goal, repo, lead_harness, harnesses, runs_used, max_runs, created_at, deadline_at: null, run_states: [] };
};
const DETAILS = [
  detail('req-1', 'active', [['run-a', 'codex', 'failed'], ['run-b', 'claude', 'running']]),
  detail('req-2', 'needs_owner', [['run-c', 'codex', 'queued']]),
];
const page = (state: 'live' | 'old' = 'live') => ({
  state,
  fetched_at: AT,
  data: { requests: [row(DETAILS[0]!), row(DETAILS[1]!, '2026-12-23T10:00:00Z')], next: null },
});
const ledgerRun = (run_id: string, state: LedgerRun['state'], hour: number): LedgerRun => ({
  run_id, command_id: 'cmd-9', state, started_at: `2026-12-24T${hour}:00:00Z`, ended_at: null, receipt_ref: null,
});
const copies = (state: 'live' | 'old' = 'live') => DETAILS.map((data) => ({ state, fetched_at: AT, data }));
const LIVE: DataInput = {
  now: Date.parse(AT) + 1000,
  desktop: true,
  hasRequests: true,
  requests: { page: page(), details: copies(), unread: 0, waiting: 0 },
  ledger: { state: 'live', source: 'engine_ledger', fetched_at: AT, runs: [ledgerRun('run-a', 'failed', 11), ledgerRun('run-z', 'failed', 12)] },
  tasks: DEMO_SNAPSHOT.tasks,
};

const ACTIONS: Record<string, ActionInfo> = {
  'map.stopRun': { label: 'Stop the run', blocked: null, outside: true },
  'map.pause': { label: 'Pause the run', blocked: 'Nothing is running', outside: true },
  'new.thing': { label: null, blocked: null, outside: true },
  'shell.sidebar': { label: 'Narrow the sidebar', blocked: null, outside: false },
};
const context = (input: Partial<DataInput> = {}, over: Partial<PlanContext> = {}): PlanContext => ({
  data: buildData({ ...LIVE, ...input }),
  actions: Object.keys(ACTIONS),
  readAction: (name) => ACTIONS[name] ?? { label: `Press ${name}`, blocked: null, outside: false },
  motion: { reduced: false, system: false },
  ...over,
});
const plan = (line: string, where = context()) => planOf(parse(line, { actions: where.actions, tools: [] }), where);

describe('planOf', () => {
  it('says what a list holds before Enter, newest first, with the tool of each run', () => {
    expect(plan('runs failed')).toMatchObject({
      say: 'Goes into the list of 2 failed runs. Arrows choose, Enter opens.',
      effect: { do: 'list' },
      list: { source: 'live', things: [{ id: 'run-z', tool: null }, { id: 'run-a', tool: 'Codex' }] },
    });
    expect(plan('runs waiting').list?.things.map((run) => run.id)).toEqual(['run-c']);
  });

  it('filters by tool and says how many runs did not name one', () => {
    expect(plan('runs failed codex')).toMatchObject({ list: { things: [{ id: 'run-a' }], note: '1 more run did not name a tool.' } });
    expect(plan('runs failed claude')).toMatchObject({ effect: null, say: 'No failed run of Claude is listed.' });
  });

  it('opens the first of a piped list', () => {
    expect(plan('runs failed codex | open')).toMatchObject({ effect: { do: 'open', thing: { id: 'run-a', row: 'request-row-req-1' } } });
    expect(plan('needs | open')).toMatchObject({ effect: { do: 'open', thing: { id: 'req-2' } } });
    expect(plan('runs running deepseek | open').effect).toBeNull();
  });

  it('never calls an unread list empty', () => {
    const blind = context({ requests: null, ledger: null });
    for (const line of ['runs', 'needs', 'runs failed | open']) {
      expect(plan(line, blind)).toMatchObject({ effect: null, say: expect.stringMatching(/^Not known: /) });
    }
    expect(plan('open run-a', blind).say).toMatch(/Not read: requests, runs/);
  });

  it('opens by id, by words that fit one thing, and asks when several fit', () => {
    expect(plan('open RUN-A').effect).toMatchObject({ do: 'open', thing: { id: 'run-a' } });
    expect(plan('open independent check').effect).toMatchObject({ thing: { id: 'demo-t08', screen: 'pipelines' } });
    expect(plan('open engineer')).toMatchObject({ effect: null, say: expect.stringMatching(/fit “engineer”.*Type the id/) });
    expect(plan('open nowhere')).toMatchObject({ effect: null });
  });

  it('asks twice for an action that may reach outside, and gives an action’s own refusal', () => {
    expect(plan('map.stopRun')).toMatchObject({ say: 'Stop the run.', outside: true, effect: { do: 'press' } });
    expect(plan('new.thing')).toMatchObject({ outside: true, say: expect.stringContaining('cannot say more') });
    expect(plan('shell.sidebar')).toMatchObject({ outside: false });
    expect(plan('map.pause')).toMatchObject({ effect: null, say: 'Nothing is running.' });
  });

  it('refuses what this version cannot do', () => {
    expect(plan('mute')).toMatchObject({ effect: null, say: expect.stringMatching(/sound/) });
    expect(plan('motion calm', context({}, { motion: { reduced: false, calm: true, system: false } }))).toMatchObject({ effect: null, say: 'Motion is already calm.' });
    expect(plan('motion calm').effect).toEqual({ do: 'motion', level: 'calm' });
    expect(plan('motion calm', context({}, { motion: { reduced: true, system: true } }))).toMatchObject({ effect: null, say: expect.stringMatching(/computer asks/) });
    expect(plan('motion full')).toMatchObject({ effect: null, say: 'Motion is already full.' });
    expect(plan('motion still').effect).toEqual({ do: 'motion', level: 'still' });
    expect(plan('motion full', context({}, { motion: { reduced: true, system: true } })).say).toMatch(/computer asks/);
  });

  it('gives mute and motion to their named actions once those exist', () => {
    const wired = context({}, { actions: ['sound.mute', 'motion.set'] });
    expect(plan('mute', wired).effect).toEqual({ do: 'press', name: 'sound.mute', arg: '' });
    expect(plan('motion calm', wired).effect).toEqual({ do: 'press', name: 'motion.set', arg: 'calm' });
  });
});

describe('buildData', () => {
  it('marks each list with where it came from', () => {
    expect(buildData(LIVE)).toMatchObject({ runs: { source: 'live' }, requests: { source: 'live' }, tasks: { source: 'sample' } });
    expect(buildData({ ...LIVE, requests: { ...LIVE.requests!, page: page('old') } }).runs.source).toBe('stale');
    const lost = { state: 'unreachable' as const, since: AT, message: 'Rig not reachable', last: page('old') as never };
    expect(buildData({ ...LIVE, requests: { ...LIVE.requests!, page: lost } }).requests).toMatchObject({ source: 'stale', note: 'Rig not reachable' });
    expect(buildData({ ...LIVE, desktop: false, ledger: null }).runs.source).toBe('sample');
    expect(buildData({ ...LIVE, tasks: null }).tasks.source).toBe('unknown');
    expect(buildData({ ...LIVE, requests: { ...LIVE.requests!, page: { state: 'denied' } }, ledger: null }).runs.things).toEqual([]);
  });

  it('keeps sample gates out of what needs the owner when the requests are real', () => {
    expect(buildData(LIVE).needs.things.map((item) => item.id)).toEqual(['req-2']);
    expect(buildData({ ...LIVE, desktop: false, ledger: null }).needs.things.map((item) => item.id)).toEqual(['req-2', 'demo-t06', 'demo-s02']);
  });

  it('puts request text on one line without characters that hide text', () => {
    const goal = 'Fix\n the \u202Eclock';
    const requests = { page: { ...page(), data: { requests: [{ ...row(DETAILS[0]!), goal }], next: null } }, details: [], unread: 1, waiting: 0 };
    const data = buildData({ ...LIVE, requests });
    expect(data.requests.things[0]!.title).toBe('Fix the clock');
    expect(data.runs.note).toMatch(/runs of 1 request could not be read/);
  });

  it('calls a list live only while every read in it is', () => {
    const read = LIVE.requests!;
    expect(buildData({ ...LIVE, requests: { ...read, details: copies('old') } }).runs.source).toBe('stale');
    const later = buildData({ ...LIVE, now: Date.parse(AT) + 31_000 });
    expect(later).toMatchObject({ requests: { source: 'stale' }, runs: { source: 'stale' }, needs: { source: 'stale' } });
    const older = '2026-12-24T09:00:00.5Z';
    const mixed = { ...read, details: [{ ...copies()[0]!, fetched_at: older }, copies()[1]!] };
    expect(buildData({ ...LIVE, requests: mixed }).runs).toMatchObject({ source: 'stale', readAt: older });
  });

  it('does not call an unchecked report done', () => {
    const report = { ...row(DETAILS[0]!), kind: 'report' as const, state: 'done' as const, checked: false };
    const words = [report, { ...report, checked: true }].map((item) => {
      const requests = { ...LIVE.requests!, page: { ...page(), data: { requests: [item], next: null } } };
      return buildData({ ...LIVE, requests }).requests.things[0]!.word;
    });
    expect(words).toEqual(['Not checked', 'Done']);
  });

  it('does not say that nothing is there while older records or runs were not read', () => {
    const quiet = { ...page(), data: { requests: [row(DETAILS[0]!)], next: 'req-1' } };
    const partial = context({ ledger: null, requests: { page: quiet, details: [], unread: 0, waiting: 1 } });
    expect(plan('needs', partial).say).toBe('Nothing here needs you, but older requests were not read.');
    expect(plan('runs failed', partial)).toMatchObject({
      say: 'None yet. The list is still being read.',
      list: { note: expect.stringContaining('Still reading the runs of 1 request.') },
    });
    const all = context({ requests: { page: { ...quiet, data: { ...quiet.data, next: null } }, details: [], unread: 0, waiting: 0 } });
    expect(plan('needs', all).say).toBe('Nothing needs you.');
  });

  it('does not guess a state it has no word for', () => {
    const odd = { ...DEMO_SNAPSHOT.tasks[0]!, status: 'constructor' } as SavantTask;
    expect(buildData({ ...LIVE, tasks: [odd] }).tasks.things[0]!.word).toBe('State not known');
  });
});

describe('search', () => {
  const find = (query: string) => {
    const where = context();
    return search(query, catalog(where), where.data.needs);
  };
  it('covers every kind of thing, best match first', () => {
    expect(find('map')[0]).toMatchObject({ title: 'Screens' });
    expect(find('map')[0]!.entries[0]).toMatchObject({ label: 'Engine · Topology', key: '5' });
    const titleOf = (query: string) => find(query).map((group) => group.title);
    expect(titleOf('run-a')).toContain('Runs');
    expect(titleOf('independent check')).toContain('Tasks');
    expect(titleOf('deepseek')).toContain('Tools');
    expect(titleOf('appearance')).toContain('Settings');
    expect(titleOf('stop the run')[0]).toBe('Actions');
    expect(titleOf('goal of req-2')).toContain('Requests');
  });
  it('starts with what needs the owner and has no glass entries', () => {
    expect(find('')[0]).toMatchObject({ title: 'Needs you', entries: [{ id: 'needs-request-req-2' }] });
    expect(find('glass')).toEqual([]);
  });
});

describe('what stays in this window', () => {
  it.each([
    'brief.open', 'inbox.open', 'knowledge.zoomIn', 'cameras.choose', 'clipping.setIn', 'workshop.close',
  ])('%s runs on one Enter', (name) => expect(readAction(name, '').outside).toBe(false));

  it.each(['knowledge.confirmWrite', 'some.newAction'])('%s asks for a second one', (name) =>
    expect(readAction(name, '').outside).toBe(true),
  );
});

describe('go workspace', () => {
  it('says why not while the sheet is open, in the line and in the search', () => {
    const open = (blocked: string | null): PlanContext => ({
      data: buildData(LIVE),
      actions: ['map.openWorkspace'],
      readAction: () => ({ label: 'Open the workspace sheet', blocked, outside: false }),
      motion: { reduced: false, system: false },
    });
    const line = parse('go workspace', { actions: [], tools: [] });
    expect(planOf(line, open(null)).effect).toMatchObject({ do: 'go' });
    const shut = open('The workspace sheet is already open');
    expect(planOf(line, shut)).toMatchObject({ effect: null, say: 'The workspace sheet is already open.' });
    const entry = catalog(shut)[0]!.entries.find((item) => item.id === 'go-workspace');
    expect(entry?.plan.effect).toBeNull();
  });
});
