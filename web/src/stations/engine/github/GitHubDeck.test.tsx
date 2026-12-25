import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import FIXTURE from './deckJson.test.fixture.json';
import type { GitHubBridge, GitHubRead } from './githubContract';
import { GitHubDeck } from './GitHubDeck';
import { GitHubPanel } from './GitHubPanel';
import { GITHUB_SAMPLE } from './githubSample';
import { HOLD_MS } from './HoldBtn';
import { pullPick } from './pullStatus';

const host = window as unknown as { vetaosDesktop?: { github?: GitHubBridge } };

const bridge = (read: Partial<GitHubRead> = {}): GitHubBridge => ({
  read: vi.fn().mockResolvedValue({ state: 'live', fetchedAt: new Date().toISOString(), ...GITHUB_SAMPLE, ...read }),
  approve: vi.fn().mockResolvedValue({ ok: true }),
  merge: vi.fn().mockResolvedValue({ ok: true }),
});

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
    render(<GitHubDeck json={FIXTURE} />);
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
    fireEvent.keyDown(button, { key: ' ', repeat: true });
    await act(async () => void (await vi.advanceTimersByTimeAsync(HOLD_MS)));
    expect(github.merge).toHaveBeenCalledTimes(1);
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
});
