import { describe, expect, it } from 'vitest';
import { DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';
import type { LedgerReadResult, LedgerRunState } from '../../../ledger/ledgerContract';
import { buildAgents } from '../map/mapModel';
import { dayStartOf, reactorStateFrom, type ReactorInputs } from './reactorStateFrom';

const AS_OF = '2026-11-26T00:00:00Z';
const DAY = Date.parse('2026-11-25T00:00:00Z');
const agents = buildAgents();
const task = (over: Partial<SavantTask>): SavantTask => ({
  ...DEMO_SNAPSHOT.tasks[0]!,
  task_id: 'x',
  harness: 'Claude',
  status: 'todo',
  gateState: 'UNVERIFIED',
  updated_at: '2026-11-25T10:00:00Z',
  ...over,
});
const from = (over: Partial<ReactorInputs> = {}) =>
  reactorStateFrom({
    agents,
    tasks: [],
    tasksAsOf: AS_OF,
    workToday: () => 10,
    dayStart: DAY,
    ledger: null,
    ...over,
  });
const tool = (state: ReturnType<typeof from>, id: string) =>
  state.tools.find((item) => item.id === id)!;
const ledger = (state: 'live' | 'cached', ...runs: LedgerRunState[]): LedgerReadResult => ({
  state,
  source: 'engine_ledger',
  fetched_at: AS_OF,
  runs: runs.map((run, i) => ({
    run_id: `r${i}`,
    command_id: 'c',
    state: run,
    started_at: AS_OF,
    ended_at: null,
    receipt_ref: null,
  })),
});

describe('reactorStateFrom, sample tasks', () => {
  it('says SAMPLE and keeps the roster order', () => {
    const state = from();
    expect(state.source).toEqual({ state: 'sample', asOf: AS_OF });
    expect(state.tools.map((item) => item.id)).toEqual(agents.map((agent) => agent.id));
  });

  it('puts every open task in one stage', () => {
    const state = from({
      tasks: [
        task({ status: 'todo' }),
        task({ status: 'ready' }),
        task({ status: 'in-progress' }),
        task({ status: 'in-progress', gateState: 'AWAITING APPROVAL' }),
        task({ status: 'done', gateState: 'UNVERIFIED' }),
        task({ status: 'done', gateState: 'VERIFIED' }),
        task({ status: 'done', gateState: 'VERIFIED', updated_at: '2026-11-24T23:59:59Z' }),
      ],
    });
    expect(state.stages).toEqual({
      waiting: 2,
      running: 1,
      checking: 1,
      needsYou: 1,
      doneToday: 1,
    });
    expect(state.alive).toBe(2);
  });

  it('reads every spelling of a status that the rest of the app reads', () => {
    const verified = { gateState: 'VERIFIED' };
    const state = from({
      tasks: [
        task({ status: 'completed', ...verified }),
        task({ status: 'closed', ...verified }),
        task({ status: 'in_progress' }),
        task({ status: 'Running' }),
        task({ status: 'Ready' }),
      ],
    });
    expect(state.stages).toEqual({
      waiting: 1,
      running: 2,
      checking: 0,
      needsYou: 0,
      doneToday: 2,
    });
    expect(state.alive).toBe(2);
    expect(tool(state, 'claude')).toMatchObject({ state: 'running', active: 2 });
    expect(tool(from({ tasks: [task({ status: 'on-hold' })] }), 'claude').state).toBe('failed');
  });

  it('counts "today" from midnight where the owner is, not over the last 24 hours', () => {
    const read = new Date(2026, 10, 25, 19, 30);
    const at = (...hour: [day: number, hour: number]) => new Date(2026, 10, ...hour).toISOString();
    const dayStart = dayStartOf(read.toISOString());
    expect(dayStart).toBe(new Date(2026, 10, 25).getTime());
    const done = (updated_at: string) =>
      task({ status: 'done', gateState: 'VERIFIED', updated_at });
    const tasks = [done(at(24, 22)), done(at(25, 1)), done(at(25, 18))];
    expect(from({ tasks, dayStart }).stages!.doneToday).toBe(2);
  });

  it('gives each tool its worst state', () => {
    const running = task({ status: 'in-progress' });
    const asks = task({ status: 'in-progress', gateState: 'AWAITING APPROVAL' });
    const blocked = task({ status: 'blocked', gateState: 'BLOCKED' });
    expect(tool(from({ tasks: [running] }), 'claude')).toMatchObject({
      state: 'running',
      active: 1,
    });
    expect(tool(from({ tasks: [running, asks] }), 'claude')).toMatchObject({
      state: 'waiting',
      active: 2,
    });
    expect(tool(from({ tasks: [running, asks, blocked] }), 'claude').state).toBe('failed');
    expect(tool(from({ tasks: [running] }), 'codex')).toMatchObject({
      state: 'idle',
      active: 0,
      lastEventAt: null,
    });
    expect(tool(from(), 'opencode').state).toBe('signed-out');
  });

  it('shares add up to one, and are unknown when one reading is missing', () => {
    const sum = from().tools.reduce((total, item) => total + item.share!, 0);
    expect(sum).toBeCloseTo(1);
    const gap = from({ workToday: (id) => (id === 'grok' ? null : 10) });
    expect(gap.tools.every((item) => item.share === null)).toBe(true);
    expect(from({ workToday: () => 0 }).tools.every((item) => item.share === null)).toBe(true);
  });

  it('keeps what no store records unknown, never 0', () => {
    const state = from({ tasks: DEMO_SNAPSHOT.tasks });
    expect(state.tools.every((item) => Number.isNaN(item.eventsPerSecond))).toBe(true);
    expect(tool(state, 'grok').limitLeft).toBeNull();
    expect(tool(state, 'claude').limitLeft).toBeCloseTo(0.26);
  });
});

describe('reactorStateFrom, other sources', () => {
  it('counts live runs, and does not dress sample tools as live', () => {
    const state = from({
      tasks: DEMO_SNAPSHOT.tasks,
      ledger: ledger('live', 'running', 'stopping', 'queued', 'failed'),
    });
    expect(state.source.state).toBe('live');
    expect(state.alive).toBe(2);
    expect(state.stages).toBeNull();
    for (const item of state.tools) {
      expect(item).toMatchObject({
        state: 'unknown',
        share: null,
        limitLeft: null,
        lastEventAt: null,
      });
      expect(item.active).toBeNaN();
    }
  });

  it('is STALE for a cached ledger, and has no count when a run is in an unknown state', () => {
    const state = from({ ledger: ledger('cached', 'running', 'unknown') });
    expect(state.source).toMatchObject({ state: 'stale', asOf: AS_OF });
    expect(state.alive).toBeNull();
  });

  it('is UNKNOWN with a reason when nothing was read', () => {
    const state = from({ tasks: null, ledger: { state: 'denied' } });
    expect(state).toMatchObject({
      source: { state: 'unknown', asOf: null },
      stages: null,
      alive: null,
    });
    expect(state.source.reason).toMatch(/denied/);
    expect(from({ tasks: null }).source.reason).toBeTruthy();
  });
});
