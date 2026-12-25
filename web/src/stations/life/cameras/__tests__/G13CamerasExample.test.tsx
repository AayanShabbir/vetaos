import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import { resetLifeOverlay } from '../../lifeOverlay';
import { resetLifeSelection } from '../../lifeSelection';
import { StationProvider } from '../../../../shell/useStation';
import { G13CamerasExample, type G13CamerasExampleProps } from '../G13CamerasExample';

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalFetch = globalThis.fetch;

function setMediaDevices(media: Record<string, unknown>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: media,
  });
}

function renderExample(props: Partial<G13CamerasExampleProps> = {}) {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <StationProvider>
        <G13CamerasExample {...props} />
      </StationProvider>
    </MemoryRouter>,
  );
}

function renderLife() {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('G13 Cameras read-only example slice', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLifeSelection();
    resetLifeOverlay();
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
    globalThis.fetch = originalFetch;
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens as a labelled read-only example with a placeholder, disabled Stop and no grant or media claim', () => {
    const getUserMedia = vi.fn();
    const enumerateDevices = vi.fn();
    setMediaDevices({ getUserMedia, enumerateDevices });
    const arm = vi.fn();
    const release = vi.fn();
    const fetchSpy = vi.fn();
    const recorderSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    vi.stubGlobal('MediaRecorder', recorderSpy);
    (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
      workshop: { capture: { arm, release } },
    };
    renderLife();

    fireEvent.click(screen.getByTestId('cameras-pinned-project'));
    const surface = screen.getByTestId('cameras-surface');
    expect(surface).toHaveAttribute('role', 'dialog');
    expect(surface).toHaveAttribute('aria-label', 'Cameras');
    const root = within(surface).getByTestId('g13-cameras');
    expect(root).toHaveTextContent('Life · Pinned project');
    expect(root).toHaveTextContent('Cameras');
    expect(root).toHaveTextContent('Route Life › Cameras · Source Example data');
    expect(screen.getByTestId('g13-provenance')).toHaveTextContent('Example data · Not live / Not probed');
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(root).toHaveTextContent('Read-only');

    expect(screen.getByTestId('g13-placeholder')).toHaveTextContent('Placeholder · camera work area');
    expect(root).toHaveTextContent('No feed or capture for that source');
    expect(root).toHaveTextContent('Placeholder frame. No camera image is captured or shown here.');
    expect(root).toHaveTextContent('Not a photo · no capture is stored or shown');
    expect(screen.getByTestId('g13-indicator')).toHaveTextContent('Indicator off');
    expect(root).toHaveTextContent('Grant · Example data');
    expect(root).toHaveTextContent('No grant exists · Example data');
    expect(root).toHaveTextContent('Front entry');
    expect(root).toHaveTextContent('Example state · Unverified');
    expect(root).toHaveTextContent('Freshness cutoff');
    expect(root).toHaveTextContent('UNKNOWN');
    expect(screen.queryByTestId('g13-placeholder')).not.toBeNull();
    expect(root.querySelectorAll('video, img')).toHaveLength(0);
    // The waterfalls draw on a canvas. A camera picture may not: none in the placeholder, none in the wall.
    const canvases = [...root.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(2);
    for (const canvas of canvases) expect(screen.getByTestId('g13-motion')).toContainElement(canvas);

    const stop = screen.getByTestId('g13-stop');
    expect(stop).toBeDisabled();
    expect(stop).toHaveTextContent('Stop');
    expect(screen.getByTestId('g13-stop-reason')).toHaveTextContent(
      'Disabled · no capture exists in this build.',
    );

    const rows = screen.getAllByTestId(/^g13-row-/);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).toHaveAttribute('tabindex', '0');
    expect(rows[1]).toHaveAttribute('tabindex', '-1');
    for (const row of rows) expect(row).toHaveTextContent('Example data');

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recorderSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    const text = root.textContent ?? '';
    expect(text).not.toMatch(/Live · as of|Cached · \d|Permission granted|Grant approved/i);
  });

  it('moves selection with arrows, Home/End, Enter and Space without opening a second camera and Escape closes the dialog', () => {
    renderLife();
    fireEvent.click(screen.getByTestId('cameras-pinned-project'));
    const first = screen.getByTestId('g13-row-front-entry');
    const second = screen.getByTestId('g13-row-side-gate');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Selected camera · Side gate · Example data');
    expect(screen.getByTestId('g13-stop')).toBeDisabled();

    fireEvent.keyDown(second, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(first, { key: 'End' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'Enter' });
    expect(second).toHaveFocus();
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Side gate');
    fireEvent.keyDown(first, { key: ' ' });
    fireEvent.click(first);
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Front entry');
    expect(screen.getAllByTestId('g13-placeholder')).toHaveLength(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('cameras-surface')).toBeNull();
    expect(screen.getByTestId('cameras-pinned-project')).toHaveFocus();
  });

  it('withholds fixtures on denied and unavailable without claiming a cache was cleared or a substitute camera', () => {
    const denied = renderExample({ readState: 'denied' });
    const deniedState = screen.getByTestId('g13-state');
    expect(deniedState).toHaveAttribute('data-state', 'denied');
    expect(deniedState).toHaveTextContent('Denied · Example withheld');
    expect(deniedState).toHaveTextContent('example fixtures are withheld');
    expect(deniedState).toHaveTextContent('No substitute camera is opened');
    expect(deniedState).not.toHaveTextContent(/cache cleared|cached data: cleared/i);
    expect(screen.getByTestId('g13-cameras')).not.toHaveTextContent('Front entry');
    expect(screen.getByTestId('g13-cameras')).not.toHaveTextContent('13:00');
    expect(screen.queryByTestId('g13-placeholder')).toBeNull();
    expect(screen.queryAllByTestId(/^g13-row-/)).toHaveLength(0);
    expect(screen.queryByTestId('g13-stop')).toBeNull();
    denied.unmount();

    const unavailable = renderExample({ readState: 'unavailable' });
    const unavailableState = screen.getByTestId('g13-state');
    expect(unavailableState).toHaveAttribute('data-state', 'unavailable');
    expect(unavailableState).toHaveTextContent('Unavailable · No capture source');
    expect(unavailableState).not.toHaveTextContent(/Denied|Empty/i);
    expect(unavailableState).not.toHaveTextContent(/cache cleared|cleared, cached/i);
    expect(screen.getByTestId('g13-cameras')).not.toHaveTextContent('Front entry');
    expect(screen.queryByTestId('g13-placeholder')).toBeNull();
    expect(screen.queryAllByTestId(/^g13-row-/)).toHaveLength(0);
    unavailable.unmount();

    const empty = renderExample({ readState: 'empty' });
    const emptyState = screen.getByTestId('g13-state');
    expect(emptyState).toHaveAttribute('data-state', 'empty');
    expect(emptyState).toHaveTextContent('Empty · No feed or capture');
    expect(screen.getByTestId('g13-cameras')).not.toHaveTextContent('Front entry');
    expect(screen.queryByTestId('g13-placeholder')).toBeNull();
    empty.unmount();
  });

  it('resets selection when read state changes and keeps local default labelled', () => {
    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/?tab=life']}>
        <StationProvider>
          <G13CamerasExample readState={readState} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    fireEvent.click(screen.getByTestId('g13-row-side-gate'));
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Side gate');
    result.rerender(view('denied'));
    expect(screen.queryByTestId('g13-placeholder')).toBeNull();
    result.rerender(view('local'));
    expect(screen.getByTestId('g13-row-front-entry')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Front entry');
  });

  it('hygiene: no override flags, raw colours, unsafe DOM sinks, external URLs, or device/storage/network calls', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of [
      'G13CamerasExample.module.css',
      'G13CamerasExample.tsx',
      'Cameras.module.css',
      'CamerasLifeMount.tsx',
    ]) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'important'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    for (const file of ['G13CamerasExample.tsx', 'CamerasLifeMount.tsx']) {
      const tsx = readFileSync(join(dir, file), 'utf8');
      expect(tsx, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(tsx, file).not.toMatch(
        /getUserMedia|mediaDevices|enumerateDevices|MediaRecorder|localStorage|sessionStorage|indexedDB|fetch\(|vetaosDesktop|WebSocket|writeLocalDraft/,
      );
    }
  });
});
