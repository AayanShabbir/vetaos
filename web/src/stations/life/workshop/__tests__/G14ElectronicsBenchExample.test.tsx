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

function setMediaDevices(media: Record<string, unknown>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: media,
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

describe('G14 Electronics bench static example inside G10 Workshop', () => {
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

  it('shows a labelled nonoperational bench example with no device, network, storage or bridge calls', () => {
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

    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    const bench = screen.getByTestId('g14-bench');
    expect(within(screen.getByTestId('workshop-surface')).getByTestId('g10-workshop')).toContainElement(
      bench,
    );
    expect(bench).toHaveTextContent('Workshop project');
    expect(bench).toHaveTextContent('Electronics bench');
    expect(bench).toHaveTextContent('Example data');
    expect(bench).toHaveTextContent('Design target, not implemented');
    expect(bench).toHaveTextContent('Read-only');
    expect(bench).toHaveTextContent('Example data · Not live / Not probed');

    const rows = within(bench).getAllByTestId(/^g14-part-/);
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toHaveTextContent('Example data');

    expect(bench).toHaveTextContent('Last test · Example data');
    expect(bench).toHaveTextContent('Unverified · Example data');
    expect(bench).toHaveTextContent('No bench read exists in this build.');

    const photos = within(bench).getAllByTestId(/^g14-photo-/);
    expect(photos).toHaveLength(2);
    for (const photo of photos) expect(photo).toHaveTextContent('Saved photo, not live');
    expect(bench.querySelectorAll('video, img, canvas')).toHaveLength(0);

    expect(bench).toHaveTextContent('Named entries only');
    expect(bench).toHaveTextContent('No new stored photos');

    const actions = within(bench).getAllByTestId(/^g14-action-/);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(action).toBeDisabled();
      expect(action).toHaveAttribute('aria-describedby', 'g14-actions-note');
    }
    expect(within(bench).getByTestId('g14-action-stop-test')).toHaveTextContent('Stop test');
    expect(within(bench).getByTestId('g14-action-retention')).toHaveTextContent(
      'Request photo retention',
    );
    expect(within(bench).getByTestId('g14-action-recheck')).toHaveTextContent('Recheck bench state');
    expect(within(bench).getByTestId('g14-actions-note')).toHaveTextContent(
      'Disabled · design example only. No bench, test runner, device or photo store exists in this build.',
    );

    const text = bench.textContent ?? '';
    expect(text).not.toMatch(
      /Live · as of|Cached · \d|cache cleared|cached photos are cleared|Cleared · no replay|Test passed|Permission granted|approved/i,
    );
    expect(bench).not.toHaveTextContent(/confirmed at/i);

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recorderSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it('moves part selection with arrows, Home/End, Enter and Space and updates the next safe step in place', () => {
    renderExample();
    const bench = screen.getByTestId('g14-bench');
    const first = within(bench).getByTestId('g14-part-part-r3');
    const second = within(bench).getByTestId('g14-part-part-r1');
    const last = within(bench).getByTestId('g14-part-part-c2');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '-1');
    expect(within(bench).getByTestId('g14-next-step')).toHaveTextContent('Confirm Part R3');

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(within(bench).getByTestId('g14-next-step')).toHaveTextContent('Confirm Part R1');

    fireEvent.keyDown(second, { key: 'End' });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute('aria-current', 'true');
    expect(within(bench).getByTestId('g14-next-step')).toHaveTextContent('Confirm Part C2');

    fireEvent.keyDown(last, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-current', 'true');

    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: 'Enter' });
    expect(first).toHaveFocus();
    expect(within(bench).getByTestId('g14-next-step')).toHaveTextContent('Confirm Part R3');

    fireEvent.keyDown(second, { key: ' ' });
    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(within(bench).getByTestId('g14-next-step')).toHaveTextContent('Confirm Part R1');
    expect(screen.queryByTestId('g10-detail')).toBeNull();
    expect(screen.getByTestId('g10-stop')).toBeDisabled();
  });

  it('withholds bench rows on denied, unavailable and empty read states without a cleared or approval claim', () => {
    for (const readState of ['denied', 'unavailable', 'empty'] as const) {
      const result = renderExample({ readState });
      expect(screen.getByTestId('g10-state')).toHaveAttribute('data-state', readState);
      expect(screen.queryByTestId('g14-bench')).toBeNull();
      expect(screen.queryAllByTestId(/^g14-part-/)).toHaveLength(0);
      expect(screen.queryAllByTestId(/^g14-photo-/)).toHaveLength(0);
      expect(screen.queryByTestId('g14-next-step')).toBeNull();
      expect(document.body.textContent).not.toMatch(
        /cached photos are cleared|cache cleared|Retention approved|Saved photo, not live/i,
      );
      result.unmount();
    }
  });

  it('keeps the existing Workshop stop flow and live-view switch unchanged', () => {
    const onOpenLive = vi.fn();
    renderExample({ onOpenLive });
    const root = screen.getByTestId('g10-workshop');
    const stop = within(root).getByRole('button', { name: 'Stop' });
    expect(stop).toBeDisabled();
    expect(root).toHaveTextContent('No capture is active in this example view.');
    fireEvent.click(screen.getByTestId('g14-part-part-r1'));
    expect(stop).toBeDisabled();
    expect(onOpenLive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('workshop-view-live'));
    expect(onOpenLive).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('g14-bench')).toBeInTheDocument();
  });

  it('styles the disabled retention primary action as disabled with no hover affordance', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const css = readFileSync(join(dir, 'G10WorkshopExample.module.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
      selectors: match[1]!.split(',').map((selector) => selector.trim()),
      body: match[2]!,
    }));
    const disabledRules = rules.filter((rule) =>
      rule.selectors.includes('.primaryBtn:disabled'),
    );
    expect(disabledRules.length, 'missing .primaryBtn:disabled rule').toBeGreaterThan(0);
    const disabledBody = disabledRules.map((rule) => rule.body).join(';');
    expect(disabledBody).toMatch(/cursor:\s*not-allowed/);
    expect(disabledBody).toMatch(/color:\s*var\(--p2r3-ink-muted\)/);
    expect(disabledBody).toMatch(/border-color:\s*var\(--p2r3-hairline\)/);
    expect(disabledBody).toMatch(/background:\s*var\(--p2r3-glass-row-fill\)/);
    const enabledHover = rules.filter((rule) =>
      rule.selectors.some((selector) =>
        /^\.primaryBtn:hover(?!:not\(:disabled\))/.test(selector),
      ),
    );
    expect(enabledHover, 'disabled primary action must not match a hover rule').toEqual([]);
  });

  it('hygiene: new bench source has no override flags, raw colours, unsafe DOM sinks, external URLs, or device/storage/network calls', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of ['G14ElectronicsBenchExample.tsx', 'G10WorkshopExample.module.css']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'important'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsx = readFileSync(join(dir, 'G14ElectronicsBenchExample.tsx'), 'utf8');
    expect(tsx).not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(tsx).not.toMatch(
      /getUserMedia|mediaDevices|enumerateDevices|MediaRecorder|localStorage|sessionStorage|indexedDB|fetch\(|vetaosDesktop|WebSocket|writeLocalDraft|serial|usb|bluetooth|\bhid\b|gpio/i,
    );
  });
});
