import type { Source, SourceState } from '../../../components/deck';
import type { CheckState, PullState, ReviewState } from './githubContract';
import type { DeckData, DeckDay, DeckPull, DeckRun, Part, Who } from './deckModel';
import { isDay, unknownPart } from './deckModel';
import { pullKey } from './pullStatus';

/**
 * Reads the JSON of `veta-github deck` (rust/veta-github/README.md). Each part is read by itself, so one
 * part with a wrong shape is UNKNOWN and leaves the others alone. Null stays null: not known, never 0.
 */

type Json = Record<string, unknown>;

class Shape extends Error {}

function object(value: unknown): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Shape();
  return value as Json;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Shape();
  return value;
}
/** Every number in the deck is a count, an id or an age, so none is below 0. */
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Shape();
  return value;
}
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Shape();
  return value;
}
function time(value: unknown): string {
  if (Number.isNaN(Date.parse(text(value)))) throw new Shape();
  return value as string;
}
function date(value: unknown): string {
  if (!isDay(text(value))) throw new Shape();
  return value as string;
}
const list =
  <T>(read: (value: unknown) => T) =>
  (value: unknown): T[] => {
    if (!Array.isArray(value)) throw new Shape();
    return value.map(read);
  };
const maybe =
  <T>(read: (value: unknown) => T) =>
  (value: unknown): T | null =>
    value === null || value === undefined ? null : read(value);
const oneOf =
  <T extends string>(...words: readonly T[]) =>
  (value: unknown): T => {
    if (!words.includes(value as T)) throw new Shape();
    return value as T;
  };

const checkState = oneOf<CheckState>('pass', 'fail', 'running', 'skipped');

function source(value: unknown): Source {
  const raw = object(value);
  const reason = maybe(text)(raw.reason);
  return {
    state: oneOf<SourceState>('live', 'stale', 'sample', 'unknown')(raw.state),
    asOf: maybe(time)(raw.as_of),
    ...(reason ? { reason } : {}),
  };
}

function pull(value: unknown): DeckPull {
  const raw = object(value);
  const id = { repo: text(raw.repo), number: count(raw.number) };
  return {
    ...id,
    key: pullKey(id),
    title: text(raw.title),
    author: maybe(text)(raw.author),
    branch: text(raw.branch),
    base: text(raw.base),
    headSha: text(raw.head_sha),
    state: oneOf<PullState>('open', 'draft', 'merged', 'closed')(raw.state),
    review: maybe(oneOf<ReviewState>('approved', 'changes', 'none'))(raw.review),
    conflicts: maybe(flag)(raw.conflicts),
    checks: maybe(
      list((item) => {
        const check = object(item);
        return { name: text(check.name), state: maybe(checkState)(check.state) };
      }),
    )(raw.checks),
    ageDays: maybe(count)(raw.age_days),
    updatedAt: maybe(time)(raw.updated_at),
    // The deck does not carry these two.
    behind: null,
    files: null,
    own: null,
  };
}

function day(value: unknown): DeckDay {
  const raw = object(value);
  return {
    date: date(raw.date),
    total: maybe(count)(raw.total),
    person: maybe(count)(raw.person),
    agent: maybe(count)(raw.agent),
  };
}

function run(value: unknown): DeckRun {
  const raw = object(value);
  return {
    id: count(raw.run_id),
    attempt: count(raw.attempt),
    state: maybe(checkState)(raw.state),
    seconds: maybe(count)(raw.seconds),
  };
}

function matrix(value: unknown) {
  const raw = object(value);
  const columns = list((item) => {
    const column = object(item);
    return {
      sha: text(column.sha),
      branch: maybe(text)(column.branch),
      createdAt: maybe(time)(column.created_at),
    };
  })(raw.columns);
  const rows = list((item) => {
    const row = object(item);
    const cells = list(maybe(run))(row.cells);
    if (cells.length !== columns.length) throw new Shape();
    return { workflow: text(row.workflow), event: text(row.event), cells };
  })(raw.rows);
  return {
    repo: text(raw.repo),
    columns,
    rows,
    runsRead: count(raw.runs_read),
    runsWithJobs: count(raw.runs_with_jobs),
  };
}

/** The repositories of a part that were read. One that failed is left out. */
function readRepos(value: unknown): string[] {
  const each = maybe(
    list((item) => {
      const one = object(item);
      return { repo: text(one.repo), state: source(one.source).state };
    }),
  )(value);
  return (each ?? []).filter((one) => one.state !== 'unknown').map((one) => one.repo);
}

