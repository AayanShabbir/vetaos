import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import type { LocalDraft } from '../../../../desktop/bridge';
import { resetLifeSelection } from '../../lifeSelection';

type FakeTrack = {
  kind: 'video' | 'audio';
  readyState: 'live' | 'ended';
  stop: ReturnType<typeof vi.fn>;
};

function makeTrack(kind: FakeTrack['kind']): FakeTrack {
  const track: FakeTrack = {
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
  };
  return track;
}

function makeStream(...tracks: FakeTrack[]) {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
  } as unknown as MediaStream;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function installBridge() {
  const arm = vi.fn(async () => ({ armed: true }));
  const release = vi.fn(async () => ({ released: true }));
  const draftWrite = vi.fn(async () => ({ ok: true, updatedAt: '2026-12-16T00:00:00.000Z' }));
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: {
        read: vi.fn(async () => ({ state: 'absent' })),
        write: draftWrite,
        delete: vi.fn(async () => ({ ok: true })),
      },
    },
    workshop: { capture: { arm, release } },
  };
  return { arm, release, draftWrite };
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function installMediaDevices(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

function renderLife() {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function openLiveWorkshop() {
  fireEvent.click(screen.getByTestId('workshop-pinned-project'));
  fireEvent.click(screen.getByTestId('workshop-view-live'));
}

beforeEach(() => {
  localStorage.clear();
  resetLifeSelection();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  if (originalMediaDevices) {
    Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  } else {
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  }
  vi.restoreAllMocks();
});

describe('Workshop lifecycle close paths', () => {
  it('Escape during pointer push-to-talk closes the surface and stops the microphone and bridge', async () => {
    const bridge = installBridge();
    const audio = makeTrack('audio');
    const getUserMedia = vi.fn(async () => makeStream(audio));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(audio.readyState).toBe('live'));
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(audio.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bridge.arm).toHaveBeenCalledTimes(1);

    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(bridge.release).toHaveBeenCalledTimes(1);

    openLiveWorkshop();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
  });

  it('Escape during Space push-to-talk closes the surface and stops the microphone and bridge', async () => {
    const bridge = installBridge();
    const audio = makeTrack('audio');
    const getUserMedia = vi.fn(async () => makeStream(audio));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    await waitFor(() => expect(audio.readyState).toBe('live'));
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(audio.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);

    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(bridge.release).toHaveBeenCalledTimes(1);
  });

  it('closing while the microphone request is pending stops the late stream with no extra request', async () => {
    const bridge = installBridge();
    const audio = makeTrack('audio');
    let resolveStream: (stream: MediaStream) => void = () => undefined;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveStream = resolve;
        }),
    );
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    expect(bridge.arm).toHaveBeenCalledWith({ kind: 'microphone' });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    await act(async () => {
      resolveStream(makeStream(audio));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(audio.readyState).toBe('ended');
    expect(bridge.release.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bridge.arm).toHaveBeenCalledTimes(1);
  });

  it('closing while the camera request is pending stops the late stream with no extra request', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    let resolveStream: (stream: MediaStream) => void = () => undefined;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveStream = resolve;
        }),
    );
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    await act(async () => {
      resolveStream(makeStream(video));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.release.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bridge.arm).toHaveBeenCalledTimes(1);
  });

  it('repeated close, unmount, re-open and re-hold stops every track with no extra sensor requests', async () => {
    const bridge = installBridge();
    const tracks = [makeTrack('audio'), makeTrack('audio'), makeTrack('audio')];
    let nextTrack = 0;
    const getUserMedia = vi.fn(async () => makeStream(tracks[nextTrack++] ?? makeTrack('audio')));
    installMediaDevices(getUserMedia);
    const view = renderLife();

    openLiveWorkshop();
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[0]!.readyState).toBe('live'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(tracks[0]!.stop).toHaveBeenCalledTimes(1);
    expect(bridge.release).toHaveBeenCalledTimes(1);

    openLiveWorkshop();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[1]!.readyState).toBe('live'));
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(tracks[1]!.stop).toHaveBeenCalledTimes(1);
    expect(bridge.release).toHaveBeenCalledTimes(2);

    openLiveWorkshop();
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[2]!.readyState).toBe('live'));
    view.unmount();
    expect(tracks[2]!.stop).toHaveBeenCalledTimes(1);
    expect(bridge.release).toHaveBeenCalledTimes(3);

    for (const track of tracks) {
      expect(track.readyState).toBe('ended');
    }
    expect(bridge.arm).toHaveBeenCalledTimes(3);
    expect(getUserMedia).toHaveBeenCalledTimes(3);
  });

  it('moves focus into the surface, returns it on close, and Escape during capture still stops capture', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => makeStream(video));
    installMediaDevices(getUserMedia);
    renderLife();
    const trigger = screen.getByTestId('workshop-pinned-project');
    fireEvent.click(trigger);
    const surface = screen.getByTestId('workshop-surface');
    expect(surface).toHaveFocus();

    fireEvent.click(screen.getByTestId('workshop-view-live'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('workshop-surface')).toBeInTheDocument();
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'released');

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    expect(screen.getByTestId('workshop-surface')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('stops the microphone when a held pointer releases off the pad, cancels, or the window blurs', async () => {
    const bridge = installBridge();
    const tracks = [makeTrack('audio'), makeTrack('audio'), makeTrack('audio')];
    let nextTrack = 0;
    const getUserMedia = vi.fn(async () => makeStream(tracks[nextTrack++] ?? makeTrack('audio')));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[0]!.readyState).toBe('live'));
    fireEvent.pointerUp(document.body);
    await waitFor(() => expect(tracks[0]!.readyState).toBe('ended'));
    expect(bridge.release).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[1]!.readyState).toBe('live'));
    fireEvent.pointerCancel(document.body);
    await waitFor(() => expect(tracks[1]!.readyState).toBe('ended'));
    expect(bridge.release).toHaveBeenCalledTimes(2);

    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(tracks[2]!.readyState).toBe('live'));
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    await waitFor(() => expect(tracks[2]!.readyState).toBe('ended'));
    expect(bridge.release).toHaveBeenCalledTimes(3);
  });

  it('writes no captured draft when the microphone stream was not acquired before release', async () => {
    const bridge = installBridge();
    let resolveStream: (stream: MediaStream) => void = () => undefined;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveStream = resolve;
        }),
    );
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pad = screen.getByRole('button', { name: /hold to talk/i });

    fireEvent.pointerDown(pad);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    fireEvent.pointerUp(pad);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    const late = makeTrack('audio');
    await act(async () => {
      resolveStream(makeStream(late));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(late.stop).toHaveBeenCalledTimes(1);
    expect(late.readyState).toBe('ended');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bridge.release).toHaveBeenCalledTimes(1);
  });

  it('Escape with a live camera and held microphone stops both tracks and keeps the surface', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const audio = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(makeStream(video))
      .mockResolvedValueOnce(makeStream(audio));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(audio.readyState).toBe('live'));

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(audio.readyState).toBe('ended'));
    expect(video.readyState).toBe('ended');
    expect(screen.getByTestId('workshop-surface')).toBeInTheDocument();
    expect(bridge.draftWrite).not.toHaveBeenCalled();
  });

  it('stale camera arm resolution after Stop and new Go live does not release the newer arm', async () => {
    const bridge = installBridge();
    const first = deferred<{ armed: boolean }>();
    const second = deferred<{ armed: boolean }>();
    bridge.arm.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => makeStream(video));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await waitFor(() => expect(bridge.arm).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await waitFor(() => expect(bridge.arm).toHaveBeenCalledTimes(2));
    const releasesBeforeStale = bridge.release.mock.calls.length;
    await act(async () => {
      first.resolve({ armed: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.release.mock.calls.length).toBe(releasesBeforeStale);
    expect(getUserMedia).not.toHaveBeenCalled();
    await act(async () => {
      second.resolve({ armed: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
  });

  it('stale microphone arm resolution after release and re-hold does not release the newer arm', async () => {
    const bridge = installBridge();
    const first = deferred<{ armed: boolean }>();
    const second = deferred<{ armed: boolean }>();
    bridge.arm.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const audio = makeTrack('audio');
    const getUserMedia = vi.fn(async () => makeStream(audio));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pad = screen.getByRole('button', { name: /hold to talk/i });

    fireEvent.pointerDown(pad);
    await waitFor(() => expect(bridge.arm).toHaveBeenCalledTimes(1));
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(pad).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(bridge.arm).toHaveBeenCalledTimes(2));
    const releasesBeforeStale = bridge.release.mock.calls.length;
    await act(async () => {
      first.resolve({ armed: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.release.mock.calls.length).toBe(releasesBeforeStale);
    await act(async () => {
      second.resolve({ armed: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(audio.readyState).toBe('live'));
  });

  it('a release that throws synchronously resets push-to-talk, writes no draft, and allows re-hold', async () => {
    const bridge = installBridge();
    const first = makeTrack('audio');
    const second = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(makeStream(first))
      .mockResolvedValueOnce(makeStream(second));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pad = screen.getByRole('button', { name: /hold to talk/i });

    bridge.release.mockImplementationOnce(() => {
      throw new Error('ipc gone');
    });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(first.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    await waitFor(() =>
      expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle'),
    );
    expect(first.readyState).toBe('ended');
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();

    fireEvent.pointerDown(pad);
    await waitFor(() => expect(second.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(screen.getByTestId('ptt-draft')).toBeInTheDocument());
    expect(bridge.draftWrite).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'draft');
  });

  it('a release rejected asynchronously resets push-to-talk, writes no draft, and allows re-hold', async () => {
    const bridge = installBridge();
    const first = makeTrack('audio');
    const second = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(makeStream(first))
      .mockResolvedValueOnce(makeStream(second));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pad = screen.getByRole('button', { name: /hold to talk/i });

    bridge.release.mockImplementationOnce(() => Promise.reject(new Error('release rejected')));
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(first.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    await waitFor(() =>
      expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle'),
    );
    expect(first.readyState).toBe('ended');
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();

    fireEvent.pointerDown(pad);
    await waitFor(() => expect(second.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(screen.getByTestId('ptt-draft')).toBeInTheDocument());
    expect(bridge.draftWrite).toHaveBeenCalledTimes(1);
  });

  it('closing during a pending release writes no stale draft and reopens clean', async () => {
    const bridge = installBridge();
    const audio = makeTrack('audio');
    const getUserMedia = vi.fn(async () => makeStream(audio));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pending = deferred<{ released: boolean }>();
    bridge.release.mockImplementationOnce(() => pending.promise);

    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(audio.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve({ released: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();

    openLiveWorkshop();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
  });

  it('a stale pending release does not overwrite a newer hold after reopen', async () => {
    const bridge = installBridge();
    const stale = makeTrack('audio');
    const fresh = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(makeStream(stale))
      .mockResolvedValueOnce(makeStream(fresh));
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pending = deferred<{ released: boolean }>();
    bridge.release.mockImplementationOnce(() => pending.promise);

    let pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(stale.readyState).toBe('live'));
    fireEvent.pointerUp(pad);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();

    openLiveWorkshop();
    pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(fresh.readyState).toBe('live'));
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');

    await act(async () => {
      pending.resolve({ released: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');
    expect(fresh.readyState).toBe('live');
  });

  it('a stale late microphone stream after re-hold is stopped without releasing the newer arm', async () => {
    const bridge = installBridge();
    const first = deferred<MediaStream>();
    const second = deferred<MediaStream>();
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    installMediaDevices(getUserMedia);
    renderLife();
    openLiveWorkshop();
    const pad = screen.getByRole('button', { name: /hold to talk/i });

    fireEvent.pointerDown(pad);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(pad).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.pointerDown(pad);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    const releasesBeforeStale = bridge.release.mock.calls.length;
    const oldTrack = makeTrack('audio');
    await act(async () => {
      first.resolve(makeStream(oldTrack));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(oldTrack.readyState).toBe('ended');
    expect(bridge.release.mock.calls.length).toBe(releasesBeforeStale);
    const newTrack = makeTrack('audio');
    await act(async () => {
      second.resolve(makeStream(newTrack));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(newTrack.readyState).toBe('live');
  });
});

type MemoryDraft = { draft: LocalDraft; updatedAt: string };

function installDraftStoreBridge() {
  const arm = vi.fn(async () => ({ armed: true }));
  const release = vi.fn(async () => ({ released: true }));
  let stored: MemoryDraft | null = null;
  let clock = 0;
  let hold: ReturnType<typeof deferred<boolean>> | null = null;
  const stamp = () => `2026-12-16T00:00:${String(++clock).padStart(2, '0')}.000Z`;
  const commit = (draft: LocalDraft) => {
    const updatedAt = stamp();
    stored = { draft, updatedAt };
    return updatedAt;
  };
  const draftRead = vi.fn(async () =>
    stored
      ? { state: 'present', updatedAt: stored.updatedAt, draft: stored.draft }
      : { state: 'absent' },
  );
  const draftWrite = vi.fn(async (_accountId: string, draft: LocalDraft) => {
    const updatedAt = commit(draft);
    const gate = hold;
    hold = null;
    if (gate) await gate.promise;
    return { ok: true, updatedAt };
  });
  const draftDelete = vi.fn(async () => {
    const deleted = stored !== null;
    stored = null;
    return { ok: true, deleted };
  });
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: { read: draftRead, write: draftWrite, delete: draftDelete },
    },
    workshop: { capture: { arm, release } },
  };
  return {
    arm,
    release,
    draftRead,
    draftWrite,
    draftDelete,
    seed(draft: LocalDraft) {
      commit(draft);
    },
    holdNextWrite() {
      const gate = deferred<boolean>();
      hold = gate;
      return gate;
    },
    peek: () => stored,
  };
}

function installAudio() {
  const audio = makeTrack('audio');
  const getUserMedia = vi.fn(async () => makeStream(audio));
  installMediaDevices(getUserMedia);
  return { audio, getUserMedia };
}

async function startHolding() {
  const pad = screen.getByRole('button', { name: /hold to talk/i });
  fireEvent.pointerDown(pad);
  await waitFor(() => expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding'));
  await tick();
  return pad;
}

const tick = (ms = 20) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe('Workshop stale draft cancellation', () => {
  it('closing with a pending draft write cancels the stale stored draft', async () => {
    const bridge = installDraftStoreBridge();
    const { audio } = installAudio();
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    await waitFor(() => expect(audio.readyState).toBe('live'));
    const gate = bridge.holdNextWrite();
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(bridge.draftWrite).toHaveBeenCalledTimes(1));
    expect(bridge.peek()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    await act(async () => {
      gate.resolve(true);
      await gate.promise;
    });
    await waitFor(() => expect(bridge.draftDelete).toHaveBeenCalledTimes(1));
    expect(bridge.peek()).toBeNull();
    openLiveWorkshop();
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle');
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
  });

  it('a stale pending write does not delete a newer stored draft', async () => {
    const bridge = installDraftStoreBridge();
    const { audio } = installAudio();
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    await waitFor(() => expect(audio.readyState).toBe('live'));
    const gate = bridge.holdNextWrite();
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(bridge.draftWrite).toHaveBeenCalledTimes(1));
    const newerDraft: LocalDraft = {
      workspace_id: 'workshop',
      title: 'User edit',
      body: 'newer completed draft',
    };
    bridge.seed(newerDraft);

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    await act(async () => {
      gate.resolve(true);
      await gate.promise;
    });
    await waitFor(() => expect(bridge.draftRead).toHaveBeenCalledTimes(2));
    expect(bridge.draftDelete).not.toHaveBeenCalled();
    expect(bridge.peek()?.draft).toEqual(newerDraft);
  });

  it('a stale pending write restores the pre-existing draft it overwrote', async () => {
    const bridge = installDraftStoreBridge();
    const userDraft: LocalDraft = {
      workspace_id: 'notes',
      title: 'Existing draft',
      body: 'keep me',
    };
    bridge.seed(userDraft);
    const { audio } = installAudio();
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    await waitFor(() => expect(audio.readyState).toBe('live'));
    const gate = bridge.holdNextWrite();
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(bridge.draftWrite).toHaveBeenCalledTimes(1));
    expect(bridge.peek()?.draft).not.toEqual(userDraft);

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    await act(async () => {
      gate.resolve(true);
      await gate.promise;
    });
    await waitFor(() => expect(bridge.peek()?.draft).toEqual(userDraft));
    expect(bridge.draftDelete).not.toHaveBeenCalled();
    expect(bridge.draftWrite).toHaveBeenCalledTimes(2);
  });

  it('close and reopen with a newer completed hold keeps the newer draft', async () => {
    const bridge = installDraftStoreBridge();
    installMediaDevices(vi.fn(async () => makeStream(makeTrack('audio'))));
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    const gate = bridge.holdNextWrite();
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(bridge.draftWrite).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    openLiveWorkshop();
    const freshPad = await startHolding();
    fireEvent.pointerUp(freshPad);
    await waitFor(() => expect(screen.getByTestId('ptt-draft')).toBeInTheDocument());
    const newer = bridge.peek();

    await act(async () => {
      gate.resolve(true);
      await gate.promise;
    });
    await waitFor(() => expect(bridge.draftRead).toHaveBeenCalledTimes(3));
    expect(bridge.draftDelete).not.toHaveBeenCalled();
    expect(bridge.peek()).toEqual(newer);
    expect(screen.getByTestId('ptt-draft')).toBeInTheDocument();
  });

  it('closing after a completed draft keeps the stored draft', async () => {
    const bridge = installDraftStoreBridge();
    installAudio();
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(screen.getByTestId('ptt-draft')).toBeInTheDocument());
    const saved = bridge.peek();
    expect(saved?.draft.workspace_id).toBe('workshop');

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    await tick();
    expect(bridge.draftDelete).not.toHaveBeenCalled();
    expect(bridge.peek()).toEqual(saved);
  });

  it('a rejected release writes nothing and leaves a pre-existing draft intact', async () => {
    const bridge = installDraftStoreBridge();
    const userDraft: LocalDraft = {
      workspace_id: 'notes',
      title: 'Existing draft',
      body: 'keep me',
    };
    bridge.seed(userDraft);
    const { audio } = installAudio();
    renderLife();
    openLiveWorkshop();
    const pad = await startHolding();
    await waitFor(() => expect(audio.readyState).toBe('live'));
    bridge.release.mockImplementationOnce(() => Promise.reject(new Error('release failed')));
    fireEvent.pointerUp(pad);
    await waitFor(() => expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'idle'));
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(bridge.draftDelete).not.toHaveBeenCalled();
    expect(bridge.peek()?.draft).toEqual(userDraft);
  });
});
