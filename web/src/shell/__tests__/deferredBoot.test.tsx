import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';

const avatarLoaded = vi.hoisted(() => vi.fn());
vi.mock('../../veta/avatar', async (importOriginal) => {
  avatarLoaded();
  return importOriginal();
});

function open(path: string) {
  window.history.replaceState({}, '', path);
  return render(<App />);
}

describe('the production app', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('draws nothing in 3D and does not load Veta before she is shown', async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    // Settings and School have no hero in 3D. Life has the body.
    open('/settings');
    expect(document.getElementById('panel-settings')).toBeInTheDocument();
    await act(async () => void (await vi.dynamicImportSettled()));
    fireEvent.click(screen.getByTestId('dock-school'));
    expect(document.getElementById('panel-school')).toBeInTheDocument();
    expect(getContext).not.toHaveBeenCalled();
    expect(document.querySelector('canvas')).toBeNull();
    expect(avatarLoaded).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('menubar-athena'));
    expect(screen.getByTestId('veta-avatar-placeholder')).toBeInTheDocument();
    expect(await screen.findByTestId('veta-avatar')).toHaveAttribute('data-state', 'offline');
    expect(avatarLoaded).toHaveBeenCalledTimes(1);
  });

  it('keeps /gallery out of the shell and loads it on its own', async () => {
    open('/gallery');
    expect(screen.queryByTestId('route-gallery')).toBeNull();
    expect(document.getElementById('v4-viewport-shell')).toBeNull();
    expect(await screen.findByTestId('route-gallery')).toHaveTextContent('VetaOS components');
  });
});
