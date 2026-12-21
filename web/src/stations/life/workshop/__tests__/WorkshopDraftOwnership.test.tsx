import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import type { LocalDraft } from '../../../../desktop/bridge';
import { resetLifeSelection } from '../../lifeSelection';

// Frozen regression tests for Workshop pending-draft ownership and stale discard.
// The stateful mock supports both the legacy preload API (write/delete by account)
// and the guarded owned API, mirroring desktop/src/localStoreService.mjs.
type Entry = { draft: LocalDraft; updatedAt: string; owner?: string };
type Rec = Entry & { history: Entry[] };

const D2: LocalDraft = { workspace_id: 'notes', title: 'Existing draft', body: 'keep me' };
const W2: LocalDraft = { workspace_id: 'workshop', title: 'User edit', body: 'newer completed draft' };
const T0 = '2025-12-15T00:00:00.000Z';

function makeTrack(kind: 'video' | 'audio') {
  const track = {
    kind,
    readyState: 'live' as 'live' | 'ended',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
  };
  return track;
}

function makeStream(...tracks: ReturnType<typeof makeTrack>[]) {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type WritePlan = { phase: 'before' | 'after'; gate?: ReturnType<typeof deferred<void>>; rejectAfter?: boolean };

function snapshotEntry(entry: Entry): Entry {
  return {
    draft: { ...entry.draft },
    updatedAt: entry.updatedAt,
    ...(entry.owner ? { owner: entry.owner } : {}),
  };
}

function installStore(opts: { fixedStamp?: string } = {}) {
  let stored: Rec | null = null;
  let clock = 0;
  let nextWrite: WritePlan | null = null;
  const canceled = new Set<string>();
  const stamp = () => opts.fixedStamp ?? `2026-12-16T00:00:${String(++clock).padStart(2, '0')}.000Z`;

  const commit = (draft: LocalDraft, owner?: string) => {
    const updatedAt = stamp();
    const history = stored ? [snapshotEntry(stored), ...stored.history] : [];
    stored = {
      draft: { ...draft },
      updatedAt,
      ...(owner ? { owner } : {}),
      history,
    };
    return updatedAt;
  };

  const runWrite = async (draft: LocalDraft, owner?: string) => {
    const plan = nextWrite;
    nextWrite = null;
    if (plan?.phase === 'before') await plan.gate!.promise;
    if (owner && canceled.has(owner)) return { canceled: true as const };
    const updatedAt = commit(draft, owner);
    if (plan?.phase === 'after') {
      if (plan.gate) await plan.gate.promise;
      if (plan.rejectAfter) throw new Error('reply lost after commit');
    }
    return { canceled: false as const, updatedAt };
  };

  const draftRead = vi.fn(async () =>
    stored
      ? { state: 'present', updatedAt: stored.updatedAt, draft: { ...stored.draft } }
      : { state: 'absent' },
  );
  const draftWrite = vi.fn(async (_acct: string, draft: LocalDraft) => {
    const result = await runWrite(draft);
    return { ok: true, updatedAt: result.updatedAt };
  });
  const draftWriteOwned = vi.fn(async (_acct: string, draft: LocalDraft, owner: string) => {
    const result = await runWrite(draft, owner);
    if (result.canceled) return { ok: false, reason: 'canceled' };
    return { ok: true, updatedAt: result.updatedAt };
  });
  const draftCancel = vi.fn(async (_acct: string, owner: string) => {
    canceled.add(owner);
    if (stored && stored.owner === owner) {
      const history = stored.history;
      let index = 0;
      while (index < history.length) {
        const candidate = history[index];
        if (!candidate) break;
        if (candidate.owner && canceled.has(candidate.owner)) {
          index += 1;
          continue;
        }
        break;
      }
      const restored = history[index];
      stored = restored
        ? {
            ...snapshotEntry(restored),
            history: history.slice(index + 1).filter((entry) => !(entry.owner && canceled.has(entry.owner))),
          }
        : null;
      return { ok: true, canceled: true };
    }
    if (stored) {
      stored.history = stored.history.filter((entry) => entry.owner !== owner);
    }
    return { ok: true, canceled: false };
  });
  const draftDelete = vi.fn(async () => {
    const deleted = stored !== null;
    stored = null;
    return { ok: true, deleted };
  });
  const draftDeleteOwned = vi.fn(async (_acct: string, owner: string) => {
    canceled.add(owner);
    if (stored && stored.owner === owner) {
      stored = null;
      return { ok: true, deleted: true };
    }
    return { ok: true, deleted: false };
  });

  return {
    draftRead,
    draftWrite,
    draftWriteOwned,
    draftCancel,
    draftDelete,
    draftDeleteOwned,
    seedRegular(draft: LocalDraft, updatedAt?: string) {
      stored = { draft: { ...draft }, updatedAt: updatedAt ?? stamp(), history: [] };
    },
    holdNextWrite(phase: 'before' | 'after') {
      const gate = deferred<void>();
      nextWrite = { phase, gate };
      return gate;
    },
    failNextWriteAfterCommit() {
      nextWrite = { phase: 'after', rejectAfter: true };
    },
    peek: () => stored as Rec | null,
  };
}

function mount(store: ReturnType<typeof installStore>) {
  const arm = vi.fn(async () => ({ armed: true }));
  const release = vi.fn(async () => ({ released: true }));
  const tracks: ReturnType<typeof makeTrack>[] = [];
  const getUserMedia = vi.fn(async (c: MediaStreamConstraints) => {
    const t = makeTrack(c.audio ? 'audio' : 'video');
    tracks.push(t);
    return makeStream(t);
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: {
        read: store.draftRead,
        write: store.draftWrite,
        delete: store.draftDelete,
        writeOwned: store.draftWriteOwned,
        deleteOwned: store.draftDeleteOwned,
        cancel: store.draftCancel,
      },
    },
    workshop: { capture: { arm, release } },
  };
  const view = render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return { arm, release, getUserMedia, tracks, view };
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const tick = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function openLive() {
  fireEvent.click(screen.getByTestId('workshop-pinned-project'));
  fireEvent.click(screen.getByTestId('workshop-view-live'));
}

async function holdAndRelease(m: ReturnType<typeof mount>) {
  openLive();
  const pad = screen.getByRole('button', { name: /hold to talk/i });
  fireEvent.pointerDown(pad);
  await waitFor(() => expect(m.getUserMedia).toHaveBeenCalledTimes(1));
  await tick(20);
  fireEvent.pointerUp(pad);
}

function closeWorkshop() {
  fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
}

beforeEach(() => {
  localStorage.clear();
  resetLifeSelection();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  vi.restoreAllMocks();
});

describe('Workshop draft ownership regressions', () => {
  it('closing with a pending write removes the stale draft and reopens clean', async () => {
    const s = installStore();
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));

    closeWorkshop();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()).toBeNull();
    openLive();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
  });

  it('unmount with a pending write restores the pre-existing draft', async () => {
    const s = installStore();
    s.seedRegular(D2, T0);
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));

    m.view.unmount();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(D2);
  });

  it('closing with a pending write restores the pre-existing draft', async () => {
    const s = installStore();
    s.seedRegular(D2, T0);
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));

    closeWorkshop();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(D2);
  });

  it('a newer draft written before a delayed pending write survives the late write', async () => {
    const s = installStore();
    const m = mount(s);
    const gate = s.holdNextWrite('before');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));

    closeWorkshop();
    s.seedRegular(W2);
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(W2);
  });

  it('a newer draft written before late cancellation cleanup survives', async () => {
    const s = installStore();
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));

    s.seedRegular(W2);
    closeWorkshop();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(W2);
  });

  it('lost write reply with identical timestamp restores the pre-existing draft', async () => {
    const s = installStore({ fixedStamp: T0 });
    s.seedRegular(D2, T0);
    const m = mount(s);
    s.failNextWriteAfterCommit();
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned.mock.calls.length + s.draftWrite.mock.calls.length).toBe(1));
    await tick();
    expect(s.peek()?.draft).toEqual(D2);
    expect(s.peek()?.updatedAt).toBe(T0);
  });

  it('stale discard does not delete a newer regular write with identical time and content', async () => {
    const s = installStore({ fixedStamp: T0 });
    const m = mount(s);
    await holdAndRelease(m);
    const draftElement = await screen.findByTestId('ptt-draft');
    const saved = s.peek();
    s.seedRegular({ ...saved!.draft }, T0);

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    await tick();
    expect(draftElement).not.toBeInTheDocument();
    expect(s.peek()?.draft).toEqual(saved!.draft);
  });

  it('close after a completed draft keeps it, and matching discard removes it', async () => {
    const s = installStore();
    const m = mount(s);
    await holdAndRelease(m);
    const draftElement = await screen.findByTestId('ptt-draft');
    const saved = s.peek();

    closeWorkshop();
    await tick();
    expect(s.peek()?.draft).toEqual(saved!.draft);

    openLive();
    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(m.getUserMedia).toHaveBeenCalledTimes(2));
    await tick(20);
    fireEvent.pointerUp(pad);
    const nextDraft = await screen.findByTestId('ptt-draft');
    expect(nextDraft).toBeInTheDocument();
    expect(draftElement).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    await waitFor(() => expect(s.peek()).toBeNull());
  });
});
