import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { EXAMPLE_REQUESTS } from '../../../stations/engine/approval/requestExample';
import { findRow } from '../usePerform';

/** A desktop bridge with test records, whose replies can be held back or refused. */
type Raw = Record<string, unknown>;
const summary = (id: string, state: string): Raw => {
  const { reason, checked, kind, repo, lead_harness, harnesses, max_runs } = EXAMPLE_REQUESTS[1]!;
  return { request_id: id, state, reason, checked, kind, goal: `Goal of ${id}`, repo, lead_harness, harnesses, runs_used: 1, max_runs };
};
const live = (body: Raw) => ({ state: 'live', fetched_at: new Date().toISOString(), ...body });
const row = (id: string, state = 'active') => ({
  ...summary(id, state),
  created_at: '2026-12-24T10:00:00Z',
  deadline_at: null,
  run_states: [],
});
const full = (id: string, state = 'active', run = 'failed') => {
  const { base_sha, paths, max_minutes, repair_rounds, patch_sha256, digest, usage, runs } = EXAMPLE_REQUESTS[1]!;
  return {
    ...summary(id, state),
    ...{ base_sha, paths, max_minutes, repair_rounds, patch_sha256, digest, usage },
    runs: [{ ...runs[0]!, run_id: `run-of-${id}`, state: run }],
  };
};

const list = vi.fn<(before: string | null) => Promise<unknown>>();
const readOne = vi.fn<(id: string) => Promise<unknown>>();
const none = async () => ({ state: 'unavailable' });

const palette = () => document.getElementById('command-palette')!;
const input = () => within(palette()).getByRole<HTMLInputElement>('combobox');
const say = () => document.getElementById('command-palette-say')!;
const notice = () => document.getElementById('command-notice')!;
const press = (key: string) => fireEvent.keyDown(input(), { key });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const key = (name: string) => fireEvent.keyDown(document.body, { key: name });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = (path = '/engine/plan') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  list.mockReset().mockImplementation(async () => live({ requests: [row('req-1'), row('req-2', 'draft')], next: null }));
  readOne.mockReset().mockImplementation(async (id) => live({ request: full(id) }));
  window.vetaosDesktop = {
    listWorkspaces: none,
    dispatch: {
      list, read: readOne, create: none, approve: none, stopBranch: none, stopRequest: none, stopAll: none,
      tools: none, usage: none, result: none, watch: () => new Promise(() => {}),
    },
  } as unknown as typeof window.vetaosDesktop;
});
afterEach(() => {
  vi.useRealTimers();
  delete window.vetaosDesktop;
});

describe('reading the Engine', () => {
  it('reads the runs of every listed request, four at a time', async () => {
    const ids = Array.from({ length: 27 }, (_, i) => `req-${i + 1}`);
    list.mockImplementation(async () => live({ requests: ids.map((id) => row(id)), next: null }));
    let now = 0;
    let most = 0;
    readOne.mockImplementation(async (id) => {
      most = Math.max(most, (now += 1));
      await new Promise((resolve) => setTimeout(resolve, 1));
      now -= 1;
      return live({ request: full(id) });
    });
    start('/life');
    key(':');
    type('runs failed');
    await waitFor(() => expect(say()).toHaveTextContent('list of 27 failed runs'));
    expect(most).toBe(4);
    expect(within(palette()).queryByText(/not be read|Still reading/)).toBeNull();
  });

  it('says it is still reading instead of that there is none', async () => {
    readOne.mockImplementation(() => new Promise(() => {}));
    start('/life');
    key(':');
    type('runs failed');
    await waitFor(() => expect(say()).toHaveTextContent('None yet. The list is still being read.'));
    expect(palette()).toHaveTextContent('Still reading the runs of 2 requests.');
  });

  it('takes the list away when access is refused halfway', async () => {
    readOne.mockImplementation(async (id) => (id === 'req-2' ? { state: 'denied' } : live({ request: full(id) })));
    start('/life');
    key(':');
    type('needs');
    await waitFor(() => expect(say()).toHaveTextContent('Not known: Access denied.'));
    expect(palette()).not.toHaveTextContent('Goal of');
  });

  it('stops calling the list live while the palette stays open', async () => {
    vi.useFakeTimers();
    start('/life');
    key(':');
    type('runs failed');
    await wait(10);
    expect(within(palette()).getByRole('group', { name: 'Failed runs' })).toHaveTextContent('LIVE');
    await wait(31_000);
    expect(within(palette()).getByRole('group', { name: 'Failed runs' })).toHaveTextContent('STALE');
  });

  it('keeps the chosen run when its list is read again in another order', async () => {
    let finish = () => {};
    readOne.mockImplementation(async (id) => {
      if (id === 'req-1') await new Promise<void>((resolve) => (finish = resolve));
      return live({ request: full(id) });
    });
    const ids = ['req-1', 'req-2', 'req-3', 'req-4', 'req-5', 'req-6'];
    list.mockImplementation(async () => live({ requests: ids.map((id) => row(id)), next: null }));
    start('/life');
    key(':');
    type('runs failed');
    await waitFor(() => expect(say()).toHaveTextContent('list of 5 failed runs'));
    press('Enter');
    expect(say()).toHaveTextContent('run-of-req-2 on');
    await act(async () => finish());
    await waitFor(() => expect(within(palette()).getAllByRole('option')).toHaveLength(6));
    expect(within(palette()).getAllByRole('option')[0]).toHaveTextContent('run-of-req-1');
    expect(say()).toHaveTextContent('run-of-req-2 on');
  });
});

