import type { GitHubData, Pull } from './githubContract';

/** Example pull requests for the screens; the tab heading marks them. */
const pull = (p: Partial<Pull> & Pick<Pull, 'number' | 'title' | 'branch' | 'checks' | 'files'>): Pull => ({
  repo: 'example/vetaos',
  base: 'main',
  headSha: `sample${p.number}`,
  state: 'open',
  review: 'none',
  mergeable: true,
  behind: 0,
  canApprove: true,
  updatedAt: '2026-12-23T11:00:00Z',
  ...p,
});

export const GITHUB_SAMPLE: GitHubData = {
  pulls: [
    pull({
      number: 41,
      title: 'Engine worker core: order tasks by dependency',
      branch: 'engine/worker-core',
      behind: 2,
      checks: [
        { name: 'types', state: 'pass' },
        { name: 'lint', state: 'pass' },
        { name: 'unit', state: 'pass' },
        { name: 'build', state: 'pass' },
        { name: 'e2e', state: 'running' },
      ],
      files: [
        { path: 'engine/sort.py', additions: 142, deletions: 31 },
        { path: 'engine/dispatch.py', additions: 64, deletions: 40 },
        { path: 'engine/pg.py', additions: 22, deletions: 6 },
        { path: 'engine/tests/test_sort.py', additions: 88, deletions: 4 },
        { path: 'engine/tests/test_dispatch.py', additions: 9, deletions: 27 },
        { path: 'docs/engine.md', additions: 18, deletions: 2 },
      ],
    }),
    pull({
      number: 42,
      title: 'Shell polish: align the dock and control bar',
      branch: 'web/shell-polish',
      state: 'draft',
      canApprove: false,
      approveReason: 'This pull request is still a draft.',
      checks: [
        { name: 'types', state: 'pass' },
        { name: 'lint', state: 'fail' },
        { name: 'unit', state: 'pass' },
        { name: 'build', state: 'skipped' },
        { name: 'e2e', state: 'skipped' },
      ],
      files: [
        { path: 'web/src/shell/Dock.tsx', additions: 36, deletions: 22 },
        { path: 'web/src/shell/Dock.module.css', additions: 51, deletions: 48 },
        { path: 'web/src/shell/ControlBar.tsx', additions: 14, deletions: 9 },
      ],
    }),
    pull({
      number: 39,
      title: 'Read the run ledger without blocking startup',
      branch: 'desktop/ledger-read',
      review: 'approved',
      checks: [
        { name: 'types', state: 'pass' },
        { name: 'lint', state: 'pass' },
        { name: 'unit', state: 'pass' },
        { name: 'build', state: 'pass' },
        { name: 'e2e', state: 'pass' },
      ],
      files: [
        { path: 'desktop/src/ledgerReadService.mjs', additions: 57, deletions: 33 },
        { path: 'desktop/test/ledger-read.test.mjs', additions: 40, deletions: 1 },
      ],
    }),
  ],
  commitsPerDay: [4, 7, 2, 0, 9, 12, 6, 3, 8, 11, 5, 1, 10, 7],
};

/**
 * Sample only: a year of daily commits for the Overview GitHub heatmap, aligned
 * to the 368 token-history days. A live read has only `commitsPerDay`.
 */
export const GITHUB_COMMITS_YEAR: number[] = Array.from({ length: 368 }, (_, day) => {
  const wave = Math.abs(Math.sin(day * 12.9898 + 41) * 43758.5453);
  const roll = wave - Math.floor(wave);
  const weekend = day % 7 === 0 || day % 7 === 6;
  if (weekend) return roll > 0.88 ? Math.round(roll * 8) : 0;
  if (roll < 0.08) return 0;
  return Math.round(2 + roll * 15);
});
