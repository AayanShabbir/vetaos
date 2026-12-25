import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import { ENGINE_ROUTE_MAP, ENGINE_TAB_LABELS, ENGINE_TAB_ORDER } from '../../../data/shell';
import { LedgerProvider } from '../../../ledger/ledgerStore';
import { SIDEBAR_GROUPS } from '../../../shell/EngineSidebar';
import { StationProvider } from '../../../shell/useStation';
import { EngineStreamView } from './EngineStreamView';
import { FAILED } from './lines';
import { createStreamStore } from './streamStore';

const LINES = 100_000;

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
    expect(screen.getByTestId('stream-matches')).toHaveTextContent('Lines not known');
    expect(screen.getByTestId('stream-hero')).toHaveTextContent(/not known\s*running/);
    expect(screen.getByTestId('stream-screen').textContent).not.toMatch(/\b0 (lines|runs|running|failed)/);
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

describe('the Engine tabs', () => {
  it('has every tab once in the sidebar, with a route and a name, and keeps the first seven keys', () => {
    expect(SIDEBAR_GROUPS.flatMap((group) => group.tabs).sort()).toEqual([...ENGINE_TAB_ORDER].sort());
    expect(ENGINE_TAB_ORDER.slice(0, 7)).toEqual(['overview', 'plan', 'pipelines', 'approval', 'orbital', 'fleet', 'system']);
    expect(ENGINE_ROUTE_MAP).toMatchObject({ orbital: '/engine/map', stream: '/engine/stream', github: '/engine/github' });
    expect(ENGINE_TAB_LABELS).toMatchObject({ orbital: 'Topology', stream: 'Stream', github: 'GitHub' });
  });
});
