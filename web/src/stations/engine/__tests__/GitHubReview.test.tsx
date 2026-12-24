import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GitHubBridge } from '../github/githubContract';
import { GITHUB_SAMPLE } from '../github/githubSample';
import { PullReview } from '../github/PullReview';
import { treemap } from '../github/treemap';

const host = window as unknown as { vetaosDesktop?: { github?: GitHubBridge } };

describe('GitHub review', () => {
  afterEach(() => {
    cleanup();
    delete host.vetaosDesktop;
  });

  it('changes nothing on GitHub without the desktop app', () => {
    render(<PullReview />);
    expect(screen.getByTestId('pull-approve')).toBeDisabled();
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('merges only after the confirm step, naming the commit it showed', async () => {
    const merge = vi.fn().mockResolvedValue({ ok: true });
    host.vetaosDesktop = {
      github: {
        read: () => Promise.resolve({ state: 'live', fetchedAt: '2026-12-23T11:00:00Z', ...GITHUB_SAMPLE }),
        approve: vi.fn(),
        merge,
      },
    };
    render(<PullReview />);
    fireEvent.click(await screen.findByTestId('pull-pick-39'));
    fireEvent.click(screen.getByTestId('pull-merge'));
    expect(merge).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('pull-confirm'));
    expect(merge).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 39, headSha: 'sample39' });
    expect(await screen.findByText('#39 merged.')).toBeInTheDocument();
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('keeps two repositories apart and forgets a confirm when another is picked', async () => {
    const approve = vi.fn().mockResolvedValue({ ok: true });
    const twin = { ...GITHUB_SAMPLE.pulls[0]!, repo: 'example/other', headSha: 'other41' };
    host.vetaosDesktop = {
      github: {
        read: () =>
          Promise.resolve({
            state: 'live',
            fetchedAt: '2026-12-23T11:00:00Z',
            ...GITHUB_SAMPLE,
            pulls: [GITHUB_SAMPLE.pulls[0]!, twin],
          }),
        approve,
        merge: vi.fn(),
      },
    };
    render(<PullReview />);
    const [first, second] = await screen.findAllByTestId('pull-pick-41');
    fireEvent.click(screen.getByTestId('pull-approve'));
    fireEvent.click(second!);
    fireEvent.click(first!);
    expect(screen.queryByTestId('pull-confirm')).toBeNull();
    fireEvent.click(second!);
    fireEvent.click(screen.getByTestId('pull-approve'));
    fireEvent.click(screen.getByTestId('pull-confirm'));
    expect(approve).toHaveBeenCalledWith({ repo: 'example/other', number: 41, headSha: 'other41' });
  });

  it('keeps merge off while a check still runs', async () => {
    host.vetaosDesktop = {
      github: {
        read: () => Promise.resolve({ state: 'live', fetchedAt: '2026-12-23T11:00:00Z', ...GITHUB_SAMPLE }),
        approve: vi.fn(),
        merge: vi.fn(),
      },
    };
    render(<PullReview />);
    fireEvent.click(await screen.findByTestId('pull-pick-41'));
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
    expect(screen.getByTestId('pull-approve')).toBeEnabled();
  });

  it('gives each file an area in proportion to its change', () => {
    const tiles = treemap([50, 30, 15, 5], (n) => n);
    for (const tile of tiles) expect((tile.w * tile.h) / 100).toBeCloseTo(tile.item);
  });
});
