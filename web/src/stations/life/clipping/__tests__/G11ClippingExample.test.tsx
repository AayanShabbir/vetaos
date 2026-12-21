import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import { resetLifeSelection } from '../../lifeSelection';
import { StationProvider } from '../../../../shell/useStation';
import { G11ClippingExample, type G11ClippingExampleProps } from '../G11ClippingExample';

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalFetch = globalThis.fetch;

function setMediaDevices(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

function renderExample(props: Partial<G11ClippingExampleProps> = {}) {
  return render(
    <MemoryRouter initialEntries={['/?tab=life']}>
      <StationProvider>
        <G11ClippingExample {...props} />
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

describe('G11 Clipping read-only example slice', () => {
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

  it('opens as a labelled read-only example with rights and points, no footage, media, network, storage or publish', () => {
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

    fireEvent.click(screen.getByTestId('clipping-pinned-project'));
    const surface = screen.getByTestId('clipping-surface');
    expect(surface).toHaveAttribute('role', 'dialog');
    expect(surface).toHaveAttribute('aria-label', 'Clipping');
    const root = within(surface).getByTestId('g11-clipping');
    expect(root).toHaveTextContent('Life · Pinned project');
    expect(root).toHaveTextContent('Clipping');
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(root).toHaveTextContent('Read-only');
    expect(screen.getByTestId('g11-provenance')).toHaveTextContent(
      'Example data · Not live / Not probed',
    );
    expect(root).toHaveTextContent('No footage - Example data');
    expect(root).toHaveTextContent(
      'Placeholder frame. No footage is captured, rendered or shown here.',
    );
    expect(root).toHaveTextContent('Not a clip · no media is loaded');

    const rights = screen.getByTestId('g11-rights');
    expect(rights).toHaveTextContent('Rights · Owner approvals');
    expect(rights).toHaveTextContent('Source licence');
    expect(rights).toHaveTextContent('Destination');
    expect(rights).toHaveTextContent('Storage');
    expect(rights).toHaveTextContent('Owner approval');
    expect(rights).toHaveTextContent('Publishing');
    expect(rights).toHaveTextContent('Never from render or retry');
    expect(rights).toHaveTextContent('Render or retry never publishes.');
    expect(rights).toHaveTextContent('Source licence, destination and storage are owner approvals.');
    expect(rights).toHaveTextContent(
      'Export for publication is approved separately by hash, platform, account and caption.',
    );
    expect(rights).toHaveTextContent('Render replay needs explicit consent.');

    const inPoint = screen.getByTestId('g11-point-in');
    const outPoint = screen.getByTestId('g11-point-out');
    expect(inPoint).toHaveTextContent('In point');
    expect(inPoint).toHaveTextContent('In · 00:12');
    expect(inPoint).toHaveTextContent('Example data');
    expect(outPoint).toHaveTextContent('Out point');
    expect(outPoint).toHaveTextContent('Out · 01:48');
    expect(outPoint).toHaveTextContent('Example data');

    const openDraft = screen.getByTestId('g11-open-draft');
    expect(openDraft).toHaveTextContent('Open example draft');
    expect(root).toHaveTextContent(
      'Shows an example draft in this dialog, not an Engine draft. Nothing renders or publishes.',
    );
    expect(root).not.toHaveTextContent(/Open Engine draft|draft in Engine/);
    expect(root.querySelectorAll('video, img, canvas, audio')).toHaveLength(0);

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recorderSpy).not.toHaveBeenCalled();
    expect(root).not.toHaveTextContent(/Live · as of|Working · Rendering|Receipt · 14:02|Published ·/);
  });

  it('supports arrow, Home/End, Enter and Space on points and keeps selection on Back with Escape layering', () => {
    renderExample();
    const first = screen.getByTestId('g11-point-in');
    const second = screen.getByTestId('g11-point-out');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '-1');

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('g11-selection')).toHaveTextContent(
      'Selected · Out point 01:48 · Example data',
    );

    fireEvent.keyDown(second, { key: 'Home' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'End' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'ArrowUp' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: ' ' });
    expect(screen.getByTestId('g11-selection')).toHaveTextContent(
      'Selected · In point 00:12 · Example data',
    );
    expect(first).toHaveFocus();

    fireEvent.click(screen.getByTestId('g11-open-draft'));
    expect(screen.getByTestId('g11-review')).toHaveTextContent('Review queue');
    expect(screen.getByTestId('g11-review')).toHaveTextContent('Caption 2 · Check wording');
    expect(screen.getByTestId('g11-review')).toHaveTextContent('Source licence · Owner approval');
    const captions = screen.getAllByTestId(/^g11-caption-/);
    expect(captions).toHaveLength(4);
    for (const caption of captions) {
      expect(caption).toHaveTextContent('Example data');
      expect(caption).toHaveTextContent(/00:12|00:48|01:20|01:44/);
    }

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g11-review')).toBeNull();
    expect(screen.getByTestId('g11-rights')).toBeInTheDocument();
    const keptFirst = screen.getByTestId('g11-point-in');
    expect(keptFirst).toHaveFocus();
    expect(screen.getByTestId('g11-selection-kept')).toHaveTextContent(
      'Selection kept · Focus returns to In point 00:12. Scroll position unchanged.',
    );
    const live = screen.getByTestId('g11-live');
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveAttribute('aria-atomic', 'true');
    expect(live).toHaveTextContent(
      'Selection kept. Focus returns to In point 00:12. Scroll position unchanged.',
    );

    fireEvent.click(screen.getByTestId('g11-open-draft'));
    fireEvent.click(screen.getByTestId('g11-back-draft'));
    expect(screen.getByTestId('g11-rights')).toBeInTheDocument();
    expect(screen.getByTestId('g11-point-in')).toHaveFocus();
  });

  it('preserves nested scroll offsets on Back and restores focus without scrolling', () => {
    renderLife();
    fireEvent.click(screen.getByTestId('clipping-pinned-project'));
    const surface = screen.getByTestId('clipping-surface');
    const root = screen.getByTestId('g11-clipping');
    surface.scrollTop = 84;
    root.scrollTop = 32;

    fireEvent.click(screen.getByTestId('g11-point-out'));
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    // Draft content can clamp or reset scroll offsets.
    surface.scrollTop = 0;
    root.scrollTop = 0;

    fireEvent.click(screen.getByTestId('g11-back-draft'));
    expect(surface.scrollTop).toBe(84);
    expect(root.scrollTop).toBe(32);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(screen.getByTestId('g11-point-out')).toHaveFocus();

    // Escape layer uses the same Back restoration.
    surface.scrollTop = 60;
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    surface.scrollTop = 0;
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(surface.scrollTop).toBe(60);
    expect(screen.getByTestId('g11-point-out')).toHaveFocus();
  });

  it('contains Tab and Shift+Tab inside the modal dialog, skips disabled controls, and layering Escape', () => {
    renderLife();
    fireEvent.click(screen.getByTestId('clipping-pinned-project'));
    const surface = screen.getByTestId('clipping-surface');
    const close = within(surface).getByRole('button', { name: 'Close Clipping' });
    const openDraft = within(surface).getByTestId('g11-open-draft');
    expect(surface).toHaveFocus();

    fireEvent.keyDown(surface, { key: 'Tab' });
    expect(close).toHaveFocus();
    openDraft.focus();
    fireEvent.keyDown(openDraft, { key: 'Tab' });
    expect(close).toHaveFocus();
    close.focus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(openDraft).toHaveFocus();

    fireEvent.click(openDraft);
    const back = within(surface).getByTestId('g11-back-draft');
    const caption = within(surface).getByTestId('g11-caption-1');
    caption.focus();
    fireEvent.keyDown(caption, { key: 'Tab' });
    expect(back).toHaveFocus();
    back.focus();
    fireEvent.keyDown(back, { key: 'Tab', shiftKey: true });
    expect(caption).toHaveFocus();
    for (const id of ['g11-render-draft', 'g11-resume', 'g11-save-copy', 'g11-export-approval']) {
      expect(within(surface).getByTestId(id)).toBeDisabled();
    }

    // Escape closes the draft layer first, then closes the dialog and returns focus.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('clipping-surface')).toBeInTheDocument();
    expect(screen.getByTestId('g11-rights')).toBeInTheDocument();
    expect(screen.getByTestId('g11-point-in')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('clipping-surface')).toBeNull();
    expect(screen.getByTestId('clipping-pinned-project')).toHaveFocus();
  });

  it('moves focus into the draft and keeps background, body and pointer focus inside the modal', () => {
    renderLife();
    const trigger = screen.getByTestId('clipping-pinned-project');
    fireEvent.click(trigger);
    const surface = screen.getByTestId('clipping-surface');
    expect(surface).toHaveFocus();

    expect(trigger).toHaveAttribute('inert');
    const lifeList = document.getElementById('life-list');
    expect(lifeList).toHaveAttribute('inert');
    expect(lifeList).toHaveAttribute('aria-hidden', 'true');

    trigger.focus();
    expect(surface.contains(document.activeElement)).toBe(true);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    trigger.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(surface.contains(document.activeElement)).toBe(true);

    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(within(surface).getByRole('button', { name: 'Close Clipping' })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Tab', shiftKey: true });
    expect(screen.getByTestId('g11-open-draft')).toHaveFocus();

    fireEvent.click(screen.getByTestId('g11-open-draft'));
    expect(screen.getByTestId('g11-back-draft')).toHaveFocus();
    expect(screen.getByTestId('g11-named-draft')).toBeInTheDocument();
  });

  it('restores exact prior inert state and trigger focus on close, unmount and reopen', () => {
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.appendChild(outside);
    try {
      const view = renderLife();
      const lifeList = document.getElementById('life-list')!;
      lifeList.setAttribute('inert', 'prior');
      lifeList.setAttribute('aria-hidden', 'false');
      const trigger = screen.getByTestId('clipping-pinned-project');
      trigger.focus();
      fireEvent.click(trigger);

      expect(outside).toHaveAttribute('inert');
      expect(outside).toHaveAttribute('aria-hidden', 'true');
      expect(lifeList).toHaveAttribute('inert');
      expect(lifeList).toHaveAttribute('aria-hidden', 'true');

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('clipping-surface')).toBeNull();
      expect(trigger).toHaveFocus();
      expect(lifeList).toHaveAttribute('inert', 'prior');
      expect(lifeList).toHaveAttribute('aria-hidden', 'false');
      expect(outside).not.toHaveAttribute('inert');
      expect(outside).not.toHaveAttribute('aria-hidden');

      fireEvent.click(trigger);
      expect(screen.getByTestId('clipping-surface')).toHaveFocus();
      expect(outside).toHaveAttribute('inert');
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(trigger).toHaveFocus();
      expect(outside).not.toHaveAttribute('inert');

      fireEvent.click(trigger);
      expect(outside).toHaveAttribute('inert');
      view.unmount();
      expect(outside).not.toHaveAttribute('inert');
      expect(outside).not.toHaveAttribute('aria-hidden');
    } finally {
      outside.remove();
    }
  });

  it('disables render, resume, copy and export because no transport exists and never publishes', () => {
    renderExample();
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    const root = screen.getByTestId('g11-clipping');

    expect(root).toHaveTextContent('Named draft · Draft · Coastal cut v3 · Example data');
    expect(root).toHaveTextContent('Interrupted · Partial kept');
    expect(root).toHaveTextContent('Outcome unknown · Not confirmed');
    expect(root).toHaveTextContent(
      'The render stopped before confirmation. Nothing is shown as finished and nothing is published.',
    );
    expect(root).toHaveTextContent(
      'Render replay needs explicit consent. Resuming replays from Draft · Coastal cut v3 and keeps the partial.',
    );
    expect(root).toHaveTextContent('File hash');
    expect(root).toHaveTextContent('Platform');
    expect(root).toHaveTextContent('Account');
    expect(root).toHaveTextContent('Caption');
    expect(root).toHaveTextContent('Example platform · owner approved');
    expect(root).toHaveTextContent('Example account · owner approved');
    expect(root).toHaveTextContent('Example caption · owner approved');

    const reason = 'Unavailable · no render or export transport exists in this build.';
    for (const id of [
      'g11-render-draft',
      'g11-resume',
      'g11-save-copy',
      'g11-export-approval',
    ]) {
      const button = screen.getByTestId(id);
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-describedby', 'g11-action-reason');
    }
    expect(screen.getByTestId('g11-action-reason')).toHaveTextContent(reason);
    expect(screen.getByTestId('g11-render-draft')).toHaveTextContent('Render draft');
    expect(screen.getByTestId('g11-resume')).toHaveTextContent(
      'Resume from Draft · Coastal cut v3',
    );
    expect(screen.getByTestId('g11-save-copy')).toHaveTextContent('Save copy to this Mac');
    expect(screen.getByTestId('g11-export-approval')).toHaveTextContent('Open export approval');
    expect(root.querySelector('input[type="checkbox"], input[type="radio"]')).toBeNull();
    expect(root).toHaveTextContent('Renders a private draft on this Mac. Never publishes.');
    expect(root).toHaveTextContent('Saves one copy to this Mac. Never publishes.');
    expect(root).toHaveTextContent(
      'Opens one approval bound to this hash, platform, account and caption. Never publishes here.',
    );
    expect(root).not.toHaveTextContent(/Working · Rendering|Receipt · 14:02|Published ·/);
  });

  it('supports arrow keys and Enter on captions in the draft view', () => {
    renderExample();
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    const first = screen.getByTestId('g11-caption-1');
    const second = screen.getByTestId('g11-caption-2');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('aria-current', 'true');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('g11-selection')).toHaveTextContent(
      'Selected · Caption 2 00:48 · Example data',
    );
    fireEvent.keyDown(second, { key: 'End' });
    expect(screen.getByTestId('g11-caption-4')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('g11-caption-4'), { key: 'Home' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(screen.getByTestId('g11-selection')).toHaveTextContent(
      'Selected · Caption 1 00:12 · Example data',
    );
    expect(first).toHaveFocus();
  });

  it('keeps empty, unavailable and denied distinct and clears cached rows on denial', () => {
    const empty = renderExample({ readState: 'empty' });
    const emptyState = screen.getByTestId('g11-state');
    expect(emptyState).toHaveAttribute('data-state', 'empty');
    expect(emptyState).toHaveTextContent('Empty · No clips yet');
    expect(emptyState).toHaveTextContent('Zero clips is a result, not a failure.');
    expect(screen.queryByTestId('g11-point-in')).toBeNull();
    expect(screen.queryByTestId('g11-open-draft')).toBeNull();
    empty.unmount();

    const unavailable = renderExample({ readState: 'unavailable' });
    const unavailableState = screen.getByTestId('g11-state');
    expect(unavailableState).toHaveAttribute('data-state', 'unavailable');
    expect(unavailableState).toHaveTextContent('Unavailable · Source unreadable');
    expect(unavailableState).not.toHaveTextContent(/Empty|Denied/);
    const recheck = screen.getByTestId('g11-recheck');
    expect(recheck).toBeDisabled();
    expect(recheck).toHaveTextContent('Recheck source');
    expect(screen.getByTestId('g11-recheck-reason')).toHaveTextContent(
      'Disabled · no source probe exists in this build.',
    );
    expect(screen.queryByTestId('g11-point-in')).toBeNull();
    unavailable.unmount();

    const denied = renderExample({ readState: 'denied' });
    const deniedState = screen.getByTestId('g11-state');
    expect(deniedState).toHaveAttribute('data-state', 'denied');
    expect(deniedState).toHaveTextContent('Denied · Cache cleared');
    expect(deniedState).toHaveTextContent(
      'Cached rows are cleared and no cached draft is replayed.',
    );
    expect(deniedState).toHaveTextContent('No cache on denial.');
    expect(deniedState).toHaveTextContent('Simulated example denied state');
    expect(screen.queryByTestId('g11-point-in')).toBeNull();
    expect(screen.queryByTestId('g11-open-draft')).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /Example data|00:12|01:48|Draft · Coastal cut v3/,
    );
    denied.unmount();
  });

  it('routes Open Settings on the simulated denied state and resets selection on state change', () => {
    window.history.replaceState({}, '', '/?tab=life&readState=denied');
    renderLife();
    fireEvent.click(screen.getByTestId('clipping-pinned-project'));
    expect(screen.getByTestId('g11-state')).toHaveAttribute('data-state', 'denied');
    fireEvent.click(screen.getByTestId('g11-open-settings'));
    expect(document.getElementById('panel-settings')).toHaveClass('is-active');
    cleanup();

    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/?tab=life']}>
        <StationProvider>
          <G11ClippingExample readState={readState} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    fireEvent.click(screen.getByTestId('g11-point-out'));
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    expect(screen.getByTestId('g11-review')).toBeInTheDocument();
    result.rerender(view('denied'));
    expect(screen.queryByTestId('g11-review')).toBeNull();
    expect(screen.queryByTestId('g11-point-in')).toBeNull();
    result.rerender(view('local'));
    expect(screen.queryByTestId('g11-review')).toBeNull();
    expect(screen.getByTestId('g11-point-in')).toHaveAttribute('aria-current', 'true');
  });

  it('hygiene: no override flags, raw colours, unsafe DOM sinks, external URLs, or media/network/storage calls', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of ['G11ClippingExample.tsx', 'G11ClippingExample.module.css']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'important'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsx = readFileSync(join(dir, 'G11ClippingExample.tsx'), 'utf8');
    expect(tsx).not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(tsx).not.toMatch(
      /getUserMedia|MediaRecorder|localStorage|sessionStorage|indexedDB|fetch\(|writeLocalDraft|vetaosDesktop|XMLHttpRequest|WebSocket/,
    );
  });
});
