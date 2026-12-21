import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { getActiveLifeOverlay, resetLifeOverlay } from '../lifeOverlay';
import { resetLifeSelection } from '../lifeSelection';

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

function installBridge() {
  const arm = vi.fn(async () => ({ armed: true }));
  const release = vi.fn(async () => ({ released: true }));
  const draftWrite = vi.fn(async () => ({ ok: true, updatedAt: '2026-12-16T00:00:00.000Z' }));
  const draftDelete = vi.fn(async () => ({ ok: true, deleted: true }));
  const draftCancel = vi.fn(async () => ({ ok: true, canceled: false }));
  const draftReserve = vi.fn(async () => ({ ok: true, reservation: 'test-owner-1' }));
  const draftComplete = vi.fn(async () => ({ ok: true, completed: true }));
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: {
        read: vi.fn(async () => ({ state: 'absent' })),
        reserve: draftReserve,
        write: draftWrite,
        writeOwned: draftWrite,
        complete: draftComplete,
        delete: draftDelete,
        deleteOwned: draftDelete,
        cancel: draftCancel,
      },
    },
    workshop: { capture: { arm, release } },
  };
  return { arm, release, draftWrite };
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

function openLiveWorkshop() {
  fireEvent.click(screen.getByTestId('workshop-pinned-project'));
  fireEvent.click(screen.getByTestId('workshop-view-live'));
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function installMediaDevices(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

const overlayCases = [
  {
    id: 'clipping',
    name: 'Clipping',
    trigger: 'clipping-pinned-project',
    surface: 'clipping-surface',
  },
  {
    id: 'workshop',
    name: 'Workshop',
    trigger: 'workshop-pinned-project',
    surface: 'workshop-surface',
  },
  {
    id: 'cameras',
    name: 'Cameras',
    trigger: 'cameras-pinned-project',
    surface: 'cameras-surface',
  },
] as const;

function openCase(first: (typeof overlayCases)[number]) {
  fireEvent.click(screen.getByTestId(first.trigger));
  expect(screen.getByTestId(first.surface)).toBeInTheDocument();
}

function closeWithEscape(first: (typeof overlayCases)[number]) {
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId(first.surface)).toBeNull();
  for (const item of overlayCases) expect(screen.getByTestId(item.trigger)).toBeEnabled();
}

function renderLife() {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetLifeSelection();
});

afterEach(() => {
  cleanup();
  resetLifeOverlay();
  delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  if (originalMediaDevices) {
    Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  } else {
    delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  }
  vi.restoreAllMocks();
});

