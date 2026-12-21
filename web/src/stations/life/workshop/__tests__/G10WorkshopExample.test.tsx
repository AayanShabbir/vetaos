import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import { resetLifeSelection } from '../../lifeSelection';
import { StationProvider } from '../../../../shell/useStation';
import { G10WorkshopExample, type G10WorkshopExampleProps } from '../G10WorkshopExample';

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalFetch = globalThis.fetch;

function setMediaDevices(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

function renderExample(props: Partial<G10WorkshopExampleProps> = {}) {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <StationProvider>
        <G10WorkshopExample onOpenLive={() => undefined} {...props} />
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

describe('G10 Workshop read-only example slice', () => {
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
    globalThis.fetch = originalFetch;
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens as a labelled read-only example with no live frame, camera access, or stored media', () => {
    const getUserMedia = vi.fn();
    setMediaDevices(getUserMedia);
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

    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    const root = screen.getByTestId('g10-workshop');
    expect(screen.getByTestId('workshop-surface')).toContainElement(root);
    expect(root).toHaveTextContent('Example data');
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(screen.getByTestId('g10-provenance')).toHaveTextContent(
      'Example data · Not live / Not probed',
    );
    expect(root).toHaveTextContent('No live frame - Example data');
    expect(root).toHaveTextContent(
      'Placeholder frame. No camera image is captured or shown here.',
    );
    expect(root).toHaveTextContent('No frames, no inference, no stored photos.');
    expect(root).toHaveTextContent('Never auto-starts · Never shares remotely');
    expect(root).toHaveTextContent('Token or retention changes need owner approval.');
    expect(screen.queryByTestId('workshop-capture')).toBeNull();
    expect(root.querySelectorAll('video, img, canvas')).toHaveLength(0);

    const stop = within(root).getByRole('button', { name: 'Stop' });
    expect(stop).toBeDisabled();
    expect(screen.getByTestId('g10-indicator')).toHaveTextContent('Indicator off');
    expect(screen.queryByRole('group', { name: 'Stop shortcuts' })).toBeNull();
    expect(root).not.toHaveTextContent(/Stop also works with|Voice “stop”|Spacebar/);

    const rows = screen.getAllByTestId(/^g10-row-/);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toHaveTextContent('Example data');
      expect(row).toHaveTextContent(/14:02|13:48|12:20/);
    }

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recorderSpy).not.toHaveBeenCalled();
    expect(root).not.toHaveTextContent(/Live · as of/i);
    expect(root).not.toHaveTextContent(/confirmed at/i);
  });

  it('supports arrow, Home/End, Enter and Space on saved-frame rows and Escape returns focus', () => {
    renderExample();
    const first = screen.getByTestId('g10-row-1402');
    const second = screen.getByTestId('g10-row-1348');
    const last = screen.getByTestId('g10-row-1220');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '-1');

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(second, { key: 'End' });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(last, { key: 'Home' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: 'Enter' });
    const detail = screen.getByTestId('g10-detail');
    expect(detail).toHaveTextContent('Saved frame 14:02 · Example data');
    expect(detail).toHaveTextContent('Stored photos');
    expect(detail).toHaveTextContent('None');
    expect(detail).toHaveTextContent('Inference');
    expect(detail).toHaveTextContent('Off');
    expect(detail).toHaveTextContent('Remote share');
    expect(detail).toHaveTextContent('Never');
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(first).toHaveFocus();
    expect(screen.getByTestId('g10-workshop')).toBeInTheDocument();

    fireEvent.keyDown(first, { key: ' ' });
    expect(screen.getByTestId('g10-detail')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('g10-detail-close'));
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(first).toHaveFocus();
  });

  it('keeps empty, unavailable and denied distinct and clears cached rows on denial', () => {
    const empty = renderExample({ readState: 'empty' });
    const emptyState = screen.getByTestId('g10-state');
    expect(emptyState).toHaveAttribute('data-state', 'empty');
    expect(emptyState).toHaveTextContent('Empty · No saved frames');
    expect(emptyState).toHaveTextContent('0 saved frames · Example data');
    expect(screen.queryAllByTestId(/^g10-row-/)).toHaveLength(0);
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    empty.unmount();

    const unavailable = renderExample({ readState: 'unavailable' });
    const unavailableState = screen.getByTestId('g10-state');
    expect(unavailableState).toHaveAttribute('data-state', 'unavailable');
    expect(unavailableState).toHaveTextContent('Unavailable · No capture device');
    expect(unavailableState).not.toHaveTextContent(/Empty|denied/i);
    const recheck = screen.getByTestId('g10-recheck');
    expect(recheck).toBeDisabled();
    expect(recheck).toHaveTextContent('Recheck camera');
    expect(screen.getByTestId('g10-recheck-reason')).toHaveTextContent(
      'Disabled · no device probe exists in this build.',
    );
    expect(screen.queryAllByTestId(/^g10-row-/)).toHaveLength(0);
    unavailable.unmount();

    const denied = renderExample({ readState: 'denied' });
    const deniedState = screen.getByTestId('g10-state');
    expect(deniedState).toHaveAttribute('data-state', 'denied');
    expect(deniedState).toHaveTextContent('Denied · Permission denied');
    expect(deniedState).toHaveTextContent('No saved frames are shown.');
    expect(deniedState).not.toHaveTextContent(/cached data is cleared|no cache or replay/i);
    expect(deniedState).toHaveTextContent('Simulated example denied state');
    expect(screen.queryAllByTestId(/^g10-row-/)).toHaveLength(0);
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Example data|14:02|Saved frame ·/);
    denied.unmount();
  });

  it('routes Open Settings on the simulated denied state and resets selection on state change', () => {
    window.history.replaceState({}, '', '/?tab=life&readState=denied');
    renderLife();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    expect(screen.getByTestId('g10-state')).toHaveAttribute('data-state', 'denied');
    fireEvent.click(screen.getByTestId('g10-open-settings'));
    expect(document.getElementById('panel-settings')).toHaveClass('is-active');
    cleanup();

    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/?tab=life']}>
        <StationProvider>
          <G10WorkshopExample readState={readState} onOpenLive={() => undefined} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    fireEvent.click(screen.getByTestId('g10-row-1348'));
    expect(screen.getByTestId('g10-detail')).toBeInTheDocument();
    result.rerender(view('denied'));
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(screen.queryAllByTestId(/^g10-row-/)).toHaveLength(0);
    result.rerender(view('local'));
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(screen.getByTestId('g10-row-1402')).toHaveAttribute('aria-current', 'true');
  });

  it('hygiene: no override flags, raw colours, unsafe DOM sinks, external URLs, or device/storage calls', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of ['G10WorkshopExample.module.css', 'G10WorkshopExample.tsx']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'important'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsx = readFileSync(join(dir, 'G10WorkshopExample.tsx'), 'utf8');
    expect(tsx).not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(tsx).not.toMatch(
      /getUserMedia|MediaRecorder|localStorage|sessionStorage|indexedDB|fetch\(|writeLocalDraft|vetaosDesktop/,
    );
  });
});