describe('the run ledger', () => {
  it('is read once each time the palette opens, also when the last read failed or the screen changes', async () => {
    vi.useFakeTimers();
    const listRuns = vi.fn(none);
    window.vetaosDesktop = { ...window.vetaosDesktop!, listRuns };
    start();
    list.mockImplementation(async () => live({ requests: [row('req-1')], next: null }));
    key(':');
    await wait(10);
    expect(listRuns).toHaveBeenCalledTimes(1);
    list.mockImplementation(() => new Promise(() => {}));
    type('open req-1');
    press('Enter');
    await wait(500);
    expect(screen.getByTestId('g03-approval')).toBeInTheDocument();
    expect(palette()).toHaveAttribute('open');
    expect(listRuns).toHaveBeenCalledTimes(1);
    press('Escape');
    key(':');
    await wait(10);
    expect(listRuns).toHaveBeenCalledTimes(2);
  });
});

describe('opening', () => {
  /** Approval reads its own list: it gets no answer until this is called. */
  const holdApproval = () => {
    const held: (() => void)[] = [];
    let first = true;
    const answer = () => live({ requests: [row('req-1'), row('req-2', 'draft')], next: null });
    list.mockImplementation(() => {
      if (first) {
        first = false;
        return Promise.resolve(answer());
      }
      return new Promise((resolve) => held.push(() => resolve(answer())));
    });
    return () => act(async () => held.forEach((release) => release()));
  };
  const row1 = () => screen.queryByTestId('request-row-req-1');

  it('waits longer than one read may take', async () => {
    vi.useFakeTimers();
    const release = holdApproval();
    start();
    key(':');
    await wait(10);
    type('open req-1');
    press('Enter');
    await wait(6000);
    expect(say()).toHaveTextContent('Working on it.');
    await release();
    await wait(100);
    expect(row1()).toHaveFocus();
  });

  it('says how long it waited when the row does not come', async () => {
    vi.useFakeTimers();
    holdApproval();
    start();
    key(':');
    await wait(10);
    type('open req-1');
    press('Enter');
    await wait(1000);
    expect(say()).toHaveTextContent('Working on it.');
    // The clock went on while the page was too busy for its timers.
    vi.setSystemTime(Date.now() + 9000);
    await wait(100);
    expect(say()).toHaveTextContent('it has not shown req-1 after 10 seconds');
  });

  it.each([
    ['closed the palette', () => press('Escape')],
    ['typed another line', () => type('go life')],
  ])('does not take the focus later when the owner %s', async (_, goOn) => {
    vi.useFakeTimers();
    const release = holdApproval();
    start();
    key(':');
    await wait(10);
    type('open req-1');
    press('Enter');
    await wait(200);
    goOn();
    const focus = document.activeElement;
    const isOpen = palette().hasAttribute('open');
    await release();
    await wait(500);
    expect(row1()).toBeInTheDocument();
    expect(row1()).not.toHaveFocus();
    expect(document.activeElement).toBe(focus);
    expect(palette().hasAttribute('open')).toBe(isOpen);
  });

  it('jumps with n without waiting for the runs', async () => {
    readOne.mockImplementation(() => new Promise(() => {}));
    start('/life');
    key('n');
    await waitFor(() => expect(notice()).toHaveTextContent('Needs you, 1 of 1: “Goal of req-2”.'));
    expect(screen.getByTestId('request-row-req-2')).toHaveFocus();
    expect(readOne).not.toHaveBeenCalledWith('req-1');
  });

  it('leaves a palette alone that was opened while a jump was on its way', async () => {
    vi.useFakeTimers();
    const release = holdApproval();
    start();
    key('n');
    await wait(200);
    key(':');
    await release();
    await wait(500);
    expect(screen.getByTestId('request-row-req-2')).not.toHaveFocus();
    expect(palette()).toHaveAttribute('open');
    expect(input()).toHaveFocus();
    // It still says what it found, and the next n goes to the same one.
    list.mockImplementation(async () => live({ requests: [row('req-2', 'draft'), row('req-3', 'draft')], next: null }));
    expect(notice()).toHaveTextContent('Needs you, 1 of 1: “Goal of req-2”.');
    await wait(11_000);
    press('Escape');
    key('n');
    await wait(500);
    expect(notice()).toHaveTextContent('Needs you, 1 of 2: “Goal of req-2”.');
  });

  it('finds the row by its words when its test id has another name, never guesses, and skips a screen on its way out', () => {
    const thing = { row: 'request-row-x', rowText: 'Fix the clock' } as Parameters<typeof findRow>[0];
    const add = (text: string) => {
      const button = document.createElement('button');
      button.textContent = text;
      return document.body.appendChild(button);
    };
    const one = add('Fix the clock Running');
    expect(findRow(thing, false)).toBeNull();
    expect(findRow(thing, true)).toBe(one);
    const two = add('Fix the clock Done');
    expect(findRow(thing, true)).toBeNull();
    two.dataset.testid = 'request-row-x';
    expect(findRow(thing, false)).toBe(two);
    two.setAttribute('inert', '');
    expect(findRow(thing, false)).toBeNull();
    expect(findRow(thing, true)).toBe(one);
    one.remove();
    two.remove();
  });

  it('has a live region for results before there is a result', () => {
    start('/life');
    expect(notice()).toHaveAttribute('hidden');
    expect(notice().parentElement).toHaveAttribute('role', 'status');
    expect(notice().parentElement).not.toHaveAttribute('hidden');
  });
});
