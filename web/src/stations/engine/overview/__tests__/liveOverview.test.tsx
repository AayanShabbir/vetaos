import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../../App';
import { LedgerProvider } from '../../../../ledger/ledgerStore';
import { endedSince, HOUR, type DeckRun } from '../overviewRuns';
import { HalfHours } from '../parts/HalfHours';
import { OverviewRunStreamCard } from '../parts/OverviewRunStreamCard';
import { useMinute } from '../useMinute';
import { useOverviewRuns } from '../useOverviewRuns';

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const wideWindow = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('2400px'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }));
const panel = (title: RegExp) => screen.getByRole('heading', { level: 2, name: title }).closest('section')!;

function openLive(runs: unknown[], over: object = {}, bridge: object = {}) {
  window.vetaosDesktop = {
    listWorkspaces: async () => ({}),
    listRuns: async () => ({ state: 'live', source: 'engine_ledger', fetched_at: at(0), runs, ...over }),
    ...bridge,
  } as unknown as Window['vetaosDesktop'];
  render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}
const run = (id: string, state: string, start: number, end: number | null) => ({
  run_id: id,
  command_id: `cmd-${id}`,
  state,
  started_at: at(start),
  ended_at: end === null ? null : at(end),
  receipt_ref: null,
});

describe('the Overview on a live ledger', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete window.vetaosDesktop;
  });

  it('draws the runs it read, never the sample, and lights no lane that nobody chose', async () => {
    openLive([run('a', 'running', 10, null), run('b', 'failed', 40, 30)]);
    const fall = screen.getByTestId('overview-waterfall');
    await waitFor(() => expect(fall).toHaveTextContent('LIVE'));
    expect(screen.getAllByTestId(/^waterfall-run-/).map((bar) => bar.dataset.testid)).toEqual(['waterfall-run-a', 'waterfall-run-b']);
    expect(fall).not.toHaveTextContent('SAMPLE');
    expect(fall).toHaveTextContent('events a minute are not known');
    expect(fall.querySelectorAll('[title^="cmd-"][data-on]')).toHaveLength(0);
  });

  it('keeps the live rows under a tool filter and says why', async () => {
    openLive([run('a', 'running', 10, null)]);
    await screen.findByTestId('ledger-run-a');
    fireEvent.click(screen.getByTestId('hero-tool-codex'));
    expect(screen.getByTestId('ledger-run-a')).toBeInTheDocument();
    // Each panel that shows runs says it, not only the one at the bottom.
    for (const title of [/^Since you left/, /^Runs and tools/, /^Running/, /^Runs, the last/])
      expect(panel(title)).toHaveTextContent('Not filtered: the ledger does not name the tool of a run');
    expect(panel(/^Limits/)).not.toHaveTextContent('Not filtered');
  });

  it('answers from the runs on screen, never from the example tasks', async () => {
    wideWindow();
    openLive([run('a', 'running', 10, null)]);
    await screen.findByTestId('ledger-run-a');
    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Not known. 1 run is alive, and the ledger gives no budget for them.');
    expect(screen.getByTestId('ask-answer')).not.toHaveTextContent('Engineer: worker core');
    expect(panel(/^Ask Veta/)).toHaveTextContent('LIVE');
    fireEvent.click(screen.getByTestId('ask-needs'));
    expect(panel(/^Ask Veta/)).toHaveTextContent('SAMPLE');
  });

  it('counts a stopping run apart, in the panel as in the hero', async () => {
    openLive([run('a', 'running', 10, null), run('b', 'stopping', 10, null)]);
    await screen.findByTestId('ledger-run-b');
    expect(panel(/^Running/).querySelector('h2')).toHaveTextContent('Running · 1');
    expect(screen.getByTestId('ledger-run-b')).toHaveTextContent('stopping');
    // Amber is for what waits for the owner.
    expect(screen.getByTestId('ledger-run-b').closest('li')).toHaveAttribute('data-tone', 'run');
  });

  it('gives a cancelled, a stopping and a lost run a shape and a word of their own', async () => {
    openLive([run('a', 'cancelled', 40, 5), run('b', 'stopping', 40, null), run('c', 'unknown', 40, null), run('d', 'succeeded', 40, 5)]);
    await waitFor(() => expect(screen.getByTestId('overview-waterfall')).toHaveTextContent('LIVE'));
    for (const [id, word] of [['a', '× cancelled'], ['b', 'stopping'], ['c', '? not known']] as const) {
      const bar = screen.getByTestId(`waterfall-run-${id}`);
      expect(bar.querySelector('text')).toHaveTextContent(word);
      expect(bar.querySelector('[class*="open"]')).not.toBeNull();
      expect(bar.querySelector('[class*="plain"]')).toBeNull();
    }
    expect(screen.getByTestId('waterfall-run-d').querySelector('[class*="plain"]')).not.toBeNull();
  });

  it('ends an old read where it was read, and does not run its bars on to the present', async () => {
    openLive([run('a', 'running', 200, null)], { state: 'cached', fetched_at: at(180) });
    const fall = screen.getByTestId('overview-waterfall');
    await waitFor(() => expect(fall).toHaveTextContent('STALE'));
    expect(fall).toHaveTextContent('ends at the last read');
    expect(within(fall).queryByText('now')).toBeNull();
    expect(within(panel(/^Since you left/)).queryByText('now')).toBeNull();
    // 20 minutes old when it was read, not 200.
    expect(screen.getByTestId('ledger-run-a')).toHaveTextContent('for 20m');
  });

  it('says that older runs are missing when the read is full', async () => {
    openLive(Array.from({ length: 200 }, (_, i) => run(`r${i}`, 'succeeded', 30, 20)));
    await waitFor(() => expect(panel(/^Since you left/)).toHaveTextContent('Only the newest 200 runs are read; older ones are not counted'));
  });

  it('keeps that warning under a tool filter', async () => {
    openLive(Array.from({ length: 200 }, (_, i) => run(`r${i}`, 'succeeded', 30, 20)));
    await waitFor(() => expect(panel(/^Since you left/)).toHaveTextContent('Only the newest 200 runs'));
    fireEvent.click(screen.getByTestId('hero-tool-codex'));
    for (const title of [/^Since you left/, /^Runs and tools/, /^Running/, /^Runs, the last/])
      expect(panel(title)).toHaveTextContent(
        'Not filtered: the ledger does not name the tool of a run · Only the newest 200 runs are read; older ones are not counted',
      );
  });

  it('answers for an empty ledger from the ledger, with or without a filter', async () => {
    wideWindow();
    openLive([run('a', 'succeeded', 30, 20)]);
    await screen.findByTestId('ledger-run-a');
    fireEvent.click(screen.getByTestId('hero-tool-codex'));
    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('No run is alive in the ledger.');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: Running · engine ledger');
  });

  it('does not say that nothing runs while a run is lost', async () => {
    wideWindow();
    openLive([run('a', 'unknown', 30, null)]);
    await screen.findByTestId('ledger-run-a');
    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Not known. Nobody knows if the lost run in the ledger is still alive.');
  });

  it('says that an approval may be missing when GitHub was not read', async () => {
    openLive([], {}, { github: { read: async () => ({ state: 'denied', reason: 'Sign in to GitHub.' }) } });
    await waitFor(() => expect(panel(/^Needs you/)).toHaveTextContent('Pull requests not read, so an approval may be missing · Sign in to GitHub.'));
  });
});

