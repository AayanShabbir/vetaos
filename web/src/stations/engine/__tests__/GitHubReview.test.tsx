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

  const bridge = (pulls = GITHUB_SAMPLE.pulls): GitHubBridge => ({
    read: () => Promise.resolve({ state: 'live', fetchedAt: new Date().toISOString(), ...GITHUB_SAMPLE, pulls }),
    approve: vi.fn().mockResolvedValue({ ok: true }),
    merge: vi.fn().mockResolvedValue({ ok: true }),
  });

  it('sends the commit it showed, once', async () => {
    const github = bridge();
    host.vetaosDesktop = { github };
    render(<PullReview />);
    fireEvent.click(await screen.findByTestId('pull-pick-39'));
    fireEvent.click(screen.getByTestId('pull-merge'));
    expect(github.merge).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 39, headSha: 'sample39' });
    expect(await screen.findByText('#39 merged.')).toBeInTheDocument();
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('shows the app reason as given', async () => {
    const github = bridge();
    github.merge = vi.fn().mockResolvedValue({ ok: false, reason: 'Cancelled.' });
    host.vetaosDesktop = { github };
    render(<PullReview />);
    fireEvent.click(await screen.findByTestId('pull-pick-39'));
    fireEvent.click(screen.getByTestId('pull-merge'));
    expect(await screen.findByText('Cancelled.')).toBeInTheDocument();
    expect(screen.getByTestId('pull-merge')).toBeEnabled();
  });

  it('keeps merge off while a check runs, and approve off on an own pull', async () => {
    const own = { ...GITHUB_SAMPLE.pulls[0]!, canApprove: false, approveReason: 'This is your own pull request.' };
    host.vetaosDesktop = { github: bridge([own]) };
    render(<PullReview />);
    expect(await screen.findByText(/This is your own pull request\./)).toBeInTheDocument();
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
    expect(screen.getByTestId('pull-approve')).toBeDisabled();
  });

  it('keeps two repositories apart', async () => {
    const twin = { ...GITHUB_SAMPLE.pulls[0]!, repo: 'example/other', headSha: 'other41' };
    const github = bridge([GITHUB_SAMPLE.pulls[0]!, twin]);
    host.vetaosDesktop = { github };
    render(<PullReview />);
    fireEvent.click(await screen.findByRole('button', { name: 'other' }));
    fireEvent.click(screen.getByTestId('pull-approve'));
    expect(github.approve).toHaveBeenCalledWith({ repo: 'example/other', number: 41, headSha: 'other41' });
  });

  it('shows merged pulls when none is open, and keeps the worst state of a repeated check', async () => {
    const merged = {
      ...GITHUB_SAMPLE.pulls[2]!,
      state: 'merged' as const,
      behind: null,
      checks: [
        { name: 'unit', state: 'fail' as const },
        { name: 'unit', state: 'pass' as const },
      ],
    };
    host.vetaosDesktop = { github: bridge([merged]) };
    render(<PullReview />);
    expect(await screen.findByText('None open · recent')).toBeInTheDocument();
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'unit fail' })).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).toBeNull();
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('gives each file an area in proportion to its change', () => {
    const tiles = treemap([50, 30, 15, 5], (n) => n);
    for (const tile of tiles) expect((tile.w * tile.h) / 100).toBeCloseTo(tile.item);
  });
});
