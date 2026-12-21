import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { resetLifeOverlay } from '../lifeOverlay';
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
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: { read: vi.fn(), write: vi.fn() },
      draft: {
        read: vi.fn(async () => ({ state: 'absent' })),
        write: vi.fn(async () => ({ ok: true, updatedAt: '2026-12-16T00:00:00.000Z' })),
        delete: vi.fn(async () => ({ ok: true })),
      },
    },
    workshop: { capture: { arm, release } },
  };
  return { arm, release };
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