describe('Ask Veta under a tool filter', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('answers about the alerts that are on screen', () => {
    wideWindow();
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('hero-tool-codex'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Nothing about Codex needs you. To look at: Codex summary is an old copy');
    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('No Codex task is running.');
  });
});

describe('the ledger, before and without a read', () => {
  afterEach(() => {
    cleanup();
    delete window.vetaosDesktop;
  });

  it('says Unprobed, not Checking, while nobody has asked for it', () => {
    window.vetaosDesktop = {} as Window['vetaosDesktop'];
    const { result } = renderHook(useOverviewRuns, { wrapper: LedgerProvider });
    expect(result.current.source).toMatchObject({ state: 'unknown', reason: 'Unprobed · no ledger read has run' });
  });

  it('gives the ledger card the reason of its state', async () => {
    let answer: (value: { status: number; body: string }) => void = () => undefined;
    render(
      <LedgerProvider transport={() => new Promise((resolve) => (answer = resolve))}>
        <OverviewRunStreamCard />
      </LedgerProvider>,
    );
    const reason = () => document.querySelector('[data-part="truth-reason"]');
    expect(reason()).toHaveTextContent('Unprobed · no ledger read has run');
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    expect(reason()).toHaveTextContent('Checking the engine ledger');
    await act(async () => answer({ status: 403, body: '' }));
    expect(reason()).toHaveTextContent('The engine ledger denied access');
  });
});

