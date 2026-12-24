import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { EngineProvider } from '../../../data/engineStore';
import { StationProvider } from '../../../shell/useStation';
import { EngineFleetView } from '../fleet/EngineFleetView';
import { G09FleetRoster } from '../fleet/G09FleetRoster';

function renderFleet(path = '/engine/fleet') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('G09 Engine fleet read-only example slice', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/engine/fleet');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('shows five example attempts labelled at point of use and never claims live data', () => {
    renderFleet();
    const root = screen.getByTestId('g09-fleet');
    expect(screen.getByTestId('g09-provenance')).toHaveTextContent(
      'Example data · Not live / Not probed',
    );
    expect(root).toHaveTextContent('5 example attempts');
    // Said once for the whole tab, in the heading facts.
    expect(document.body.textContent?.match(/Example data/g)).toHaveLength(1);
    expect(root).toHaveTextContent(/Gate · what blocks and why/);
    expect(root).toHaveTextContent(/Update/);
    expect(root).not.toHaveTextContent(/Live · as of/);
    expect(root).not.toHaveTextContent(/14:02/);
    expect(root).not.toHaveTextContent(/2 days old/);

    const rows = screen.getAllByTestId(/^g09-row-/);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row).toHaveTextContent('status only');
    }
    expect(screen.getByTestId('g09-row-01')).toHaveTextContent('Attempt 01');
    expect(screen.getByTestId('g09-row-01')).toHaveTextContent('Claude');
    expect(screen.getByTestId('g09-row-01')).toHaveTextContent('Working');
    expect(screen.getByTestId('g09-row-01')).toHaveTextContent('Clear');
    expect(screen.getByTestId('g09-row-01')).toHaveTextContent('Current');
    expect(screen.getByTestId('g09-row-03')).toHaveTextContent('Needs approval');
    expect(screen.getByTestId('g09-row-04')).toHaveTextContent('Quota window');
    expect(screen.getByTestId('g09-row-04')).toHaveTextContent('Update available');
    expect(screen.getByTestId('g09-row-05')).toHaveTextContent('Offline');
    expect(screen.getByTestId('g09-row-05')).toHaveTextContent('No route');

    // Posture counts derive from the example rows and hardware stays labelled example data.
    const status = screen.getByTestId('g09-status');
    expect(status).toHaveTextContent(/Working 2/);
    expect(status).toHaveTextContent(/Idle 1/);
    expect(status).toHaveTextContent(/Attention 1/);
    expect(status).toHaveTextContent(/Offline 1/);
    const hardware = screen.getByTestId('g09-hardware');
    expect(hardware).toHaveTextContent(/Example host/);
  });

  it('offers no fleet write, retry, install or update action and makes no network call', () => {
    const fetchSpy = vi.fn();
    const wsSpy = vi.fn();
    const esSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('WebSocket', wsSpy);
    vi.stubGlobal('EventSource', esSpy);

    renderFleet();
    const root = screen.getByTestId('g09-fleet');
    fireEvent.click(screen.getByTestId('g09-row-03'));
    expect(screen.getByTestId('g09-inspector')).toBeInTheDocument();

    for (const button of within(root).getAllByRole('button')) {
      expect(button.textContent ?? '').not.toMatch(
        /\b(approve|reject|pause|dispatch|install|rollback|retry|resume|delete|run)\b/i,
      );
    }
    expect(root.querySelectorAll('input, select, textarea, form, [role="checkbox"], [role="switch"]')).toHaveLength(0);
    expect(screen.getByTestId('g09-read')).toBeDisabled();
    expect(screen.getByTestId('g09-read-reason')).toHaveTextContent(
      'Disabled · no read transport exists in this build.',
    );
    expect(screen.getByTestId('g09-inspector')).toHaveTextContent(
      'No install, update or rollback control exists on this screen.',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
    expect(esSpy).not.toHaveBeenCalled();
  });

  it('selects rows with arrow keys and opens or closes the inspector with focus return', () => {
    renderFleet();
    const row1 = screen.getByTestId('g09-row-01');
    const row2 = screen.getByTestId('g09-row-02');
    expect(row1).toHaveAttribute('tabindex', '0');
    expect(row1).toHaveAttribute('aria-current', 'true');
    expect(row2).toHaveAttribute('tabindex', '-1');
    row1.focus();

    fireEvent.keyDown(row1, { key: 'ArrowDown' });
    expect(row2).toHaveFocus();
    expect(row2).toHaveAttribute('aria-current', 'true');
    expect(row2).toHaveAttribute('tabindex', '0');
    expect(row1).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(row2, { key: 'End' });
    const row5 = screen.getByTestId('g09-row-05');
    expect(row5).toHaveFocus();
    expect(row5).toHaveAttribute('aria-current', 'true');

    fireEvent.keyDown(row5, { key: 'Home' });
    expect(row1).toHaveFocus();

    fireEvent.keyDown(row1, { key: 'Enter' });
    const inspector = screen.getByTestId('g09-inspector');
    expect(inspector).toHaveTextContent('Attempt 01 · Claude');
    expect(inspector).toHaveTextContent('Not live / Not probed');
    expect(inspector).toHaveTextContent(/Family/);
    expect(inspector).toHaveTextContent(/Host/);
    expect(inspector).toHaveTextContent(/Version/);
    expect(inspector).toHaveTextContent(/Quota window/);
    expect(inspector).toHaveTextContent(/Gate · what blocks and why/);
    expect(inspector).toHaveTextContent(/Update state/);
    expect(row1).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
    expect(row1).toHaveFocus();
    expect(document.getElementById('panel-fleet')).toHaveClass('is-active');

    fireEvent.keyDown(row1, { key: ' ' });
    expect(screen.getByTestId('g09-inspector')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('g09-inspector-close'));
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
    expect(row1).toHaveFocus();
  });

  it('denied state clears rows and cached data, leaks no fixture, and routes to Connections', () => {
    window.history.replaceState({}, '', '/engine/fleet?readState=denied');
    renderFleet();
    const state = screen.getByTestId('g09-state');
    expect(state).toHaveAttribute('data-state', 'denied');
    expect(state).toHaveTextContent('Access denied');
    expect(state).toHaveTextContent('Simulated example denied state');
    expect(state).toHaveTextContent('no read transport');
    expect(state).not.toHaveTextContent(/denied by host policy|host policy denied/i);
    expect(screen.queryByTestId('g09-row-01')).toBeNull();
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
    expect(screen.queryByTestId('g09-status')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Attempt 01|Claude|Example data|5 example attempts/);

    fireEvent.click(screen.getByTestId('g09-open-connections'));
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps unavailable, empty and denied distinct with no invented rows', () => {
    window.history.replaceState({}, '', '/engine/fleet?readState=unavailable');
    const unavailable = renderFleet();
    const u = screen.getByTestId('g09-state');
    expect(u).toHaveAttribute('data-state', 'unavailable');
    expect(u).toHaveTextContent('Unavailable');
    expect(u).toHaveTextContent(/No read transport exists in this build|not reachable/i);
    expect(u).not.toHaveTextContent(/Empty|denied/i);
    expect(screen.queryByTestId('g09-row-01')).toBeNull();
    unavailable.unmount();

    window.history.replaceState({}, '', '/engine/fleet?readState=empty');
    const empty = renderFleet();
    const e = screen.getByTestId('g09-state');
    expect(e).toHaveAttribute('data-state', 'empty');
    expect(e).toHaveTextContent('Empty');
    expect(e).toHaveTextContent(/zero attempts/i);
    expect(e).toHaveTextContent('Simulated example empty state');
    expect(e).not.toHaveTextContent(/not reachable/i);
    expect(screen.queryByTestId('g09-row-01')).toBeNull();
    empty.unmount();

    window.history.replaceState({}, '', '/engine/fleet?readState=denied');
    renderFleet();
    expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('g09-state')).toHaveTextContent('Simulated example denied state');
    expect(screen.queryByTestId('g09-row-01')).toBeNull();
  });

  it('resets selection and inspector when the read state changes to denied or unavailable', () => {
    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <StationProvider>
          <G09FleetRoster readState={readState} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    fireEvent.click(screen.getByTestId('g09-row-02'));
    expect(screen.getByTestId('g09-inspector')).toBeInTheDocument();
    result.rerender(view('denied'));
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
    expect(screen.queryByTestId('g09-row-02')).toBeNull();
    result.rerender(view('local'));
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
    const fresh = screen.getAllByTestId(/^g09-row-/);
    expect(fresh[0]).toHaveAttribute('aria-current', 'true');
    expect(fresh.map((row) => row.getAttribute('aria-current'))).toEqual([
      'true',
      null,
      null,
      null,
      null,
    ]);
    result.rerender(view('unavailable'));
    result.rerender(view('local'));
    expect(screen.queryByTestId('g09-inspector')).toBeNull();
  });

  it('keeps the existing baseline fleet view reachable with its actions intact', () => {
    renderFleet();
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    expect(document.getElementById('fleet-table-wrap')).not.toHaveAttribute('hidden');
    expect(document.querySelectorAll('#fleet-table-wrap tbody tr[data-fleet-harness]')).toHaveLength(9);
    expect(document.getElementById('btn-fleet-reject')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('fleet-view-readonly'));
    expect(screen.getByTestId('g09-fleet')).toBeInTheDocument();
    expect(document.getElementById('fleet-table-wrap')).not.toBeNull();
    expect(document.getElementById('btn-fleet-approve')).toBeNull();
  });

  it('denied and unavailable states cannot be bypassed through the Control view', () => {
    for (const readState of ['denied', 'unavailable'] as const) {
      window.history.replaceState({}, '', `/engine/fleet?readState=${readState}`);
      const result = renderFleet();
      expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', readState);
      expect(screen.queryByTestId('fleet-view-baseline')).toBeNull();
      expect(document.getElementById('fleet-table-wrap')).toBeNull();
      expect(document.getElementById('fleet-inspector')).toBeNull();
      for (const id of ['btn-fleet-approve', 'btn-fleet-reject', 'btn-fleet-pause', 'btn-fleet-dispatch']) {
        expect(document.getElementById(id)).toBeNull();
      }
      expect(screen.queryByRole('button', { name: 'Control view' })).toBeNull();
      result.unmount();
    }
  });

  it('hides control rows and actions when an allowed Fleet view transitions to denied or unavailable', () => {
    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <EngineProvider>
          <StationProvider>
            <EngineFleetView readState={readState} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    expect(document.getElementById('fleet-table-wrap')).not.toHaveAttribute('hidden');
    expect(document.getElementById('btn-fleet-approve')).toBeInTheDocument();
    result.rerender(view('denied'));
    expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', 'denied');
    expect(document.getElementById('fleet-table-wrap')).toBeNull();
    expect(document.getElementById('btn-fleet-approve')).toBeNull();
    result.rerender(view('unavailable'));
    expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', 'unavailable');
    expect(document.getElementById('fleet-table-wrap')).toBeNull();
    expect(document.getElementById('btn-fleet-approve')).toBeNull();
  });

  it('drops the unimplemented Back focus claim and exposes an accessible Gate label', () => {
    renderFleet();
    fireEvent.click(screen.getByTestId('g09-row-01'));
    const inspector = screen.getByTestId('g09-inspector');
    expect(inspector).not.toHaveTextContent(/Selection kept|Back returns focus/);
    expect(screen.getByTestId('g09-row-01')).toHaveAccessibleName(/Gate:\s*Clear/);
    expect(screen.getByRole('button', { name: /Gate:\s*Needs approval/ })).toBe(
      screen.getByTestId('g09-row-03'),
    );
  });

  it('hygiene: no override flags, raw colours, unsafe DOM sinks or external URLs in G09 files', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fleet');
    for (const file of ['G09FleetRoster.module.css', 'G09FleetRoster.tsx']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsx = readFileSync(join(dir, 'G09FleetRoster.tsx'), 'utf8');
    expect(tsx).not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(tsx).not.toMatch(/data-sim-action|applyHarnessAction/);
  });
});