function part<T>(value: unknown, read: (raw: Json) => T | null): Part<T> {
  try {
    const raw = object(value);
    const from = source(raw.source);
    if (from.state === 'unknown') return { source: from, data: null };
    const data = read(raw);
    // A part that says it is live but has nothing in it is not known.
    return data === null ? unknownPart(from.reason ?? 'GitHub gave no answer for this part') : { source: from, data, repos: readRepos(raw.repos) };
  } catch (error) {
    if (error instanceof Shape) return unknownPart('this part of the deck has a shape the screen does not know');
    throw error;
  }
}

export function fromDeckJson(value: unknown): DeckData {
  const raw = typeof value === 'object' && value !== null ? (value as Json) : {};
  if (raw.version !== 1) {
    const none = unknownPart('this version of the deck is not known to the screen');
    return { generatedAt: null, pulls: none, issues: none, actions: none, year: none, unreleased: none, rate: none };
  }
  return {
    generatedAt: typeof raw.generated_at === 'string' && !Number.isNaN(Date.parse(raw.generated_at)) ? raw.generated_at : null,
    pulls: part(raw.pulls, (p) => maybe(list(pull))(p.items)),
    issues: part(raw.issues, (p) => {
      const items = maybe(
        list((item) => {
          const issue = object(item);
          const id = { repo: text(issue.repo), number: count(issue.number) };
          return {
            ...id,
            key: pullKey(id),
            title: text(issue.title),
            author: maybe(text)(issue.author),
            labels: list(text)(issue.labels),
            ageDays: maybe(count)(issue.age_days),
            idleDays: maybe(count)(issue.idle_days),
            stale: maybe(flag)(issue.stale),
          };
        }),
      )(p.items);
      return items && { staleAfterDays: maybe(count)(p.stale_after_days), items };
    }),
    actions: part(raw.actions, (p) => {
      const found = maybe(list(matrix))(p.matrix);
      return (
        found && {
          matrix: found,
          slowest: maybe(
            list((item) => {
              const job = object(item);
              return {
                repo: text(job.repo),
                workflow: text(job.workflow),
                job: text(job.job),
                median: count(job.median_seconds),
                max: count(job.max_seconds),
                samples: count(job.samples),
              };
            }),
          )(p.slowest_jobs),
          flaky: maybe(
            list((item) => {
              const job = object(item);
              return {
                repo: text(job.repo),
                workflow: text(job.workflow),
                job: text(job.job),
                sha: text(job.sha),
                failures: count(job.failures),
                failedRunId: count(job.failed_run_id),
                passedRunId: count(job.passed_run_id),
                failedAt: time(job.failed_at),
                steps: list(text)(job.failed_steps),
                tests: maybe(
                  list((test) => {
                    const failed = object(test);
                    return { path: text(failed.path), line: maybe(count)(failed.line), text: text(failed.text) };
                  }),
                )(job.failed_tests),
              };
            }),
          )(p.flaky_tests),
        }
      );
    }),
    year: part(raw.commits, (p) => {
      const byRepo = maybe(
        list((item) => {
          const one = object(item);
          return { repo: text(one.repo), days: list(day)(one.days) };
        }),
      )(p.by_repo);
      return byRepo && { days: maybe(list(day))(p.days), byRepo };
    }),
    unreleased: part(raw.unreleased, (p) =>
      maybe(
        list((item) => {
          const one = object(item);
          const release = maybe(object)(one.release);
          return {
            repo: text(one.repo),
            branch: text(one.branch),
            hasRelease: flag(one.has_release),
            tag: release && text(release.tag),
            publishedAt: release && maybe(time)(release.published_at),
            count: maybe(count)(one.count),
            commits: maybe(
              list((entry) => {
                const commit = object(entry);
                return {
                  sha: text(commit.sha),
                  title: text(commit.title),
                  author: maybe(text)(commit.author),
                  kind: oneOf<Who>('person', 'agent')(commit.kind),
                  at: maybe(time)(commit.committed_at),
                };
              }),
            )(one.commits),
          };
        }),
      )(p.items),
    ),
    rate: part(raw.rate, (p) => ({
      left: maybe(count)(p.left),
      limit: maybe(count)(p.limit),
      resetsAt: maybe(time)(p.resets_at),
      blockedUntil: maybe(time)(p.blocked_until),
    })),
  };
}
