import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import { ENGINE_ROUTE_MAP, ENGINE_TAB_LABELS, ENGINE_TAB_ORDER } from '../../../data/shell';
import { LedgerProvider } from '../../../ledger/ledgerStore';
import type { LedgerTransport } from '../../../ledger/ledgerReader';
import { useClock } from '../../../shell/EngineChrome';
import { SIDEBAR_GROUPS } from '../../../shell/EngineSidebar';
import { resolveStationFromLocation, StationProvider } from '../../../shell/useStation';
import { EngineStreamView } from './EngineStreamView';
import { FAILED } from './lines';
import { createStreamStore } from './streamStore';

const LINES = 100_000;
const RUNS = [{ run_id: 'a', command_id: 'build', state: 'running' as const, started_at: '2026-01-01T09:30:00Z', ended_at: null, receipt_ref: null }];

async function open(sampleLines = 12_000) {
  const store = createStreamStore({ sampleLines });
  render(
    <MemoryRouter initialEntries={['/engine/map']}>
      <LedgerProvider>
        <StationProvider>
          <EngineStreamView store={store} />
        </StationProvider>
      </LedgerProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(store.get().loading).toBe(false), { timeout: 15_000 });
  return store;
}

const rows = () => within(screen.getByTestId('stream-lines')).queryAllByRole('option');

describe('Engine > Stream', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('has 100,000 lines and draws only the ones in view', async () => {
    const store = await open(LINES);
    expect(store.get().count).toBeGreaterThanOrEqual(LINES);
    expect(rows().length).toBeGreaterThan(10);
    expect(rows().length).toBeLessThan(60);
  }, 20_000);

  it('goes to the first failure with f and to the next with F', async () => {
    const store = await open();
    const failures = store.get().lines.flatMap((line, place) => (line.kind === FAILED ? [place] : []));
    fireEvent.keyDown(window, { key: 'f' });
    expect(store.get().chosen).toEqual({ from: failures[0], to: failures[0] });
    expect(document.getElementById(`stream-line-${failures[0]}`)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('stream-line')).toHaveTextContent(store.get().lines[failures[0]!]!.text);
    fireEvent.keyDown(window, { key: 'F' });
    expect(store.get().chosen?.to).toBe(failures[1]);
  });

  it('pauses with p, says how many lines it keeps, and leaves the keys alone while typing', async () => {
    const store = await open();
    const search = screen.getByTestId('stream-search');
    fireEvent.keyDown(search, { key: 'p' });
    expect(store.get().pausedAt).toBeNull();
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.getByTestId('stream-pause')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('stream-held')).toHaveTextContent(/Paused at .* new lines? kept/);
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.queryByTestId('stream-held')).toBeNull();
  });

  it('filters by text, tool, run and type by name, and clears', async () => {
    const store = await open();
    fireEvent.change(screen.getByTestId('stream-search'), { target: { value: 'LEDGER' } });
    const { hits, lines } = store.get();
    expect(hits.length).toBeGreaterThan(0);
    expect([...hits].every((place) => lines[place]!.text.toLowerCase().includes('ledger'))).toBe(true);
    expect(rows()[0]!.querySelector('mark')).toHaveTextContent(/^ledger$/i);
    act(() => {
      expect(pressAction('stream.tool', 'run_tests')).toEqual({ ok: true });
      expect(pressAction('stream.run', 'run-101')).toEqual({ ok: true });
      expect(pressAction('stream.kind', 'output')).toEqual({ ok: true });
    });
    const { question } = store.get();
    expect([question.tools?.size, question.runs?.size, question.kinds?.size]).toEqual([1, 1, 1]);
    expect(pressAction('stream.tool', 'nothing')).toEqual({ ok: false, reason: 'There is no such tool' });
    fireEvent.keyDown(screen.getByTestId('stream-search'), { key: 'Escape' });
    expect(store.get().question.text).toBe('');
    fireEvent.click(screen.getByTestId('stream-clear'));
    expect(store.get().hits).toHaveLength(store.get().until);
  });

  it('copies the chosen lines', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const store = await open();
    const [first, , third] = rows();
    fireEvent.click(first!);
    fireEvent.click(third!, { shiftKey: true });
    fireEvent.click(screen.getByTestId('stream-copy'));
    const { chosen, lines } = store.get();
    const text = (writeText.mock.calls as unknown as string[][])[0]![0]!;
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toContain(lines[chosen!.from]!.text);
    expect(await screen.findByText('Copied 3 lines')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('moves through the lines with the keys and stops following', async () => {
    const store = await open();
    const list = screen.getByTestId('stream-lines');
    fireEvent.keyDown(list, { key: 'Home' });
    expect(store.get().chosen?.to).toBe(0);
    expect(store.get().follow).toBe(false);
    fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
    expect(store.get().chosen).toEqual({ from: 0, to: 1 });
    fireEvent.click(screen.getByTestId('stream-newest'));
    expect(store.get()).toMatchObject({ follow: true, chosen: null });
  });

  it('marks the sample, and shows an unread ledger as unknown and never as 0', async () => {
    await open();
    for (const id of ['stream-hero', 'stream-log', 'stream-failures']) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-state', 'sample');
    }
    act(() => {
      pressAction('stream.feed', 'ledger');
    });
    await waitFor(() => expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'unknown'));
    await waitFor(() => expect(screen.getByTestId('stream-hero')).toHaveTextContent('No lines are known'));
    expect(screen.getByText('Lines not known')).toBeInTheDocument();
    expect(screen.getByTestId('stream-hero')).toHaveTextContent('The Engine ledger is not read yet.');
    // One panel with one reason, and no number at all.
    expect(screen.queryByTestId('stream-log')).toBeNull();
    expect(screen.getByTestId('stream-screen').textContent).not.toMatch(/\b0\b/);
    act(() => void pressAction('stream.feed', 'sample'));
    expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'sample');
  });

  it('says that the lines are being read, and never 0 lines, before they are there', async () => {
    const store = createStreamStore({ sampleLines: 12_000 });
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <StationProvider>
          <EngineStreamView store={store} />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(store.get().loading).toBe(true);
    expect(screen.getByTestId('stream-matches')).toHaveTextContent('Reading the lines');
    expect(document.body.textContent).not.toMatch(/\b0 (lines|runs|running|failures)/);
    expect(screen.queryByText('No line here failed')).toBeNull();
    act(() => store.readLedger('live', { state: 'live', source: 'engine_ledger', fetched_at: '2026-01-01T10:00:00Z', runs: RUNS }));
    expect(store.get()).toMatchObject({ feed: 'ledger', loading: true });
    expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'unknown');
    expect(document.body.textContent).not.toMatch(/\b0 (lines|runs|running|failures)/);
    await waitFor(() => expect(store.get().loading).toBe(false));
  });

  it('keeps the age of the read that a pause holds, and does not call it live when a newer one came', async () => {
    let fetched = Date.now() - 1000;
    const transport: LedgerTransport = () =>
      Promise.resolve({
        status: 200,
        body: JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: new Date(fetched).toISOString().replace(/\.\d+/, ''), runs: RUNS }),
      });
    const store = createStreamStore({ sampleLines: 1000 });
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <LedgerProvider transport={transport}>
          <StationProvider>
            <EngineStreamView store={store} />
          </StationProvider>
        </LedgerProvider>
      </MemoryRouter>,
    );
    act(() => void pressAction('stream.readAgain'));
    await waitFor(() => expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'live'));
    // The ledger does not say whether a run waits for the owner, so that is not 0.
    expect(screen.getByTestId('stream-hero')).toHaveTextContent(/◆\s*not known.*wait for you/);
    fireEvent.keyDown(window, { key: 'p' });
    const { read } = store.get();
    fetched += 1000;
    act(() => void pressAction('stream.readAgain'));
    await waitFor(() => expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'stale'));
    expect(store.get().read).toBe(read);
    fireEvent.keyDown(window, { key: 'p' });
    await waitFor(() => expect(screen.getByTestId('stream-hero')).toHaveAttribute('data-state', 'live'));
  });

  it('puts red on an open failure only, and says the difference in shape and words', async () => {
    const store = await open();
    const { failures, open: still } = store.get();
    const past = failures.filter((place) => !still.has(place));
    expect(past.length).toBeGreaterThan(0);
    const list = within(screen.getByTestId('stream-failures')).getAllByRole('button');
    const words = list.map((button) => [button.hasAttribute('data-open'), button.textContent!.includes('△'), button.textContent!.endsWith('got past')]);
    expect(words).toEqual(failures.map((_, place) => (place < still.size ? [true, false, false] : [false, true, true])));
    act(() => store.goTo(past[0]!));
    expect(document.getElementById(`stream-line-${past[0]}`)).toHaveAttribute('data-past');
  });

  it('does not run a copy that has nothing to copy, also not with the keys', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const store = await open();
    fireEvent.click(rows()[0]!);
    const { get } = store;
    // Even if a choice outlives its line, the action itself says no.
    store.get = () => ({ ...get(), hits: new Uint32Array() });
    fireEvent.keyDown(screen.getByTestId('stream-lines'), { key: 'c', ctrlKey: true });
    expect(writeText).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('has a named action for every button', async () => {
    await open();
    const named = listActions();
    for (const button of within(screen.getByTestId('stream-screen')).getAllByRole('button')) {
      const name = button.getAttribute('data-action');
      if (name) expect(named).toContain(name);
      else expect(button.closest('[role="group"]')).not.toBeNull();
    }
  });
});

