import type { Pull } from './githubContract';
import { GITHUB_SAMPLE } from './githubSample';

/**
 * Example data for the deck, in the shape that `veta-github deck` prints, so that the sample and the real
 * thing go through the same adapter. Every part says `sample`. The numbers are the same on every visit.
 */
const NOW = Date.UTC(2026, 11, 24, 20);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REPO = 'example/vetaos';
const RUNNER = 'example/engine-runner';

const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '');
const hoursAgo = (hours: number) => iso(NOW - hours * HOUR);
const from = { state: 'sample', as_of: null };

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** Forty digits, so it fits where a commit id goes, but nobody takes it for a real one. */
const sha = (n: number) => String(n).padStart(7, '0').padEnd(40, '0');

const CHECKS = ['types', 'lint', 'unit', 'build', 'e2e'];
const checks = (states: string) =>
  CHECKS.map((name, i) => ({
    name,
    state: ({ p: 'pass', f: 'fail', r: 'running', s: 'skipped' } as const)[states[i] as 'p' | 'f' | 'r' | 's'],
  }));

const more = (p: Partial<Pull> & Pick<Pull, 'number' | 'title' | 'branch' | 'checks' | 'files'>): Pull => ({
  repo: REPO,
  base: 'main',
  headSha: sha(p.number),
  state: 'open',
  review: 'none',
  mergeable: true,
  behind: 0,
  canApprove: true,
  updatedAt: hoursAgo(p.number / 2),
  ...p,
});

/** The three pull requests the other screens show, and more to fill a busy day. */
export const SAMPLE_PULLS: Pull[] = [
  ...GITHUB_SAMPLE.pulls,
  more({
    number: 44,
    title: 'Keep the last reading when a source goes quiet',
    branch: 'web/keep-last',
    review: 'approved',
    behind: 1,
    checks: checks('ppppp'),
    files: [
      { path: 'web/src/data/readings.ts', additions: 74, deletions: 12 },
      { path: 'web/src/data/readings.test.ts', additions: 61, deletions: 0 },
    ],
  }),
  more({
    number: 37,
    title: 'Move the task table to typed columns',
    branch: 'web/typed-table',
    behind: 9,
    mergeable: false,
    checks: checks('ppppp'),
    files: [
      { path: 'web/src/stations/engine/TaskTable.tsx', additions: 118, deletions: 96 },
      { path: 'web/src/data/columns.ts', additions: 40, deletions: 0 },
    ],
  }),
  more({
    number: 40,
    title: 'Retry a lost runner once, then ask',
    branch: 'engine/retry-once',
    behind: 5,
    checks: checks('ppppp'),
    files: [
      { path: 'engine/retry.py', additions: 52, deletions: 8 },
      { path: 'engine/tests/test_retry.py', additions: 77, deletions: 0 },
    ],
  }),
  more({
    repo: RUNNER,
    number: 12,
    title: 'Limit the memory of one job',
    branch: 'limit-memory',
    behind: 2,
    checks: [
      { name: 'test', state: 'pass' },
      { name: 'clippy', state: 'pass' },
    ],
    files: [{ path: 'src/limits.rs', additions: 88, deletions: 14 }],
  }),
];

const AGE: Record<number, number> = { 37: 16, 39: 3, 40: 6, 41: 2, 42: 4, 44: 1, 12: 2 };

const pullItem = (pull: Pull) => ({
  repo: pull.repo,
  number: pull.number,
  title: pull.title,
  author: pull.number % 2 ? 'example-agent[bot]' : 'example-owner',
  branch: pull.branch,
  base: pull.base,
  head_sha: pull.headSha,
  state: pull.state,
  review: pull.review,
  conflicts: pull.mergeable === null ? null : !pull.mergeable,
  checks: pull.checks,
  updated_at: pull.updatedAt,
  age_days: AGE[pull.number] ?? null,
});

