import { describe, expect, it, vi } from 'vitest';
import { createRequestAdapter, type DesktopRequestBridge, type WatchUpdate } from './requestAdapter';
import { parseListReply, parseRequestReply, parseResultReply, parseWatchReply } from './requestContract';

const T0 = Date.parse('2026-12-23T10:00:00.000Z');
const FETCHED = '2026-12-23T10:00:00.000Z';
const RUN = { run_id: 'run-1', parent_run_id: null, harness: 'claude', kind: 'lead', state: 'running', retry_of: null };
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
const ROW = { ...SUMMARY, created_at: FETCHED, deadline_at: null };
const DETAIL = {
  ...SUMMARY,
  base_sha: 'a'.repeat(40),
  paths: ['engine/'],
  max_minutes: 60,
  repair_rounds: 0,
  patch_sha256: null,
  digest: 'b'.repeat(64),
  runs: [RUN],
};
const EVENT = { run_id: 'run-1', seq: 1, type: 'output', state: null, at: FETCHED, payload: { data: 'hi' } };
const listReply = (rows: unknown[] = [ROW]) => ({ state: 'live', fetched_at: FETCHED, requests: rows, next: null });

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
    ['checked without a finished change', listReply([{ ...ROW, checked: true }])],
    ['a duplicate request', listReply([ROW, ROW])],
    ['an impossible date', listReply([{ ...ROW, created_at: '2026-02-30T00:00:00Z' }])],
    ['no receipt time', { ...listReply(), fetched_at: 'now' }],
    ['an accepted read', { state: 'accepted' }],
    ['nothing', null],
  ])('rejects %s', (_name, raw) => {
    expect(() => parseListReply(raw)).toThrow(TypeError);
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
      approve: async () => ({ state: 'accepted' }),
      stopBranch: async () => ({ state: 'rejected', code: 'run_not_found' }),
      stopRequest: async () => 'ok',
      stopAll: async () => Promise.reject(new Error('DENIED')),
    });
    expect(await adapter.create({} as never)).toEqual({ state: 'indeterminate' });
    expect(await adapter.approve('req-1')).toEqual({ state: 'accepted' });
    expect(await adapter.stopBranch('run-1')).toEqual({ state: 'rejected', code: 'run_not_found' });
    expect(await adapter.stopRequest('req-1')).toEqual({ state: 'indeterminate' });
    expect(await adapter.stopAll()).toEqual({ state: 'indeterminate' });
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
