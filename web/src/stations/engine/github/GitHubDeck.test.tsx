import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import FIXTURE from './deckJson.test.fixture.json';
import type { GitHubBridge, GitHubRead } from './githubContract';
import { PageHeading } from '../../../components/kit/kit';
import { FRESH_MS, useOld } from './freshness';
import { GitHubDeck } from './GitHubDeck';
import { GitHubPanel } from './GitHubPanel';
import { GITHUB_SAMPLE } from './githubSample';
import { HOLD_MS } from './HoldBtn';
import { fromDeckJson } from './deckJson';
import { pullPick } from './pullStatus';
import { YearPanel } from './YearPanel';

const host = window as unknown as { vetaosDesktop?: { github?: GitHubBridge } };

const bridge = (read: Partial<GitHubRead> = {}): GitHubBridge => ({
  read: vi.fn().mockResolvedValue({ state: 'live', fetchedAt: new Date().toISOString(), ...GITHUB_SAMPLE, ...read }),
  approve: vi.fn().mockResolvedValue({ ok: true }),
  merge: vi.fn().mockResolvedValue({ ok: true }),
});

/** The deck of the tests as if it was printed a moment ago. */
const printed = (at = new Date().toISOString()) => {
  const deck = structuredClone(FIXTURE) as unknown as Record<string, { source?: { state: string; as_of: string | null } }>;
  for (const part of Object.values(deck)) if (part?.source?.as_of) part.source.as_of = at;
  return deck;
};

const state = (name: string) => screen.getByRole('region', { name }).getAttribute('data-state');
const detail = () => within(screen.getByTestId('github-detail'));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete host.vetaosDesktop;
  pullPick.key = '';
});