/** Only the deck knows this one: the desktop app did not send it, so parts of it are not known. */
const unread = {
  repo: REPO,
  number: 45,
  title: 'Read the fan speed from the new sensor',
  author: 'example-owner',
  branch: 'desktop/fan-speed',
  base: 'main',
  head_sha: sha(45),
  state: 'open',
  review: null,
  conflicts: null,
  checks: null,
  updated_at: hoursAgo(1),
  age_days: 0,
};

const issue = (
  number: number,
  title: string,
  labels: string[],
  age: number,
  idle: number,
  repo: string = REPO,
) => ({ repo, number, title, author: 'example-owner', labels, age_days: age, idle_days: idle, stale: idle >= 30 });

const ISSUES = [
  issue(58, 'Task table loses its place after a refresh', ['bug'], 1, 0),
  issue(57, 'Say which runner a task is on', ['engine'], 3, 1),
  issue(55, 'A stopped run can still show as running', ['bug', 'engine'], 5, 2),
  issue(52, 'Shorten the start of the desktop app', ['desktop'], 12, 6),
  issue(49, 'Explain what a gate checks', ['docs'], 19, 11),
  issue(46, 'Keyboard way through the map', ['web'], 34, 9),
  issue(33, 'Two runners pick the same task', ['bug', 'engine'], 48, 21),
  issue(28, 'Export a week of readings', ['web'], 76, 41),
  issue(21, 'Write down how a release is made', ['docs'], 120, 64),
  issue(14, 'Tray icon stays after quitting', ['desktop'], 205, 118),
  issue(6, 'Kill the whole process group', ['engine'], 9, 4, RUNNER),
];

const WORKFLOWS: [workflow: string, event: string, seconds: number, states: string][] = [
  ['web', 'pull_request', 372, 'rppfpppppppp-pppfpp.'],
  ['engine', 'pull_request', 248, 'ppppppfp.ppppppppppp'],
  ['desktop', 'pull_request', 531, 'pp.ppppppppp.ppppspp'],
  ['web', 'push', 388, 'p...p..pp...p..p...p'],
  ['release', 'push', 712, 'p......p........p...'],
];
const WORD: Record<string, string> = { p: 'pass', f: 'fail', r: 'running', s: 'skipped' };

const roll = random(20261224);
const matrix = {
  repo: REPO,
  columns: Array.from({ length: 20 }, (_, i) => ({
    sha: sha(200 - i),
    branch: i % 4 ? 'web/keep-last' : 'main',
    created_at: hoursAgo(i * 3.5 + 0.2),
  })),
  rows: WORKFLOWS.map(([workflow, event, seconds, states], row) => ({
    workflow,
    event,
    cells: [...states].map((letter, i) =>
      WORD[letter]
        ? {
            run_id: 9000 - i * 10 - row,
            attempt: row === 0 && i === 6 ? 2 : 1,
            state: WORD[letter],
            seconds: letter === 'r' ? null : Math.round(seconds * (0.8 + roll() * 0.5)),
          }
        : null,
    ),
  })),
  runs_read: 200,
  runs_with_jobs: 30,
};

const job = (workflow: string, name: string, median: number, max: number) => ({
  repo: REPO,
  workflow,
  job: name,
  median_seconds: median,
  max_seconds: max,
  samples: 18,
  slowest_run_id: 8990,
});

/** Yesterday is the last whole day; agents work at night too, so their days have no weekend. */
function year(seed: number, scale: number) {
  const next = random(seed);
  return Array.from({ length: 365 }, (_, i) => {
    const day = NOW - (364 - i) * DAY;
    const weekend = [0, 6].includes(new Date(day).getUTCDay());
    const pace = scale * (0.35 + 0.65 * (i / 364));
    const person = next() < (weekend ? 0.75 : 0.2) ? 0 : Math.round(next() * 7 * pace);
    const agent = i < 90 || next() < 0.3 ? 0 : Math.round(next() ** 2 * 16 * pace);
    return { date: iso(day).slice(0, 10), total: person + agent, person, agent };
  });
}
const big = year(7, 1);
const small = year(11, 0.35);

