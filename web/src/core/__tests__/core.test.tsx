import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { coreRead, coreStore } from '../client';
import type { CoreBridge, Run, Snapshot } from '../contract';
import { useCoreLink, useCoreRead, useCoreTopic } from '../hooks';
import { bad, fakeCore, frame, good, snapshot } from './fakeCore';

const run = (run_id: string, state: Run['state'] = 'running'): Run =>
  ({ run_id, command_id: null, state, started_at: null, ended_at: null, receipt_ref: null });
const put = (seq: number, id: string, state?: Run['state']) => frame('runs', seq, { op: 'put', id, item: run(id, state) });
const plug = (core: CoreBridge) => {
  window.vetaosDesktop = { listWorkspaces: async () => null, core } as never;
};
const seen = (view: { items: ReadonlyMap<string, Run> | null }) => view.items && [...view.items.values()].map((r) => `${r.run_id} ${r.state}`);

afterEach(() => {
  coreStore.close();
  delete window.vetaosDesktop;
});

describe('the gateway client', () => {
  it('is off in a browser and reads nothing', async () => {
    expect(renderHook(() => useCoreLink()).result.current.state).toBe('off');
    expect(await coreRead('health', {})).toMatchObject({ ok: false, problem: { code: 'no_core' } });
  });

  it('follows a topic from its snapshot, and keeps frames that came while it was read', async () => {
    let give: (value: Snapshot) => void = () => {};
    const core = fakeCore({ snapshot: () => new Promise((done) => (give = (value) => done(good(value)))) });
    plug(core.bridge);
    const { result } = renderHook(() => useCoreTopic('runs'));
    await waitFor(() => expect(core.calls).toHaveLength(1));
    act(() => core.send(put(5, 'old'), put(6, 'b')));
    await act(async () => give(snapshot('runs', 5, [run('a')])));
    expect(seen(result.current)).toEqual(['a running', 'b running']);
    act(() => core.send(put(7, 'a', 'failed'), frame('runs', 8, { op: 'remove', id: 'b' })));
    expect(seen(result.current)).toEqual(['a failed']);
  });

  it('reads the snapshot again after a gap and after a resync', async () => {
    const answers = [snapshot('runs', 1, []), snapshot('runs', 9, [run('nine')]), snapshot('runs', 20, [run('twenty')])];
    const core = fakeCore({ snapshot: () => good(answers.shift()!) });
    plug(core.bridge);
    const { result } = renderHook(() => useCoreTopic('runs'));
    await waitFor(() => expect(seen(result.current)).toEqual([]));
    act(() => core.send(put(9, 'lost')));
    await waitFor(() => expect(seen(result.current)).toEqual(['nine running']));
    act(() => core.send(frame('runs', 20, { op: 'resync', why: 'slow' })));
    await waitFor(() => expect(seen(result.current)).toEqual(['twenty running']));
  });

  it('calls old data stale when the link breaks, and never empty', async () => {
    const core = fakeCore({ snapshot: () => good(snapshot('runs', 1, [run('a')])) });
    plug(core.bridge);
    const { result } = renderHook(() => useCoreTopic('runs'));
    await waitFor(() => expect(result.current.source.state).toBe('live'));
    act(() => core.setLink('down', 'The gateway stopped.'));
    expect(result.current.source).toMatchObject({ state: 'stale', reason: 'The gateway stopped.' });
    expect(seen(result.current)).toEqual(['a running']);
    act(() => core.setLink('up'));
    await waitFor(() => expect(result.current.source.state).toBe('live'));
    act(() => core.send(frame('runs', 2, { op: 'state', state: 'unknown', as_of: null, reason: 'The Engine does not answer.' })));
    expect(result.current.items).toBeNull();
  });

  it('keeps the last good answer of a read beside the problem', async () => {
    const answers = [good({ entries: [], unreadable: 0 }), bad('source_offline', 'The Engine does not answer.')];
    const core = fakeCore({ audit: () => answers.shift()! });
    plug(core.bridge);
    const { result } = renderHook(() => useCoreRead('audit', {}));
    await waitFor(() => expect(result.current.value).toEqual({ entries: [], unreadable: 0 }));
    act(() => result.current.again());
    expect(result.current.reading).toBe(true);
    await waitFor(() => expect(result.current.problem?.code).toBe('source_offline'));
    expect(result.current.value).toEqual({ entries: [], unreadable: 0 });
    expect(result.current.reading).toBe(false);
  });
});
