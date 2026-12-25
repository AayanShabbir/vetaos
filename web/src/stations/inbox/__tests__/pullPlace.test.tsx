import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerActions } from '../../../actions/namedActions';
import { GitHubDeck } from '../../engine/github/GitHubDeck';
import { GITHUB_SAMPLE } from '../../engine/github/githubSample';
import { pullPick } from '../../engine/github/pullStatus';
import { pullPlace } from '../asks';
import { useGo } from '../useGo';

const station = { openPlace: vi.fn(), openAthena: vi.fn() };
vi.mock('../../../shell/useStation', () => ({ useStation: () => station }));
vi.mock('../../../data/engineStore', () => ({
  useEngine: () => ({ jumpToPipelineWorkspace: vi.fn() }),
}));
const github = vi.hoisted(() => ({ view: {} as object }));
vi.mock('../../engine/github/useGitHub', () => ({ useGitHub: () => github.view }));

const [first] = GITHUB_SAMPLE.pulls;
const twin = (repo: string) => ({ ...first!, repo, number: 7, title: `Change in ${repo}` });

beforeEach(() => {
  vi.useFakeTimers();
  pullPick.key = '';
  github.view = {
    source: 'live',
    fetchedAt: new Date().toISOString(),
    pulls: [twin('one/A'), twin('two/B')],
    commitsPerDay: [],
    bridge: null,
    refresh: vi.fn(),
  };
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it.each(['one/A', 'two/B'])('opens #7 of %s, although both repositories have one', (repo) => {
  const { result } = renderHook(useGo);
  result.current(pullPlace({ repo, number: 7 }));
  expect(station.openPlace).toHaveBeenCalledWith('/engine/github');
  render(<GitHubDeck />);
  act(() => void vi.advanceTimersByTime(500));
  expect(pullPick.key).toBe(`${repo}#7`);
  const lane = screen.getByTestId('pull-pick-7');
  expect(lane).toHaveFocus();
  expect(lane).toHaveTextContent(`Change in ${repo}`);
});

it('picks no namesake while GitHub does not list the one that was meant', () => {
  const { result } = renderHook(useGo);
  const lane = document.createElement('button');
  lane.dataset.testid = 'pull-pick-7';
  lane.setAttribute('aria-pressed', 'true');
  const press = vi.fn();
  lane.addEventListener('click', press);
  document.body.append(lane);
  let listed = false;
  const off = registerActions([
    {
      name: 'github.pick',
      label: () => 'Open',
      blocked: (arg) => (listed && arg === 'pull two/B#7' ? null : 'It is not on this screen.'),
      run: vi.fn(),
    },
  ]);
  result.current(pullPlace({ repo: 'two/B', number: 7 }));
  act(() => void vi.advanceTimersByTime(1000));
  expect(press).not.toHaveBeenCalled();
  listed = true;
  act(() => void vi.advanceTimersByTime(500));
  expect(press).toHaveBeenCalledOnce();
  off();
});
