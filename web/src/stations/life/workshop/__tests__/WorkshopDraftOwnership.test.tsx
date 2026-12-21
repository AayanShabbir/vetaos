import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import type { LocalDraft } from '../../../../desktop/bridge';
import { resetLifeSelection } from '../../lifeSelection';

// Stateful mock for Workshop pending-draft reservations and scoped discard.
type Entry = { draft: LocalDraft; updatedAt: string; owner?: string };
type Rec = Entry & { prior: Entry | null; history: Entry[] };

const D2: LocalDraft = { workspace_id: 'notes', title: 'Existing draft', body: 'keep me' };
const W2: LocalDraft = { workspace_id: 'workshop', title: 'User edit', body: 'newer completed draft' };
const T0 = '2025-12-15T00:00:00.000Z';
const MAX_HISTORY = 8;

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
type ReservePlan = { phase: 'before' | 'after'; gate: ReturnType<typeof deferred<void>> };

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
  let reserveCounter = 0;
  let pendingReservation: string | null = null;
  let nextWrite: WritePlan | null = null;
  let nextReserve: ReservePlan | null = null;
  const stamp = () => opts.fixedStamp ?? `2026-12-16T00:00:${String(++clock).padStart(2, '0')}.000Z`;

  const applyOrdinaryCommit = (draft: LocalDraft) => {
    const updatedAt = stamp();
    stored = { draft: { ...draft }, updatedAt, prior: null, history: [] };
    pendingReservation = null;
    return updatedAt;
  };

  const applyOwnedCommit = (draft: LocalDraft, owner: string) => {
    if (stored && stored.owner && stored.history.length >= MAX_HISTORY) return null;
    const updatedAt = stamp();
    let prior: Entry | null = null;
    let history: Entry[] = [];
    if (stored && stored.owner) {
      prior = stored.prior;
      history = [snapshotEntry(stored), ...stored.history.map(snapshotEntry)];
    } else if (stored) {
      prior = { draft: { ...stored.draft }, updatedAt: stored.updatedAt };
    }
    stored = { draft: { ...draft }, updatedAt, owner, prior, history };
    return updatedAt;
  };

  const removeOwned = (owner: string) => {
    if (pendingReservation === owner) pendingReservation = null;
    if (!stored) return false;
    if (stored.owner === owner) {
      if (stored.history.length > 0) {
        const restored = stored.history[0];
        if (!restored) return false;
        stored = {
          draft: { ...restored.draft },
          updatedAt: restored.updatedAt,
          owner: restored.owner,
          prior: stored.prior,
          history: stored.history.slice(1).map(snapshotEntry),
        };
      } else if (stored.prior) {
        stored = {
          draft: { ...stored.prior.draft },
          updatedAt: stored.prior.updatedAt,
          prior: null,
          history: [],
        };
      } else {
        stored = null;
      }
      return true;
    }
    if (stored.owner && stored.history.some((entry) => entry.owner === owner)) {
      stored = {
        draft: { ...stored.draft },
        updatedAt: stored.updatedAt,
        owner: stored.owner,
        prior: stored.prior,
        history: stored.history.filter((entry) => entry.owner !== owner).map(snapshotEntry),
      };
    }
    return false;
  };

  const draftRead = vi.fn(async () =>
    stored
      ? { state: 'present', updatedAt: stored.updatedAt, draft: { ...stored.draft } }
      : { state: 'absent' },
  );
  const draftReserve = vi.fn(async () => {
    const token = `res-${++reserveCounter}`;
    const plan = nextReserve;
    nextReserve = null;
    if (plan?.phase === 'before') await plan.gate.promise;
    pendingReservation = token;
    if (plan?.phase === 'after') await plan.gate.promise;
    return { ok: true, reservation: token };
  });
  const draftWrite = vi.fn(async (_acct: string, draft: LocalDraft) => {
    const plan = nextWrite;
    nextWrite = null;
    if (plan?.phase === 'before') await plan.gate!.promise;
    const updatedAt = applyOrdinaryCommit(draft);
    if (plan?.phase === 'after') {
      if (plan.gate) await plan.gate.promise;
      if (plan.rejectAfter) throw new Error('reply lost after commit');
    }
    return { ok: true, updatedAt };
  });
  const draftWriteOwned = vi.fn(async (_acct: string, draft: LocalDraft, owner: string) => {
    const plan = nextWrite;
    nextWrite = null;
    if (plan?.phase === 'before') await plan.gate!.promise;
    if (pendingReservation !== owner) return { ok: false, reason: 'canceled' };
    const updatedAt = applyOwnedCommit(draft, owner);
    if (!updatedAt) {
      pendingReservation = null;
      return { ok: false, reason: 'overloaded' };
    }
    pendingReservation = null;
    if (plan?.phase === 'after') {
      if (plan.gate) await plan.gate.promise;
      if (plan.rejectAfter) throw new Error('reply lost after commit');
    }
    return { ok: true, updatedAt };
  });
  const draftComplete = vi.fn(async (_acct: string, owner: string) => {
    if (!stored || stored.owner !== owner) return { ok: true, completed: false };
    if (stored.history.length > 0) {
      stored = { ...stored, draft: { ...stored.draft }, history: [] };
    }
    return { ok: true, completed: true };
  });
  const draftCancel = vi.fn(async (_acct: string, owner: string) => ({
    ok: true,
    canceled: removeOwned(owner),
  }));
  const draftDelete = vi.fn(async () => {
    const deleted = stored !== null;
    stored = null;
    pendingReservation = null;
    return { ok: true, deleted };
  });
  const draftDeleteOwned = vi.fn(async (_acct: string, owner: string) => ({
    ok: true,
    deleted: removeOwned(owner),
  }));

  return {
    draftRead,
    draftReserve,
    draftWrite,
    draftWriteOwned,
    draftComplete,
    draftCancel,
    draftDelete,
    draftDeleteOwned,
    seedRegular(draft: LocalDraft, updatedAt?: string) {
      stored = { draft: { ...draft }, updatedAt: updatedAt ?? stamp(), prior: null, history: [] };
      pendingReservation = null;
    },
    holdNextWrite(phase: 'before' | 'after') {
      const gate = deferred<void>();
      nextWrite = { phase, gate };
      return gate;
    },
    holdNextReserve(phase: 'before' | 'after') {
      const gate = deferred<void>();
      nextReserve = { phase, gate };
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
        reserve: store.draftReserve,
        write: store.draftWrite,
        delete: store.draftDelete,
        writeOwned: store.draftWriteOwned,
        complete: store.draftComplete,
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
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));

    closeWorkshop();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()).toBeNull();
    expect(s.draftComplete).not.toHaveBeenCalled();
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
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));

    m.view.unmount();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(D2);
    expect(s.draftComplete).not.toHaveBeenCalled();
  });

  it('closing with a pending write restores the pre-existing draft', async () => {
    const s = installStore();
    s.seedRegular(D2, T0);
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));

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
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));

    closeWorkshop();
    s.seedRegular(W2);
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.peek()?.draft).toEqual(W2);
    expect(s.draftComplete).not.toHaveBeenCalled();
  });

  it('a newer draft written before late cancellation cleanup survives', async () => {
    const s = installStore();
    const m = mount(s);
    const gate = s.holdNextWrite('after');
    await holdAndRelease(m);
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));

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
    await waitFor(() => expect(s.draftWriteOwned).toHaveBeenCalledTimes(1));
    await tick();
    expect(s.peek()?.draft).toEqual(D2);
    expect(s.peek()?.updatedAt).toBe(T0);
    expect(s.draftComplete).not.toHaveBeenCalled();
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

  it('close after a completed draft keeps it, and discarding the newer draft does not resurface earlier PTT', async () => {
    const s = installStore();
    const m = mount(s);
    await holdAndRelease(m);
    await screen.findByTestId('ptt-draft');
    await waitFor(() => expect(s.draftComplete).toHaveBeenCalledTimes(1));
    const first = s.peek();
    expect(first?.owner).toBeTruthy();

    closeWorkshop();
    await tick();
    expect(s.peek()?.draft).toEqual(first!.draft);
    expect(s.peek()?.updatedAt).toBe(first!.updatedAt);

    openLive();
    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(m.getUserMedia).toHaveBeenCalledTimes(2));
    await tick(20);
    fireEvent.pointerUp(pad);
    const nextDraft = await screen.findByTestId('ptt-draft');
    expect(nextDraft).toBeInTheDocument();
    await waitFor(() => expect(s.draftComplete).toHaveBeenCalledTimes(2));
    expect(s.peek()?.owner).not.toEqual(first!.owner);

    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    await tick();
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
    expect(s.peek()).toBeNull();
  });

  it('closing while reservation is pending cancels the reservation with no write or stale UI', async () => {
    const s = installStore();
    s.seedRegular(D2, T0);
    const m = mount(s);
    openLive();
    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(m.getUserMedia).toHaveBeenCalledTimes(1));
    await tick(20);
    const gate = s.holdNextReserve('after');
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(s.draftReserve).toHaveBeenCalledTimes(1));

    closeWorkshop();
    await act(async () => {
      gate.resolve();
    });
    await tick();
    expect(s.draftWriteOwned).not.toHaveBeenCalled();
    expect(s.draftCancel).toHaveBeenCalledTimes(1);
    expect(s.draftComplete).not.toHaveBeenCalled();
    expect(s.peek()?.draft).toEqual(D2);
    expect(s.peek()?.updatedAt).toBe(T0);
    openLive();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
  });
});
