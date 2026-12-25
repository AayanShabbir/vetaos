import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { EngineProvider } from '../../data/engineStore';
import { unavailableLedgerTransport, type LedgerReadPolicy, type LedgerTransport } from '../../ledger/ledgerReader';
import { LedgerProvider } from '../../ledger/ledgerStore';
import { OverviewRunStreamCard } from '../../stations/engine/overview/parts/OverviewRunStreamCard';
import { EngineChrome } from '../EngineChrome';
import { StationSwitcher } from '../StationSwitcher';
import { StationProvider } from '../useStation';

const FETCHED_AT = '2026-12-13T00:00:00Z';
const FETCHED_AT_MS = Date.parse(FETCHED_AT);
const RUNS = [
  {
    run_id: 'run-live-1',
    command_id: 'cmd-1',
    state: 'running',
    started_at: '2026-12-13T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-live-2',
    command_id: 'cmd-2',
    state: 'queued',
    started_at: '2026-12-13T00:00:01Z',
    ended_at: null,
    receipt_ref: null,
  },
];

function liveLedgerBody(): string {
  return JSON.stringify({
    state: 'live',
    source: 'engine_ledger',
    fetched_at: FETCHED_AT,
    runs: RUNS,
  });
}

function renderEngineWithLedger(
  transport: LedgerTransport,
  policy: LedgerReadPolicy,
  path = '/engine/map',
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <EngineProvider>
        <LedgerProvider transport={transport} policy={policy}>
          <StationProvider>
            <StationSwitcher />
            <EngineChrome />
          </StationProvider>
        </LedgerProvider>
      </EngineProvider>
    </MemoryRouter>,
  );
}

