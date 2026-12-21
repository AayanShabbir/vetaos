import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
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
});