describe('Life pinned overlay coordination', () => {
  it('keeps Clipping unavailable while Workshop capture is active and Stop stays reachable', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    installMediaDevices(vi.fn(async () => ({ getTracks: () => [video] }) as unknown as MediaStream));
    renderLife();

    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    fireEvent.click(screen.getByTestId('workshop-view-live'));
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await waitFor(() =>
      expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'live'),
    );

    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    expect(clippingTrigger).toBeDisabled();
    expect(clippingTrigger).toHaveTextContent(/unavailable/i);
    expect(clippingTrigger).toHaveTextContent(/workshop open/i);
    fireEvent.click(clippingTrigger);
    expect(screen.queryByTestId('clipping-surface')).toBeNull();
    const user = userEvent.setup();
    clippingTrigger.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(screen.queryByTestId('clipping-surface')).toBeNull();

    const surface = screen.getByTestId('workshop-surface');
    expect(surface).not.toHaveAttribute('inert');
    expect(surface).not.toHaveAttribute('aria-hidden');
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(stop).toBeEnabled();
    fireEvent.click(stop);
    await waitFor(() => expect(bridge.release).toHaveBeenCalled());
    expect(video.readyState).toBe('ended');
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'released');

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
    fireEvent.click(clippingTrigger);
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();
  });

  it('keeps Workshop unavailable while Clipping is open, preserves modal isolation, and reopens normally', async () => {
    installBridge();
    renderLife();
    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    fireEvent.click(clippingTrigger);
    const clippingSurface = screen.getByTestId('clipping-surface');
    expect(clippingSurface).toHaveFocus();

    const workshopTrigger = screen.getByTestId('workshop-pinned-project');
    expect(workshopTrigger).toBeDisabled();
    expect(workshopTrigger).toHaveTextContent(/unavailable/i);
    expect(workshopTrigger).toHaveTextContent(/clipping open/i);
    fireEvent.click(workshopTrigger);
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    const user = userEvent.setup();
    workshopTrigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('workshop-surface')).toBeNull();

    expect(document.getElementById('life-list')).toHaveAttribute('inert');
    expect(document.getElementById('life-list')).toHaveAttribute('aria-hidden', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('clipping-surface')).toBeNull();
    expect(clippingTrigger).toHaveFocus();
    await waitFor(() => expect(workshopTrigger).toBeEnabled());

    fireEvent.click(workshopTrigger);
    expect(screen.getByTestId('workshop-surface')).toBeInTheDocument();
    expect(screen.getByTestId('g10-workshop')).toBeInTheDocument();
    await waitFor(() => expect(clippingTrigger).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
  });

  it('closes an active Workshop with live camera and held microphone, stops both, then lets Clipping open', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const audio = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce({ getTracks: () => [video] } as unknown as MediaStream)
      .mockResolvedValueOnce({ getTracks: () => [audio] } as unknown as MediaStream);
    installMediaDevices(getUserMedia);
    renderLife();

    openLiveWorkshop();
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(audio.readyState).toBe('live'));
    expect(screen.getByTestId('workshop-ptt')).toHaveAttribute('data-ptt-state', 'holding');

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(audio.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);

    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
    fireEvent.click(clippingTrigger);
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();
    expect(video.readyState).toBe('ended');
    expect(audio.readyState).toBe('ended');
    expect(bridge.arm).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(bridge.release).toHaveBeenCalledTimes(1);
    expect(bridge.draftWrite).not.toHaveBeenCalled();
  });

  it('closing while a release is pending still ends devices before Clipping opens and writes no draft', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const audio = makeTrack('audio');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce({ getTracks: () => [video] } as unknown as MediaStream)
      .mockResolvedValueOnce({ getTracks: () => [audio] } as unknown as MediaStream);
    installMediaDevices(getUserMedia);
    renderLife();
    const pending = deferred<{ released: boolean }>();
    bridge.release.mockImplementationOnce(() => pending.promise);

    openLiveWorkshop();
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByTestId('workshop-live-indicator');
    fireEvent.pointerDown(screen.getByRole('button', { name: /hold to talk/i }));
    await waitFor(() => expect(audio.readyState).toBe('live'));
    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));

    expect(video.readyState).toBe('ended');
    expect(audio.readyState).toBe('ended');
    expect(bridge.release).toHaveBeenCalledTimes(1);

    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
    fireEvent.click(clippingTrigger);
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();
    expect(video.readyState).toBe('ended');
    expect(audio.readyState).toBe('ended');

    await act(async () => {
      pending.resolve({ released: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(bridge.draftWrite).not.toHaveBeenCalled();
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();
    expect(bridge.release).toHaveBeenCalledTimes(1);
  });

  it('closing a pending camera request then opening Clipping stops the late stream with no extra request', async () => {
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
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    expect(bridge.release).toHaveBeenCalledTimes(1);

    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
    fireEvent.click(clippingTrigger);
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();

    await act(async () => {
      resolveStream({ getTracks: () => [video] } as unknown as MediaStream);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(video.readyState).toBe('ended');
    expect(bridge.arm).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(bridge.draftWrite).not.toHaveBeenCalled();
  });

  it('keeps exactly one pinned overlay open across every three-way open order and updates blocked labels', async () => {
    installBridge();
    renderLife();
    const user = userEvent.setup();
    const orders: Array<[string, string, string]> = [
      ['clipping', 'workshop', 'cameras'],
      ['clipping', 'cameras', 'workshop'],
      ['workshop', 'clipping', 'cameras'],
      ['workshop', 'cameras', 'clipping'],
      ['cameras', 'clipping', 'workshop'],
      ['cameras', 'workshop', 'clipping'],
    ];
    for (const [firstId, secondId, thirdId] of orders) {
      const first = overlayCases.find((item) => item.id === firstId)!;
      const others = [secondId, thirdId].map((id) => overlayCases.find((item) => item.id === id)!);
      openCase(first);
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      for (const other of others) {
        const trigger = screen.getByTestId(other.trigger);
        expect(trigger).toBeDisabled();
        expect(trigger).toHaveTextContent(`Unavailable · ${first.name} open`);
        expect(trigger).toHaveAttribute(
          'title',
          `${first.name} is open. Close it to open ${other.name}.`,
        );
        fireEvent.click(trigger);
        expect(screen.queryByTestId(other.surface)).toBeNull();
        trigger.focus();
        await user.keyboard('{Enter}');
        await user.keyboard(' ');
        expect(screen.queryByTestId(other.surface)).toBeNull();
        expect(screen.getByTestId(first.surface)).toBeInTheDocument();
      }
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      closeWithEscape(first);
      expect(screen.getByTestId(first.trigger)).toHaveFocus();
      expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    }
  });

  it('keeps Stop reachable during live Workshop capture with Cameras and Clipping both blocked', async () => {
    const bridge = installBridge();
    const video = makeTrack('video');
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [video] }) as unknown as MediaStream);
    installMediaDevices(getUserMedia);
    renderLife();

    openLiveWorkshop();
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await waitFor(() =>
      expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'live'),
    );

    const camerasTrigger = screen.getByTestId('cameras-pinned-project');
    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    expect(camerasTrigger).toBeDisabled();
    expect(camerasTrigger).toHaveTextContent(/Unavailable · Workshop open/);
    expect(clippingTrigger).toBeDisabled();
    fireEvent.click(camerasTrigger);
    expect(screen.queryByTestId('cameras-surface')).toBeNull();
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(stop).toBeEnabled();
    fireEvent.click(stop);
    await waitFor(() => expect(bridge.release).toHaveBeenCalled());
    expect(video.readyState).toBe('ended');
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'released');

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    await waitFor(() => expect(camerasTrigger).toBeEnabled());
    fireEvent.click(camerasTrigger);
    expect(screen.getByTestId('cameras-surface')).toBeInTheDocument();
    expect(screen.getByTestId('workshop-pinned-project')).toBeDisabled();
    expect(screen.getByTestId('workshop-pinned-project')).toHaveTextContent(
      /Unavailable · Cameras open/,
    );
    expect(clippingTrigger).toBeDisabled();
    expect(clippingTrigger).toHaveTextContent(/Unavailable · Cameras open/);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('treats Cameras as a modal dialog that traps focus, blocks stacked dialogs and closes to its trigger', async () => {
    const bridge = installBridge();
    renderLife();
    const user = userEvent.setup();
    const camerasTrigger = screen.getByTestId('cameras-pinned-project');
    camerasTrigger.focus();
    await user.keyboard('{Enter}');

    const surface = screen.getByTestId('cameras-surface');
    expect(surface).toHaveAttribute('role', 'dialog');
    expect(surface).toHaveAttribute('aria-modal', 'true');
    expect(surface).toHaveFocus();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByTestId('workshop-pinned-project')).toBeDisabled();
    expect(screen.getByTestId('clipping-pinned-project')).toBeDisabled();
    expect(document.getElementById('life-list')).toHaveAttribute('inert');
    expect(document.getElementById('life-list')).toHaveAttribute('aria-hidden', 'true');

    await user.keyboard('{Tab}');
    expect(surface.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('cameras-surface')).toBeNull();
    expect(camerasTrigger).toHaveFocus();
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    expect(screen.getByTestId('workshop-pinned-project')).toBeEnabled();
    expect(document.getElementById('life-list')).not.toHaveAttribute('inert');
    expect(bridge.arm).not.toHaveBeenCalled();
    expect(bridge.release).not.toHaveBeenCalled();
    expect(bridge.draftWrite).not.toHaveBeenCalled();
  });

  it('cleans up Cameras ownership on close, unmount and StrictMode remount without leaving an overlay stuck', async () => {
    installBridge();
    const view = render(
      <StrictMode>
        <MemoryRouter initialEntries={['/?tab=life']}>
          <AppRoutes />
        </MemoryRouter>
      </StrictMode>,
    );
    const trigger = screen.getByTestId('cameras-pinned-project');
    fireEvent.click(trigger);
    expect(screen.getByTestId('cameras-surface')).toBeInTheDocument();
    expect(getActiveLifeOverlay()).toBe('cameras');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('cameras-surface')).toBeNull();
    expect(trigger).toHaveFocus();
    await waitFor(() => expect(screen.getByTestId('workshop-pinned-project')).toBeEnabled());

    fireEvent.click(trigger);
    expect(getActiveLifeOverlay()).toBe('cameras');
    view.unmount();
    expect(getActiveLifeOverlay()).toBeNull();

    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    expect(screen.getByTestId('workshop-surface')).toBeInTheDocument();
    expect(screen.getByTestId('cameras-pinned-project')).toBeDisabled();
  });

  it('blocks a keyboard-opened Workshop from stacking Clipping and keeps each dialog isolated alone', async () => {
    installBridge();
    renderLife();
    const user = userEvent.setup();
    const workshopTrigger = screen.getByTestId('workshop-pinned-project');
    workshopTrigger.focus();
    await user.keyboard('{Enter}');
    const workshopSurface = screen.getByTestId('workshop-surface');
    expect(workshopSurface).toHaveAttribute('role', 'dialog');
    expect(workshopSurface).toHaveAttribute('aria-modal', 'true');
    const clippingTrigger = screen.getByTestId('clipping-pinned-project');
    expect(clippingTrigger).toBeDisabled();
    expect(screen.queryByTestId('clipping-surface')).toBeNull();
    expect(workshopSurface).not.toHaveAttribute('inert');
    expect(within(workshopSurface).getByTestId('g10-workshop')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('workshop-surface')).toBeNull();
    expect(workshopTrigger).toHaveFocus();
    await waitFor(() => expect(clippingTrigger).toBeEnabled());
    fireEvent.click(clippingTrigger);
    expect(screen.getByTestId('clipping-surface')).toHaveAttribute('aria-modal', 'true');
  });
});