describe('the age on the ledger card', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('counts on after the read became an old copy', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12) });
    const body = JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: new Date().toISOString(), runs: [] });
    render(
      <LedgerProvider transport={async () => ({ status: 200, body })}>
        <OverviewRunStreamCard />
      </LedgerProvider>,
    );
    await act(async () => void fireEvent.click(screen.getByTestId('ledger-refresh')));
    const age = () => screen.getByTestId('ledger-as-of');
    expect(age()).toHaveTextContent('0s ago');
    await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)));
    expect(age()).toHaveTextContent('1m ago');
    await act(async () => void (await vi.advanceTimersByTimeAsync(2 * HOUR)));
    expect(age()).toHaveTextContent('2h ago');
  });
});

describe('a busy half hour', () => {
  afterEach(cleanup);

  it.each([[1, 100], [100, 1], [1, 1000], [0, 100]])('keeps %i done and %i broken runs inside the picture', (done, broke) => {
    const { container } = render(<HalfHours bins={[{ from: 0, done, broke }]} zone="UTC" edge="now" />);
    const [, top, low] = /^M[\d.]+ (-?[\d.]+)H[\d.]+v([\d.]+)/.exec(container.querySelector('g path')!.getAttribute('d')!)!;
    expect(Number(top)).toBeGreaterThanOrEqual(0.5);
    expect(Number(low)).toBeGreaterThan(0);
    expect(container.querySelectorAll('rect')).toHaveLength(done ? 1 : 0);
  });

  it.each([1, 11, 12, 23, 24, 200])('draws every bar with %i runs in it', (count) => {
    const now = 12 * HOUR;
    const one = (state: DeckRun['state'], n: number): DeckRun => ({ id: `${state}${n}`, title: '', tool: null, state, start: 0, end: now - 1 });
    const { bins } = endedSince([...Array.from({ length: count }, (_, n) => one('succeeded', n)), one('failed', 0)], now - 6 * HOUR, now, 12);
    const { container } = render(<HalfHours bins={bins} zone="UTC" edge="now" />);
    const bars = [...container.querySelectorAll('rect')];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(Number(bar.getAttribute('height'))).toBeGreaterThan(0);
      expect(Number(bar.getAttribute('y'))).toBeGreaterThanOrEqual(0);
    }
    const [, low] = /v(-?[\d.]+)/.exec(container.querySelector('g path')!.getAttribute('d')!)!;
    expect(Number(low)).toBeGreaterThan(0);
  });
});

describe('the clock of the screen', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('moves once a minute, stands still while the tab is hidden, and catches up', () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12, 0, 30) });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const see = (value: boolean) => {
      hidden.mockReturnValue(value);
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    };
    let drawn = 0;
    const { result, unmount } = renderHook(() => {
      drawn += 1;
      return useMinute(true);
    });
    const first = result.current;
    act(() => void vi.advanceTimersByTime(29_000));
    expect([result.current, drawn]).toEqual([first, 1]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toBe(first + 30_000);

    see(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(600_000);
    expect(result.current).toBe(first + 30_000);
    see(false);
    expect(result.current).toBe(first + 630_000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('has no timer at all where only the sample is shown', () => {
    vi.useFakeTimers();
    renderHook(() => useMinute(false)).unmount();
    renderHook(() => useMinute(false));
    expect(vi.getTimerCount()).toBe(0);
  });
});