describe('GitHub deck', () => {
  it('says SAMPLE on every panel without a desktop app, and can change nothing', () => {
    render(<GitHubDeck />);
    expect(state('On the way to main')).toBe('sample');
    expect(state('Pull request')).toBe('sample');
    for (const tab of ['issues', 'year', 'commits', 'actions']) {
      fireEvent.click(screen.getByTestId(`github-tab-${tab}`));
      const last = screen.getAllByRole('region').at(-1)!;
      expect(last).toHaveAttribute('data-state', 'sample');
    }
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
    expect(screen.getByTestId('pull-approve')).toBeDisabled();
    expect(pressAction('github.merge', 'example/vetaos#39')).toEqual({ ok: false, reason: 'Needs the desktop app.' });
  });

  it('draws every panel in any width, also one with no room for the names', () => {
    for (const width of [1, 90, 150, 400]) {
      const spy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      render(<GitHubDeck />);
      for (const tab of ['issues', 'year', 'commits', 'actions']) {
        fireEvent.click(screen.getByTestId(`github-tab-${tab}`));
        expect(screen.getAllByRole('region').at(-1)).toHaveAttribute('data-state', 'sample');
      }
      cleanup();
      spy.mockRestore();
    }
  });

  it('opens on a pull request that can merge, and says so in words', () => {
    render(<GitHubDeck />);
    const lane = screen.getByTestId('pull-pick-39');
    expect(lane).toHaveAttribute('aria-pressed', 'true');
    expect(lane).toHaveAccessibleName(/can merge/);
    expect(screen.getByTestId('pull-pick-42')).toHaveAccessibleName(/lint failed/);
    expect(screen.getByTestId('pull-pick-45')).toHaveAccessibleName(/checks not known/);
  });

  it('shows what the desktop app does not send as UNKNOWN with the reason, never as sample or 0', async () => {
    host.vetaosDesktop = { github: bridge() };
    render(<GitHubDeck />);
    await screen.findByTestId('pull-pick-39');
    expect(state('On the way to main')).toBe('live');
    // The days of the last two weeks are known, so that panel is the one that is open.
    expect(state('A year of commits')).toBe('live');
    expect(screen.getByRole('region', { name: 'A year of commits' })).toHaveTextContent('the desktop app sends the last 14 days only');
    fireEvent.click(screen.getByTestId('github-tab-issues'));
    expect(state('Issues')).toBe('unknown');
    expect(screen.getAllByText('the desktop app does not send this yet').length).toBeGreaterThan(0);
    expect(screen.getByText('Calls left this hour: not known')).toBeInTheDocument();
  });

  it('shows the reason and no old pull request when the sign-in is refused', async () => {
    host.vetaosDesktop = { github: { ...bridge(), read: () => Promise.resolve({ state: 'denied', reason: 'Sign in with gh first.' }) } };
    render(<GitHubDeck />);
    expect((await screen.findAllByText('Sign in with gh first.')).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('pull-pick-39')).toBeNull();
    expect(state('On the way to main')).toBe('unknown');
    expect(screen.getByText('No pull request is shown.')).toBeInTheDocument();
  });

  it('marks a kept copy as STALE', async () => {
    host.vetaosDesktop = { github: bridge({ state: 'cached' } as Partial<GitHubRead>) };
    render(<GitHubDeck />);
    await screen.findByTestId('pull-pick-39');
    expect(state('On the way to main')).toBe('stale');
  });

  it('fills the rest from the deck JSON, and lets nobody act on what the desktop app did not send', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    render(<GitHubDeck json={printed()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'n' }));
    expect(screen.getByTestId('pull-pick-12')).toHaveAttribute('aria-pressed', 'true');
    expect(state('Actions')).toBe('live');
    expect(pressAction('github.merge', 'o/n#12')).toEqual({ ok: false, reason: 'The desktop app did not send this pull request.' });
    expect(github.merge).not.toHaveBeenCalled();
  });

  it('merges only after the whole hold, once, with the commit it showed', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    render(<GitHubDeck />);
    const button = await screen.findByTestId('pull-merge');
    vi.useFakeTimers();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS - 50));
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(github.merge).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Not sent.');

    fireEvent.pointerDown(button, { button: 0 });
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)));
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    expect(github.merge).toHaveBeenCalledTimes(1);
    expect(github.merge).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 39, headSha: 'sample39' });
    expect(screen.getByRole('status')).toHaveTextContent('#39 merged.');
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('holds with the keyboard too, and a key that repeats does not start again', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    render(<GitHubDeck />);
    const button = await screen.findByTestId('pull-merge');
    vi.useFakeTimers();
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.keyUp(button, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(github.merge).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: ' ' });
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS - 100)));
    fireEvent.keyDown(button, { key: ' ', repeat: true });
    expect(github.merge).not.toHaveBeenCalled();
    // The end of the first press, not 900 ms after the repeat.
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(github.merge).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)));
    expect(github.merge).toHaveBeenCalledTimes(1);
  });

  it('never takes a mouse click for a press without its hold', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    render(<GitHubDeck />);
    fireEvent.click(await screen.findByTestId('pull-merge'), { detail: 1 });
    expect(github.merge).not.toHaveBeenCalled();
  });

  it('ends the hold when another commit comes in under the finger', async () => {
    const github = bridge();
    const pulls = GITHUB_SAMPLE.pulls.map((pull) => ({ ...pull, headSha: `new${pull.number}` }));
    host.vetaosDesktop = { github };
    render(<GitHubDeck />);
    const button = await screen.findByTestId('pull-merge');
    vi.mocked(github.read).mockResolvedValue({ state: 'live', fetchedAt: new Date().toISOString(), ...GITHUB_SAMPLE, pulls });
    vi.useFakeTimers();
    fireEvent.pointerDown(button, { button: 0 });
    await act(async () => void pressAction('github.refresh'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)));
    expect(github.merge).not.toHaveBeenCalled();
  });

  it('turns STALE when nobody reads again, and has no timer while the tab is hidden', async () => {
    vi.useFakeTimers();
    host.vetaosDesktop = { github: bridge() };
    render(<GitHubDeck json={printed()} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect([state('On the way to main'), state('Actions')]).toEqual(['live', 'live']);
    await act(async () => void (await vi.advanceTimersByTimeAsync(FRESH_MS)));
    expect([state('On the way to main'), state('Actions')]).toEqual(['stale', 'stale']);
    cleanup();

    // The same without a deck: then it is the reading of the desktop app itself that gets old.
    host.vetaosDesktop = { github: bridge() };
    render(<GitHubDeck />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(state('On the way to main')).toBe('live');
    await act(async () => void (await vi.advanceTimersByTimeAsync(FRESH_MS)));
    expect(state('On the way to main')).toBe('stale');
    cleanup();

    const readAt = new Date().toISOString();
    const { result, unmount } = renderHook(() => useOld([readAt]));
    expect(result.current).toBe('0');
    expect(vi.getTimerCount()).toBe(1);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(Date.now() + FRESH_MS);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('1');
    expect(vi.getTimerCount()).toBe(0);
    hidden.mockRestore();
    unmount();
  });

  it('gives one picture with every reason when nothing is known, not six empty frames', async () => {
    host.vetaosDesktop = { github: { ...bridge(), read: () => Promise.resolve({ state: 'denied', reason: 'Sign in with gh first.' }) } };
    render(<GitHubDeck />);
    await screen.findAllByText('Sign in with gh first.');
    expect(screen.getAllByRole('region').filter((panel) => panel.hasAttribute('data-state'))).toHaveLength(1);
    expect(within(screen.getByRole('list', { name: 'Not known' })).getAllByRole('listitem')).toHaveLength(6);
  });

  it('puts what is not known in one panel on a very wide window', async () => {
    const wide = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('matchMedia', wide);
    host.vetaosDesktop = { github: bridge() };
    render(<GitHubDeck />);
    await screen.findByTestId('pull-pick-39');
    expect(state('A year of commits')).toBe('live');
    expect(state('Not known')).toBe('unknown');
    expect(within(screen.getByRole('list', { name: 'Not known' })).getAllByRole('listitem').map((item) => item.querySelector('b')!.textContent)).toEqual(['Actions', 'Issues', 'Release line', 'Calls left']);
    expect(screen.queryByRole('region', { name: 'Issues' })).toBeNull();
    vi.unstubAllGlobals();
  });

  it('moves between the lanes with the arrows', () => {
    render(<GitHubDeck />);
    const lanes = within(screen.getByRole('group', { name: 'Open pull requests' })).getAllByRole('button');
    lanes[0]!.focus();
    fireEvent.keyDown(lanes[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(lanes[1]);
    fireEvent.keyDown(lanes[1]!, { key: 'ArrowUp' });
    fireEvent.keyDown(lanes[0]!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(lanes.at(-1));
  });

  it('opens an issue, a run and a commit beside the line, with buttons that say why they are off', () => {
    render(<GitHubDeck />);
    fireEvent.click(screen.getByTestId('github-tab-issues'));
    fireEvent.click(screen.getByTestId('issue-28'));
    expect(detail().getByText('41 days')).toBeInTheDocument();
    expect(detail().getByRole('button', { name: 'Make a plan task' })).toHaveAttribute('aria-disabled', 'true');
    expect(detail().getByText('The plan can only be read in this version.')).toBeInTheDocument();
    act(() => void pressAction('github.pick', 'run 8940'));
    expect(detail().getByText(/the map keeps its place/)).toBeInTheDocument();
    expect(detail().getByRole('button', { name: 'Run again' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByTestId('github-tab-commits'));
    fireEvent.click(screen.getByRole('button', { name: /Ask before stopping a run/ }));
    expect(detail().getByText('a person')).toBeInTheDocument();
    expect(detail().getByRole('button', { name: 'Open the diff' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('presses those buttons once something is behind them', () => {
    const links = { planTask: vi.fn(), runAgain: vi.fn(), openDiff: vi.fn() };
    render(<GitHubDeck {...links} />);
    expect(pressAction('github.planTask', 'example/vetaos#28')).toEqual({ ok: true });
    expect(links.planTask).toHaveBeenCalledWith(expect.objectContaining({ number: 28 }));
    expect(pressAction('github.runAgain', '8940')).toEqual({ ok: true });
    expect(links.runAgain).toHaveBeenCalledWith(expect.objectContaining({ id: 8940 }), 'example/vetaos');
    expect(pressAction('github.runAgain', '1')).toEqual({ ok: false, reason: 'This run is not on this screen.' });
    fireEvent.click(screen.getByTestId('github-tab-commits'));
    fireEvent.click(screen.getByRole('button', { name: /Ask before stopping a run/ }));
    fireEvent.click(detail().getByRole('button', { name: 'Open the diff' }));
    expect(links.openDiff).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ask before stopping a run' }), 'example/vetaos');
  });

  it('does not make up the attempt of a run that only the flaky list knows', () => {
    const deck = printed() as unknown as { actions: { flaky_tests: { failed_run_id: number }[] } };
    deck.actions.flaky_tests[0]!.failed_run_id = 7;
    const runAgain = vi.fn();
    render(<GitHubDeck json={deck} runAgain={runAgain} />);
    expect(pressAction('github.runAgain', '7')).toEqual({ ok: true });
    expect(runAgain).toHaveBeenCalledWith(expect.objectContaining({ id: 7, attempt: null }), 'o/n');
  });

  it('refuses a day that is not in the calendar', () => {
    render(<GitHubDeck />);
    fireEvent.click(screen.getByTestId('github-tab-commits'));
    act(() => expect(pressAction('github.day', '2026-13-40')).toEqual({ ok: false, reason: 'A day looks like 2026-12-24.' }));
    expect(screen.getByRole('list', { name: 'Commits not released' })).toBeInTheDocument();
  });

  it('filters the commits by the day that is pressed in the year', () => {
    render(<GitHubDeck />);
    fireEvent.click(screen.getByTestId('github-tab-year'));
    const field = screen.getByRole('slider', { name: 'Commits by day, cursor' });
    fireEvent.focus(field);
    fireEvent.keyDown(field, { key: 'End' });
    for (let i = 0; i < 9; i += 1) fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field).toHaveAttribute('aria-valuetext', expect.stringMatching(/^Mon 21 Dec 2026/));
    fireEvent.click(screen.getByTestId('github-tab-commits'));
    expect(screen.getByRole('button', { name: /Mon.* 21 Dec 2026 · clear/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Commits not released' })).getAllByRole('listitem')).toHaveLength(2);
    act(() => void pressAction('github.day', ''));
    expect(within(screen.getByRole('list', { name: 'Commits not released' })).getAllByRole('listitem')).toHaveLength(18);
  });

  it('names its actions while it is on the screen, and refuses what is not there', () => {
    const { unmount } = render(<GitHubDeck />);
    expect(listActions()).toEqual(expect.arrayContaining(['github.approve', 'github.merge', 'github.pick', 'github.refresh', 'github.view']));
    expect(pressAction('github.pick', 'issue example/vetaos#999')).toEqual({ ok: false, reason: 'It is not on this screen.' });
    expect(pressAction('github.view', 'nowhere')).toEqual({ ok: false, reason: 'There is no such panel.' });
    unmount();
    expect(listActions().filter((name) => name.startsWith('github.'))).toEqual([]);
  });

  it('opens over another screen and gives the focus back', () => {
    render(<GitHubPanel />);
    const opener = screen.getByTestId('github-open');
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'GitHub' })).toContainElement(screen.getByTestId('github-deck'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('github-deck')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves the actions of the screen below alone, and closes the small panel that has the same ones', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    const reread = vi.fn();
    render(
      <>
        <PageHeading title="Pipelines" sources={[{ id: 'ledger', name: 'Ledger', tone: 'ok', state: 'OK', reread }]} />
        <GitHubPanel />
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /#39/ }));
    await screen.findByTestId('pull-merge');
    fireEvent.click(screen.getByTestId('github-open'));
    expect(await screen.findAllByTestId('pull-merge')).toHaveLength(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    act(() => expect(pressAction('page.diagnostics')).toEqual({ ok: true }));
    expect(screen.getByTestId('diagnostics-button')).toHaveAttribute('aria-expanded', 'true');
    expect(pressAction('page.reread', 'ledger')).toEqual({ ok: true });
    expect(reread).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /#39/ }));
    await screen.findByTestId('pull-merge');
    await act(async () => void pressAction('github.merge', 'example/vetaos#39'));
    expect(github.merge).toHaveBeenCalledTimes(1);
  });

  it('tells no pull requests from none that could be read', async () => {
    host.vetaosDesktop = { github: bridge({ pulls: [] }) };
    render(<GitHubPanel />);
    expect(await screen.findByText('No pull requests.')).toBeInTheDocument();
    expect(state('GitHub')).toBe('live');
    cleanup();
    host.vetaosDesktop = { github: { ...bridge(), read: () => Promise.resolve({ state: 'denied', reason: 'Sign in with gh first.' }) } };
    render(<GitHubPanel />);
    expect((await screen.findAllByText('Sign in with gh first.')).length).toBeGreaterThan(0);
    expect(screen.getByText('No pull request is shown.')).toBeInTheDocument();
  });

  it('keeps the choice of a repository when only the sum of all is not known', () => {
    const deck = printed() as unknown as { commits: { days: unknown } };
    deck.commits.days = null;
    render(<GitHubDeck json={deck} />);
    fireEvent.click(screen.getByTestId('github-tab-year'));
    const year = within(screen.getByRole('region', { name: 'A year of commits' }));
    expect(year.getByText('The sum of all repositories is not known. Choose one repository.')).toBeInTheDocument();
    expect(year.queryByText(/In 0 days/)).toBeNull();
    fireEvent.click(within(year.getByRole('group', { name: 'Repository of the year' })).getByRole('button', { name: 'n' }));
    expect(year.getByRole('slider', { name: 'Commits by day, cursor' })).toBeInTheDocument();
    expect(year.getByText('In 4 days')).toBeInTheDocument();
    cleanup();
    // With no repository to choose it does not ask for one.
    render(<YearPanel data={{ days: null, byRepo: [] }} repo="all" who="total" day={null} />);
    expect(screen.queryByText(/Choose one repository/)).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('can show a repository that has only closed pull requests, or only issues', () => {
    const deck = printed() as unknown as Record<'pulls' | 'issues', { items: Record<string, unknown>[] }>;
    const [open, , merged] = deck.pulls.items;
    deck.pulls.items = [{ ...merged, repo: 'o/closed-only' }, { ...open, repo: 'o/open-only' }];
    deck.issues.items = [{ ...deck.issues.items[0], repo: 'o/issues-only', number: 77 }];
    expect(fromDeckJson(deck).pulls.data).toHaveLength(2);
    render(<GitHubDeck json={deck} />);
    const names = within(screen.getByRole('group', { name: 'Repository' })).getAllByRole('button').map((button) => button.textContent);
    // What is open comes first, and is what the screen opens on.
    expect(names[0]).toBe('open-only');
    expect(names).toEqual(expect.arrayContaining(['closed-only', 'issues-only']));
    act(() => expect(pressAction('github.repo', 'o/closed-only')).toEqual({ ok: true }));
    expect(screen.getByRole('group', { name: 'Recent pull requests' })).toBeInTheDocument();
    act(() => expect(pressAction('github.repo', 'o/issues-only')).toEqual({ ok: true }));
    fireEvent.click(screen.getByTestId('github-tab-issues'));
    expect(screen.getByTestId('issue-77')).toBeInTheDocument();
  });

  it('says none only of a repository that was read', () => {
    const deck = printed() as unknown as Record<'pulls' | 'issues', { items: Record<string, unknown>[]; repos: unknown[] }>;
    const source = printed().pulls!.source;
    const failed = { repo: 'o/failed', source: { state: 'unknown', as_of: null, reason: 'GitHub said no' } };
    deck.pulls.repos.push({ repo: 'o/quiet', source }, failed);
    deck.issues.items.push({ ...deck.issues.items[0], repo: 'o/quiet', number: 77 }, { ...deck.issues.items[0], repo: 'o/failed', number: 78 });
    deck.pulls.items.push({ ...deck.pulls.items[0], repo: 'o/no-issues-read' });
    render(<GitHubDeck json={deck} />);
    const hero = () => within(screen.getByRole('region', { name: 'On the way to main' }));
    act(() => void pressAction('github.repo', 'o/quiet'));
    expect(hero().getByText('No pull requests')).toBeInTheDocument();
    act(() => void pressAction('github.repo', 'o/failed'));
    expect(hero().queryByText('No pull requests')).toBeNull();
    expect(screen.getByText('Pull requests not known')).toBeInTheDocument();
    expect(detail().getByText('The pull requests of this repository were not read.')).toBeInTheDocument();
    act(() => void pressAction('github.repo', 'o/no-issues-read'));
    fireEvent.click(screen.getByTestId('github-tab-issues'));
    expect(screen.queryByText('No open issue.')).toBeNull();
    expect(screen.getByText('The issues of this repository were not read.')).toBeInTheDocument();
  });

  it('says the age of the release line when it is not the age of the pull requests', async () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const deck = printed(ago(10.5)) as unknown as { unreleased: { source: { state: string; as_of: string } } };
    deck.unreleased.source = { state: 'stale', as_of: ago(360.5) };
    host.vetaosDesktop = { github: bridge({ state: 'cached', fetchedAt: ago(10.5) } as Partial<GitHubRead>) };
    render(<GitHubDeck json={deck} />);
    await screen.findByTestId('pull-pick-39');
    const ages = () => [...screen.getByRole('region', { name: 'On the way to main' }).querySelectorAll('[data-part="truth"]')].map((truth) => truth.textContent);
    expect(ages()).toHaveLength(2);
    expect(ages()[0]).toMatch(/^STALE10m/);
    expect(ages()[1]).toMatch(/^STALE6h/);
    // A screen reader gets it too.
    expect(screen.getByRole('region', { name: 'On the way to main' }).querySelectorAll('[aria-hidden="true"] [data-part="truth"]')).toHaveLength(0);
    cleanup();
    delete host.vetaosDesktop;
    render(<GitHubDeck />);
    expect(ages()).toHaveLength(1);
  });

  it('takes the heading of the Engine in place of its own, with what it has to say', () => {
    render(<GitHubDeck />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    cleanup();
    render(<GitHubDeck heading={(props) => <PageHeading {...props} title={`Engine ${props.title}`} />} />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((one) => one.textContent)).toEqual(['Engine GitHub']);
    const heading = within(screen.getByTestId('page-heading'));
    expect(heading.getByText('Calls left', { selector: 'span *' })).toBeInTheDocument();
    act(() => expect(pressAction('page.diagnostics')).toEqual({ ok: true }));
    expect(heading.getByText('Release line')).toBeInTheDocument();
  });
});
