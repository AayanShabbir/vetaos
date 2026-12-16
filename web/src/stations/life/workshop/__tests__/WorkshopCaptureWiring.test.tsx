import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

function setDesktop(value: unknown) {
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = value;
}

function installBridge() {
  const arm = vi.fn(async () => ({ armed: true, kind: 'camera' }));
  const release = vi.fn(async () => ({ released: true }));
  const draftWrite = vi.fn(async () => ({ ok: true, updatedAt: '2026-12-16T00:00:00.000Z' }));
  const draftRead = vi.fn(async () => ({ state: 'absent' }));
  const draftDelete = vi.fn(async () => ({ ok: true, deleted: true }));
  setDesktop({
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: { read: draftRead, write: draftWrite, delete: draftDelete },
    },
    workshop: { capture: { arm, release } },
  });
  return { arm, release, draftWrite, draftRead, draftDelete };
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalFetch = globalThis.fetch;

function installMediaDevices(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

beforeEach(() => {
  localStorage.clear();
  resetLifeSelection();
});

afterEach(() => {
  delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  if (originalMediaDevices) {
    Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  } else {
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  }
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function renderLife() {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Workshop native capture wiring (P8)', () => {
  it('arms camera only from Go live, attaches the live stream, and Stop ends tracks with the indicator', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => makeStream(video));
    installMediaDevices(getUserMedia);
    renderLife();

    expect(bridge.arm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    expect(bridge.arm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(bridge.arm).toHaveBeenCalledWith({ kind: 'camera' });
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });
    expect(bridge.arm.mock.invocationCallOrder[0]).toBeLessThan(
      getUserMedia.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );

    const indicator = await screen.findByTestId('workshop-live-indicator');
    expect(indicator).toBeInTheDocument();
    expect(video.readyState).toBe('live');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'released');
  });

  it('device retained after close: closing the surface or unmounting the route stops every live track', async () => {
    const bridge = installBridge();
    const videos = [makeTrack('video'), makeTrack('video')];
    let nextVideo = 0;
    const getUserMedia = vi.fn(async () => makeStream(videos[nextVideo++] ?? makeTrack('video')));
    installMediaDevices(getUserMedia);
    const view = renderLife();

    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    expect(videos[0]!.readyState).toBe('live');
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));

    expect(videos[0]!.stop).toHaveBeenCalledTimes(1);
    expect(videos[0]!.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    expect(videos[1]!.readyState).toBe('live');
    view.unmount();
    expect(videos[1]!.stop).toHaveBeenCalledTimes(1);
    expect(videos[1]!.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(2);
  });

  it('visibilitychange hidden stops capture and visible returns to Resting without automatic re-capture', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => makeStream(video));
    installMediaDevices(getUserMedia);
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'off');
    expect(screen.getByRole('button', { name: 'Go live' })).toBeInTheDocument();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(bridge.arm).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeInTheDocument();
  });

  it('Escape stops capture and releases the device', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => makeStream(video));
    installMediaDevices(getUserMedia);
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
  });

  it('PTT hold arms microphone, stops the track on release, and writes one inert P2 draft with zero uploads', async () => {
    const bridge = installBridge();
    const audio = makeTrack('audio');
    const getUserMedia = vi.fn(async () => makeStream(audio));
    installMediaDevices(getUserMedia);
    const fetchSpy = vi.fn(async () => new Response('no', { status: 500 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));

    const pad = screen.getByRole('button', { name: /hold to talk/i });
    fireEvent.pointerDown(pad);
    await act(async () => {
      await Promise.resolve();
    });
    expect(bridge.arm).toHaveBeenCalledWith({ kind: 'microphone' });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');
    expect(audio.readyState).toBe('live');

    fireEvent.pointerUp(pad);
    const draft = await screen.findByTestId('ptt-draft');
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(audio.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(bridge.draftWrite).toHaveBeenCalledTimes(1);
    const [accountId, payload] = bridge.draftWrite.mock.calls[0] as unknown as [
      string,
      { workspace_id: string; title: string; body: string },
    ];
    expect(accountId).toBe('owner');
    expect(payload.workspace_id).toBe('workshop');
    expect(payload.title).toMatch(/push-to-talk/i);
    expect(payload.body).toMatch(/not uploaded|never uploaded|inert/i);
    expect(draft).toHaveTextContent(/Draft · \d{2}:\d{2} · not sent/);
    expect(within(draft).queryByRole('button', { name: /send|submit|upload|publish|transcribe/i })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(within(draft).getByRole('button', { name: 'Discard draft' }));
    await waitFor(() => expect(bridge.draftDelete).toHaveBeenCalledWith('owner'));
    expect(screen.queryByTestId('ptt-draft')).not.toBeInTheDocument();
  });

  it('maps denied and unavailable media errors to the denied or unavailable states without retry', async () => {
    installBridge();
    const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    const getUserMedia = vi.fn().mockRejectedValueOnce(denied);
    installMediaDevices(getUserMedia);
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(
      await screen.findByText('Camera permission is denied, so the bench cannot start.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute(
      'data-capture-state',
      'permission-denied',
    );
    expect(screen.queryByRole('button', { name: /retry|try again|switch camera/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull();
  });

  it('maps a missing device to the unavailable state', async () => {
    installBridge();
    const getUserMedia = vi.fn(async () => {
      throw Object.assign(new Error('no device'), { name: 'NotFoundError' });
    });
    installMediaDevices(getUserMedia);
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(
      await screen.findByText('No camera is available. Connect a camera, then reopen Workshop.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute(
      'data-capture-state',
      'device-unavailable',
    );
  });
});
