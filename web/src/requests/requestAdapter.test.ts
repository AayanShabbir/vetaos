import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createRequestAdapter, type DesktopRequestBridge, type WatchUpdate } from './requestAdapter';
import {
  parseListReply,
  parseRequestReply,
  parseResultReply,
  parseToolsReply,
  parseUsageReply,
  parseWatchReply,
} from './requestContract';

const T0 = Date.parse('2026-12-23T10:00:00.000Z');
const FETCHED = '2026-12-23T10:00:00.000Z';
// Given by the real Engine; engine/tests/test_e2_reports_cost.py fails when it answers something else.
const ANSWERS = JSON.parse(readFileSync(resolve(process.cwd(), '../desktop/test/vectors/engine_answers.json'), 'utf8'));
const RUN = {
  run_id: 'run-1',
  parent_run_id: null,
  harness: 'claude',
  kind: 'lead',
  state: 'running',
  retry_of: null,
  usage: { tokens_in: null, tokens_out: null, tokens_cached: null, cost_usd: null, cost_source: null },
};
const SUMMARY = {
  request_id: 'req-1',
  state: 'active',
  reason: null,
  checked: false,
  kind: 'change',
  goal: 'Fix it',
  repo: 'vetaos',
  lead_harness: 'claude',
  harnesses: ['claude'],
  runs_used: 1,
  max_runs: 6,
};
const ROW = { ...SUMMARY, created_at: FETCHED, deadline_at: null, run_states: [] };
const DETAIL = {
  ...SUMMARY,
  base_sha: 'a'.repeat(40),
  paths: ['engine/'],
  max_minutes: 60,
  repair_rounds: 0,
  patch_sha256: null,
  digest: 'b'.repeat(64),
  runs: [RUN],
  usage: ANSWERS.draft.usage,
};
const DRAFT = { ...DETAIL, state: 'draft', runs: [], runs_used: 0 };
const EVENT = { run_id: 'run-1', seq: 1, type: 'output', state: null, at: FETCHED, payload: { data: 'hi' } };
const listReply = (rows: unknown[] = [ROW]) => ({ state: 'live', fetched_at: FETCHED, requests: rows, next: null });
const TOOL = {
  harness: 'claude',
  enabled: true,
  version: '2.1.357',
  queued: 1,
  last_run_at: FETCHED,
  last_run_ok: false,
  last_error: 'no_memory',
};
const USAGE_TOTAL = {
  day: '2026-12-23',
  harness: 'claude',
  model: 'claude-sonnet-4-5-20250929',
  runs: 2,
  tokens_in: { known: 100, unknown_runs: 1 },
  tokens_out: { known: 50, unknown_runs: 0 },
  tokens_cached: { known: 50, unknown_runs: 1 },
  cost_usd: { known: 0.1, unknown_runs: 1 },
  cost_sources: ['claude_result'],
};
const USAGE = {
  days: 30,
  from: '2026-11-24',
  to: '2026-12-23',
  longest_run_seconds: 120,
  totals: [USAGE_TOTAL],
};
const toolsReply = (tools: unknown[] = [TOOL]) => ({ state: 'live', fetched_at: FETCHED, tools });
const usageReply = (overrides: Record<string, unknown> = {}) => ({
  state: 'live',
  fetched_at: FETCHED,
  ...USAGE,
  ...overrides,
});

function setup(overrides: Partial<Record<keyof DesktopRequestBridge, unknown>> = {}) {
  const clock = { now: T0 };
  const bridge = overrides as unknown as DesktopRequestBridge;
  return { clock, adapter: createRequestAdapter(bridge, { now: () => clock.now, maxAgeMs: 1000, retryMs: 1 }) };
}