describe('P6a journey keyboard focus and state visibility', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('keeps keyboard focus continuous and Back restores the same workspace selection and opener focus', async () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const lifeOpen = screen.getByTestId('life-open-earth');
    lifeOpen.focus();
    await user.keyboard('{Enter}');

    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    const earthOpen = screen.getByTestId('earth-open-workspace');
    await waitFor(() => expect(earthOpen).toHaveFocus());

    await user.keyboard('{Enter}');
    const panel = screen.getByTestId('engine-workspace-panel');
    await waitFor(() => expect(panel).toHaveFocus());

    const backControl = screen.getByTestId('workspace-back-to-earth');
    expect(backControl).toBeVisible();
    expect(backControl).toHaveAccessibleName(/Back to Topology/i);

    const shaderRow = screen.getByTestId('workspace-item-demo-ws-shader');
    shaderRow.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(shaderRow).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByTestId('workspace-detail')).toHaveTextContent('Elbow Sensor Calibration');

    // Escape leaves the workspace and returns focus to the control that opened it.
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByTestId('engine-workspace-panel')).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByTestId('earth-open-workspace')).toHaveFocus());

    // Reopening the workspace keeps the same selected workspace.
    await user.keyboard('{Enter}');
    await screen.findByTestId('engine-workspace-panel');
    await waitFor(() =>
      expect(screen.getByTestId('workspace-item-demo-ws-shader')).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(screen.getByTestId('workspace-detail')).toHaveTextContent('Elbow Sensor Calibration');

    // The visible Back control also restores focus to the opener.
    const backAgain = screen.getByTestId('workspace-back-to-earth');
    backAgain.focus();
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.queryByTestId('engine-workspace-panel')).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByTestId('earth-open-workspace')).toHaveFocus());

    // Escape from the Map returns to Life with focus on the control that opened the Map.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.getElementById('panel-life')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('life-open-earth')).toHaveFocus());
  });

  it('reduced motion makes the journey an instant cut with zero scripted animations', async () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
    const animateSpy = vi.fn();
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animateSpy,
    });
    try {
      const user = userEvent.setup();
      render(
        <MemoryRouter initialEntries={['/life']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      expect(document.documentElement).toHaveAttribute('data-motion', 'reduced');

      const lifeOpen = screen.getByTestId('life-open-earth');
      lifeOpen.focus();
      await user.keyboard('{Enter}');

      expect(document.getElementById('panel-orbital')).toBeInTheDocument();
      expect(document.querySelectorAll('#panel-life')).toHaveLength(0);

      const earthOpen = screen.getByTestId('earth-open-workspace');
      await waitFor(() => expect(earthOpen).toHaveFocus());
      await user.keyboard('{Enter}');
      await screen.findByTestId('engine-workspace-panel');
      expect(document.querySelectorAll('#panel-orbital')).toHaveLength(1);
      expect(animateSpy).not.toHaveBeenCalled();
    } finally {
      if (originalAnimate) {
        Object.defineProperty(Element.prototype, 'animate', originalAnimate);
      } else {
        delete (Element.prototype as { animate?: unknown }).animate;
      }
    }
  });

  it('keeps the ledger state label and as-of age visible in EngineChrome on the Map for live, cached, denied and unavailable', async () => {
    const liveTransport: LedgerTransport = async () => ({ status: 200, body: liveLedgerBody() });

    const liveView = renderEngineWithLedger(liveTransport, {
      now: () => FETCHED_AT_MS,
      maxAgeMs: 60_000,
    });
    const liveFooter = await screen.findByTestId('status-ledger');
    await waitFor(() => expect(liveFooter).toHaveAttribute('data-ledger-state', 'live'));
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    expect(liveFooter).toHaveTextContent(/\bLive\b/);
    expect(liveFooter).toHaveTextContent(/as of 2026-12-13 00:00 UTC/);
    expect(liveFooter).toHaveTextContent(/\d+[smhd] ago/);
    liveView.unmount();

    const cachedView = renderEngineWithLedger(liveTransport, {
      now: () => FETCHED_AT_MS + 120_000,
      maxAgeMs: 60_000,
    });
    const cachedFooter = await screen.findByTestId('status-ledger');
    await waitFor(() => expect(cachedFooter).toHaveAttribute('data-ledger-state', 'cached'));
    expect(cachedFooter).toHaveTextContent(/\bCached\b/);
    expect(cachedFooter).toHaveTextContent(/as of 2026-12-13 00:00 UTC/);
    expect(cachedFooter).toHaveTextContent(/\d+[smhd] ago/);
    cachedView.unmount();

    const deniedView = renderEngineWithLedger(
      async () => ({ status: 403, body: '' }),
      { now: () => FETCHED_AT_MS, maxAgeMs: 60_000 },
    );
    const deniedFooter = await screen.findByTestId('status-ledger');
    await waitFor(() => expect(deniedFooter).toHaveAttribute('data-ledger-state', 'denied'));
    expect(deniedFooter).toHaveTextContent(/Access denied/i);
    deniedView.unmount();

    renderEngineWithLedger(unavailableLedgerTransport, {
      now: () => FETCHED_AT_MS,
      maxAgeMs: 60_000,
    });
    const unavailableFooter = await screen.findByTestId('status-ledger');
    await waitFor(() =>
      expect(unavailableFooter).toHaveAttribute('data-ledger-state', 'unavailable'),
    );
    expect(unavailableFooter).toHaveTextContent(/Unavailable/i);
    // Broken but safe: a shape and amber. Diagnostics asks to check, and counts no fault.
    expect(screen.getByTestId('engine-workspace-bar')).toHaveTextContent('◆ Unavailable');
    expect(screen.getByTestId('diagnostics-button')).toHaveTextContent('check');
    expect(screen.getByTestId('diagnostics-button')).not.toHaveTextContent('fault');
  });

  it('keeps the shape beside the words when the owner leaves the Engine', async () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('engine-workspace-bar')).toHaveTextContent('◆ Unavailable'));
    fireEvent.keyDown(window, { key: '2', ctrlKey: true });
    await waitFor(() => expect(document.getElementById('status-ledger')).toHaveTextContent('◆ Unavailable'));
  });

  it('paints a ledger that cannot be read amber, never red, in both status lines', () => {
    for (const file of ['shell/EngineChrome.module.css', 'stations/engine/shared/EngineStatusBar.module.css']) {
      const css = readFileSync(`${process.cwd()}/src/${file}`, 'utf8');
      const rules = [...css.matchAll(/([^{}]*'unavailable'[^{}]*)\{([^{}]*)\}/g)];
      expect(rules, file).toHaveLength(1);
      expect(rules[0]![1], file).toContain("'denied'");
      expect(rules[0]![2], file).toContain('var(--hv-status-attention)');
    }
  });

  it('OverviewRunStreamCard badge names the unavailable state and as-of lines carry an age', async () => {
    const unavailableView = render(
      <LedgerProvider>
        <OverviewRunStreamCard />
      </LedgerProvider>,
    );
    const unavailablePanel = screen.getByTestId('engine-ledger-panel');
    expect(unavailablePanel.querySelector('header span')?.textContent?.trim()).toBe('Unprobed');
    await act(async () => {
      fireEvent.click(screen.getByTestId('ledger-refresh'));
    });
    await waitFor(() =>
      expect(unavailablePanel).toHaveAttribute('data-ledger-state', 'unavailable'),
    );
    const badge = unavailablePanel.querySelector('header span');
    expect(badge?.textContent?.trim()).toBe('Unavailable');
    unavailableView.unmount();

    const liveTransport: LedgerTransport = async () => ({ status: 200, body: liveLedgerBody() });
    render(
      <LedgerProvider
        transport={liveTransport}
        policy={{ now: () => FETCHED_AT_MS, maxAgeMs: 60_000 }}
      >
        <OverviewRunStreamCard />
      </LedgerProvider>,
    );
    const panel = screen.getByTestId('engine-ledger-panel');
    await act(async () => {
      fireEvent.click(screen.getByTestId('ledger-refresh'));
    });
    await waitFor(() => expect(panel).toHaveAttribute('data-ledger-state', 'live'));
    expect(panel.querySelector('header span')?.textContent?.trim()).toBe('Live');
    expect(screen.getByTestId('ledger-as-of')).toHaveTextContent(
      /As of 2026-12-13 00:00 UTC · engine_ledger · \d+[smhd] ago/,
    );
  });
});