const LOG: [title: string, who: 'person' | 'agent', hours: number][] = [
  ['Show the age of each reading', 'agent', 2],
  ['Fix the order of late events', 'person', 5],
  ['Add a test for two runners', 'agent', 7],
  ['Read the plan without the network', 'agent', 9],
  ['Say why a button is blocked', 'person', 23],
  ['Remove the old dock code', 'agent', 25],
  ['Keep focus when a panel closes', 'agent', 27],
  ['Draw gaps as gaps', 'person', 30],
  ['Move the colours to tokens', 'agent', 33],
  ['Bring the map to one renderer', 'person', 49],
  ['Check the sheet in CI', 'agent', 52],
  ['Ask before stopping a run', 'person', 55],
  ['Add the usage of each run', 'agent', 74],
  ['Sort tasks by what they wait for', 'agent', 77],
  ['Shorten the start by one read', 'person', 98],
  ['Name the machine on each card', 'agent', 101],
  ['Record who approved a gate', 'person', 122],
  ['Split the ledger reader', 'agent', 126],
];

export const DECK_SAMPLE = {
  version: 1,
  generated_at: iso(NOW),
  pulls: { source: from, items: [...SAMPLE_PULLS.map(pullItem), unread] },
  issues: { source: from, stale_after_days: 30, items: ISSUES },
  actions: {
    source: from,
    matrix: [matrix],
    slowest_jobs: [
      job('release', 'package mac', 604, 918),
      job('desktop', 'smoke', 421, 655),
      job('web', 'e2e', 338, 512),
      job('engine', 'postgres', 192, 240),
      job('web', 'unit', 141, 166),
    ],
    flaky_tests: [
      {
        repo: REPO,
        workflow: 'web',
        job: 'e2e',
        sha: sha(194),
        failures: 2,
        failed_run_id: 8940,
        passed_run_id: 8940,
        failed_at: hoursAgo(21),
        failed_steps: ['Run the browser tests'],
        failed_tests: [{ path: 'web/e2e/map.spec.ts', line: 48, text: 'the map keeps its place' }],
      },
      {
        repo: REPO,
        workflow: 'desktop',
        job: 'smoke',
        sha: sha(187),
        failures: 1,
        failed_run_id: 8868,
        passed_run_id: 8868,
        failed_at: hoursAgo(46),
        failed_steps: ['Start the app'],
        failed_tests: null,
      },
    ],
  },
  commits: {
    source: from,
    days: big.map((day, i) => ({
      date: day.date,
      total: day.total + small[i]!.total,
      person: day.person + small[i]!.person,
      agent: day.agent + small[i]!.agent,
    })),
    by_repo: [
      { repo: REPO, days: big },
      { repo: RUNNER, days: small },
    ],
  },
  unreleased: {
    source: from,
    items: [
      {
        repo: REPO,
        branch: 'main',
        has_release: true,
        release: { tag: 'v0.9.0', published_at: hoursAgo(130) },
        count: LOG.length,
        commits: LOG.map(([title, kind, hours], i) => ({
          sha: sha(180 - i),
          title,
          author: kind === 'agent' ? 'example-agent[bot]' : 'example-owner',
          kind,
          committed_at: hoursAgo(hours),
        })),
      },
      {
        repo: RUNNER,
        branch: 'main',
        has_release: false,
        release: null,
        count: 4,
        commits: LOG.slice(0, 4).map(([, kind, hours], i) => ({
          sha: sha(90 - i),
          title: ['Start one job', 'Read the limits', 'Stop the whole group', 'First commit'][i],
          author: 'example-owner',
          kind,
          committed_at: hoursAgo(hours + 300),
        })),
      },
    ],
  },
  rate: { source: from, limit: 5000, left: 4812, resets_at: iso(NOW + 0.6 * HOUR), blocked_until: null },
};