describe('request contract', () => {
  it('accepts well-formed replies', () => {
    expect(parseListReply(listReply())).toEqual({
      state: 'live',
      fetched_at: FETCHED,
      data: { requests: [ROW], next: null },
    });
    expect(parseRequestReply({ state: 'live', fetched_at: FETCHED, request: DETAIL }, 'req-1').state).toBe('live');
  });

  it.each([
    ['an unknown state', listReply([{ ...ROW, state: 'merged' }])],
    ['a missing key', listReply([{ ...ROW, goal: undefined }])],
    ['an extra key', listReply([{ ...ROW, token: 'x' }])],
    ['checked before the end', listReply([{ ...ROW, checked: true }])],
    ['a finished change that is not checked', listReply([{ ...ROW, state: 'done' }])],
    ['a duplicate request', listReply([ROW, ROW])],
    ['an impossible date', listReply([{ ...ROW, created_at: '2026-02-30T00:00:00Z' }])],
    ['no receipt time', { ...listReply(), fetched_at: 'now' }],
    ['an accepted read', { state: 'accepted' }],
    ['nothing', null],
  ])('rejects %s', (_name, raw) => {
    expect(() => parseListReply(raw)).toThrow(TypeError);
  });

  it('reads every answer of the real Engine', () => {
    const live = (key: string, value: unknown) => ({ state: 'live', fetched_at: FETCHED, [key]: value });
    expect(parseListReply({ state: 'live', fetched_at: FETCHED, ...ANSWERS.list })).toMatchObject({ data: ANSWERS.list });
    for (const { read, result } of [ANSWERS.change, ANSWERS.report]) {
      const request = { ...read };
      delete request.terms; // the desktop keeps the terms to itself
      expect(parseRequestReply(live('request', request), read.request_id)).toMatchObject({ data: request });
      expect(parseResultReply(live('result', result), read.request_id)).toMatchObject({ data: result });
    }
  });

  it('rejects another request, a bad run and a bad event', () => {
    const reply = { state: 'live', fetched_at: FETCHED, request: DETAIL };
    expect(() => parseRequestReply(reply, 'req-2')).toThrow(TypeError);
    expect(() =>
      parseRequestReply({ ...reply, request: { ...DETAIL, runs: [{ ...RUN, state: 'fine' }] } }, 'req-1'),
    ).toThrow(TypeError);
    expect(() => parseResultReply({ state: 'live', fetched_at: FETCHED, result: {} }, 'req-1')).toThrow(TypeError);
    expect(() =>
      parseWatchReply({ state: 'live', fetched_at: FETCHED, events: [{ ...EVENT, seq: '1' }], after: null, ended: false }),
    ).toThrow(TypeError);
  });

  it('accepts tool status and daily usage, and rejects a bad row or window', () => {
    expect(parseToolsReply(toolsReply())).toEqual({
      state: 'live',
      fetched_at: FETCHED,
      data: { tools: [TOOL] },
    });
    expect(parseUsageReply(usageReply())).toEqual({
      state: 'live',
      fetched_at: FETCHED,
      data: USAGE,
    });
    for (const bad of [
      toolsReply([{ ...TOOL, extra: true }]),
      toolsReply([{ ...TOOL, enabled: 'yes' }]),
      toolsReply([{ ...TOOL, last_error: 'e'.repeat(257) }]),
      toolsReply([{ ...TOOL, last_run_at: 'now' }]),
    ]) {
      expect(() => parseToolsReply(bad)).toThrow(TypeError);
    }
    for (const bad of [
      usageReply({ extra: 1 }),
      usageReply({ days: 0 }),
      usageReply({ days: 401 }),
      usageReply({ from: '2026-02-30' }),
      usageReply({ longest_run_seconds: -1 }),
      usageReply({ totals: [{ ...USAGE_TOTAL, tokens_in: { known: 1 } }] }),
      usageReply({ totals: [{ ...USAGE_TOTAL, model: 'm'.repeat(257) }] }),
      { ...usageReply(), state: 'accepted' },
    ]) {
      expect(() => parseUsageReply(bad)).toThrow(TypeError);
    }
  });
});