describe('the clock of the Engine frame', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('has no timer while the page is hidden or nothing needs it, and is right again at once', () => {
    vi.useFakeTimers();
    const { result, rerender, unmount } = renderHook(({ on }) => useClock(on), { initialProps: { on: true } });
    expect(vi.getTimerCount()).toBe(1);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current.getTime()).toBe(Date.now());
    rerender({ on: false });
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    rerender({ on: true });
    expect(result.current.getTime()).toBe(Date.now());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the Engine tabs', () => {
  it('opens every tab at its own address', () => {
    for (const tab of ENGINE_TAB_ORDER) {
      expect(resolveStationFromLocation(ENGINE_ROUTE_MAP[tab], '', '')).toMatchObject({ domain: 'engine', engineTab: tab });
    }
  });

  it('has every tab once in the sidebar, with a route and a name, and keeps the first seven keys', () => {
    expect(SIDEBAR_GROUPS.flatMap((group) => group.tabs).sort()).toEqual([...ENGINE_TAB_ORDER].sort());
    expect(ENGINE_TAB_ORDER.slice(0, 7)).toEqual(['overview', 'plan', 'pipelines', 'approval', 'orbital', 'fleet', 'system']);
    expect(ENGINE_ROUTE_MAP).toMatchObject({ orbital: '/engine/map', stream: '/engine/stream', github: '/engine/github' });
    expect(ENGINE_TAB_LABELS).toMatchObject({ orbital: 'Topology', stream: 'Stream', github: 'GitHub' });
  });
});