describe('request adapter', () => {
  it('says since when the Rig is not reachable and marks what it read before as old', async () => {
    const list = vi.fn().mockResolvedValueOnce(listReply()).mockResolvedValue({ state: 'unreachable' });
    const { adapter, clock } = setup({ list });
    expect((await adapter.list()).state).toBe('live');
    clock.now = T0 + 5000;
    await adapter.list();
    clock.now = T0 + 9000;
    expect(await adapter.list()).toEqual({
      state: 'unreachable',
      since: '2026-12-23T10:00:05.000Z',
      message: 'Rig not reachable since 2026-12-23T10:00:05.000Z',
      last: { state: 'old', fetched_at: FETCHED, data: { requests: [ROW], next: null } },
    });
    list.mockResolvedValue(listReply());
    await adapter.list();
    list.mockResolvedValue({ state: 'unreachable' });
    clock.now = T0 + 20_000;
    expect(await adapter.list()).toMatchObject({ since: '2026-12-23T10:00:20.000Z' });
  });

  it('invents nothing: no earlier data, malformed data and late data are said as they are', async () => {
    const read = vi.fn().mockResolvedValueOnce({ state: 'unreachable' }).mockResolvedValueOnce({ state: 'live' });
    const { adapter, clock } = setup({ read });
    expect(await adapter.read('req-1')).toMatchObject({ state: 'unreachable', last: null });
    expect(await adapter.read('req-1')).toEqual({ state: 'unavailable', last: null });
    read.mockResolvedValue({ state: 'live', fetched_at: FETCHED, request: DETAIL });
    clock.now = T0 + 1001;
    expect(await adapter.read('req-1')).toMatchObject({ state: 'old', fetched_at: FETCHED });
  });

  it('does not refill lastRead from a read started before access was denied', async () => {
    let release!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const list = vi
      .fn()
      .mockResolvedValueOnce(listReply())
      .mockReturnValueOnce(pending)
      .mockResolvedValue({ state: 'unreachable' });
    const create = vi.fn().mockResolvedValue({ state: 'denied' });
    const { adapter } = setup({ list, create });
    await adapter.list();
    const slow = adapter.list();
    await adapter.create({} as never);
    release(listReply());
    expect(await slow).toEqual({ state: 'denied' });
    expect(await adapter.list()).toMatchObject({ state: 'unreachable', last: null });
  });

  it('drops earlier data when access is denied', async () => {
    const list = vi.fn().mockResolvedValueOnce(listReply()).mockResolvedValueOnce({ state: 'denied' });
    list.mockResolvedValue({ state: 'unreachable' });
    const { adapter } = setup({ list });
    await adapter.list();
    expect(await adapter.list()).toEqual({ state: 'denied' });
    expect(await adapter.list()).toMatchObject({ last: null });
  });

  it.each(['watch', 'stopAll', 'create'] as const)('drops earlier data when %s is denied', async (operation) => {
    const list = vi.fn().mockResolvedValueOnce(listReply()).mockResolvedValue({ state: 'unreachable' });
    const { adapter } = setup({ list, [operation]: async () => ({ state: 'denied' }) });
    await adapter.list();
    if (operation === 'watch') await adapter.watch('req-1', () => {}, new AbortController().signal);
    else if (operation === 'create') await adapter.create({} as never);
    else await adapter.stopAll();
    expect(await adapter.list()).toMatchObject({ state: 'unreachable', last: null });
  });

  it('never reports an action as done without a valid answer', async () => {
    const { adapter } = setup({
      create: async () => ({ state: 'accepted' }),
      read: async () => ({ state: 'live', fetched_at: FETCHED, request: DRAFT }),
      approve: async () => ({ state: 'accepted' }),
      stopBranch: async () => ({ state: 'rejected', code: 'run_not_found' }),
      stopRequest: async () => 'ok',
      stopAll: async () => Promise.reject(new Error('DENIED')),
    });
    expect(await adapter.create({} as never)).toEqual({ state: 'indeterminate' });
    expect(await adapter.approve('req-1', DRAFT.digest)).toEqual({ state: 'accepted' });
    expect(await adapter.stopBranch('run-1')).toEqual({ state: 'rejected', code: 'run_not_found' });
    expect(await adapter.stopRequest('req-1')).toEqual({ state: 'indeterminate' });
    expect(await adapter.stopAll()).toEqual({ state: 'indeterminate' });
  });

  it('approves only the request that was seen: a draft, read just now, with that digest', async () => {
    const live = (request: unknown) => ({ state: 'live', fetched_at: FETCHED, request });
    const approve = vi.fn(async () => ({ state: 'accepted' }));
    for (const [answer, expected] of [
      [live({ ...DRAFT, digest: 'c'.repeat(64) }), { state: 'rejected', code: 'digest_changed' }],
      [live(DETAIL), { state: 'rejected', code: 'not_draft' }],
      [{ ...live(DRAFT), fetched_at: '2026-12-23T09:59:00.000Z' }, { state: 'unavailable' }],
      [{ state: 'unavailable' }, { state: 'unavailable' }],
      [{ state: 'unreachable' }, { state: 'unreachable' }],
      [{ state: 'denied' }, { state: 'denied' }],
    ] as const) {
      const { adapter } = setup({ approve, read: async () => answer });
      expect(await adapter.approve('req-1', DRAFT.digest)).toEqual(expected);
    }
    expect(approve).not.toHaveBeenCalled();

    const { adapter } = setup({ approve, read: async () => live(DRAFT) });
    expect(await adapter.approve('req-1', DRAFT.digest)).toEqual({ state: 'accepted' });
    // The whole digest goes to the desktop app, so that it can refuse as well.
    expect(approve.mock.calls).toEqual([['req-1', DRAFT.digest]]);
  });

  it('watches across an outage without a gap or a repeat, and stops at the end', async () => {
    const batch = (events: unknown[], after: string, ended = false) => ({
      state: 'live',
      fetched_at: FETCHED,
      events,
      after,
      ended,
    });
    const watch = vi
      .fn()
      .mockResolvedValueOnce(batch([EVENT], 'run-1:1'))
      .mockResolvedValueOnce({ state: 'unreachable' })
      .mockResolvedValueOnce(batch([{ ...EVENT, seq: 2 }], 'run-1:2', true));
    const { adapter } = setup({ watch });
    const updates: WatchUpdate[] = [];
    await adapter.watch('req-1', (update) => updates.push(update), new AbortController().signal);
    expect(watch.mock.calls.map((args) => args[1])).toEqual([null, 'run-1:1', 'run-1:1']);
    expect(updates.map((update) => update.state)).toEqual(['live', 'unreachable', 'live']);
  });

  it('reads tool status and daily usage, and invents nothing on a bad or unreachable reply', async () => {
    const tools = vi.fn().mockResolvedValueOnce(toolsReply()).mockResolvedValueOnce({ state: 'unavailable' });
    const usage = vi
      .fn()
      .mockResolvedValueOnce(usageReply())
      .mockResolvedValueOnce(usageReply())
      .mockResolvedValueOnce({ state: 'live', fetched_at: FETCHED, days: 30 });
    const { adapter } = setup({ tools, usage });
    expect(await adapter.tools()).toEqual({
      state: 'live',
      fetched_at: FETCHED,
      data: { tools: [TOOL] },
    });
    expect(await adapter.tools()).toEqual({
      state: 'unavailable',
      last: { state: 'old', fetched_at: FETCHED, data: { tools: [TOOL] } },
    });
    expect(await adapter.usage()).toEqual({ state: 'live', fetched_at: FETCHED, data: USAGE });
    expect(await adapter.usage(7)).toEqual({ state: 'live', fetched_at: FETCHED, data: USAGE });
    expect(await adapter.usage(30)).toEqual({ state: 'unavailable', last: null });
    expect(usage.mock.calls).toEqual([[null], [7], [30]]);
  });

  it('stops watching when aborted or refused', async () => {
    const controller = new AbortController();
    const watch = vi.fn(async () => ({ state: 'unreachable' }));
    const { adapter } = setup({ watch });
    await adapter.watch('req-1', () => controller.abort(), controller.signal);
    expect(watch).toHaveBeenCalledTimes(1);
    watch.mockResolvedValue({ state: 'denied' });
    await adapter.watch('req-1', () => {}, new AbortController().signal);
    expect(watch).toHaveBeenCalledTimes(2);
  });
});
