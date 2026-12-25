import type { DeckTone, Reading, Source } from '../../../components/deck';
import type { CheckState, Pull, PullFile, PullState, ReviewState } from './githubContract';
import { pullKey } from './pullStatus';

/** One part of the deck with its own truth. `data` is null when nothing is known. */
export interface Part<T> {
  source: Source;
  data: T | null;
  /** The repositories that were read. One without a row in the data has none; any other is not known. */
  repos?: readonly string[];
}

/** Whether "none" can be said of this repository, or only "not known". */
export const wasRead = (part: Part<unknown>, repo: string | null) =>
  part.data !== null && (repo === null || part.source.state === 'sample' || (part.repos?.includes(repo) ?? false));

/** Null is always "not known". It never means none. */
export interface DeckCheck {
  name: string;
  state: CheckState | null;
}

export interface DeckPull {
  key: string;
  repo: string;
  number: number;
  title: string;
  author: string | null;
  branch: string;
  base: string;
  headSha: string;
  state: PullState;
  review: ReviewState | null;
  conflicts: boolean | null;
  checks: DeckCheck[] | null;
  behind: Reading;
  ageDays: Reading;
  updatedAt: string | null;
  files: PullFile[] | null;
  /** What the desktop app sent. Only such a pull request can be approved or merged. */
  own: Pull | null;
}

export interface DeckIssue {
  key: string;
  repo: string;
  number: number;
  title: string;
  author: string | null;
  labels: string[];
  ageDays: Reading;
  idleDays: Reading;
  stale: boolean | null;
}

export interface DeckRun {
  id: number;
  attempt: number;
  state: CheckState | null;
  seconds: Reading;
}

export interface RunMatrix {
  repo: string;
  /** Newest first, as GitHub lists them. */
  columns: { sha: string; branch: string | null; createdAt: string | null }[];
  rows: { workflow: string; event: string; cells: (DeckRun | null)[] }[];
  runsRead: number;
  runsWithJobs: number;
}

export interface SlowJob {
  repo: string;
  workflow: string;
  job: string;
  median: number;
  max: number;
  samples: number;
}

export interface FlakyJob {
  repo: string;
  workflow: string;
  job: string;
  sha: string;
  failures: number;
  failedRunId: number;
  passedRunId: number;
  failedAt: string;
  steps: string[];
  tests: { path: string; line: number | null; text: string }[] | null;
}

export type Who = 'person' | 'agent';

export interface DeckDay {
  date: string;
  total: Reading;
  person: Reading;
  agent: Reading;
}

export interface DeckCommit {
  sha: string;
  title: string;
  author: string | null;
  kind: Who;
  at: string | null;
}

export interface Unreleased {
  repo: string;
  branch: string;
  hasRelease: boolean;
  tag: string | null;
  publishedAt: string | null;
  count: Reading;
  /** Newest first. */
  commits: DeckCommit[] | null;
}

export interface DeckData {
  /** Ages in a sample are counted from here, so that the picture stays the same. */
  generatedAt: string | null;
  pulls: Part<DeckPull[]>;
  issues: Part<{ staleAfterDays: Reading; items: DeckIssue[] }>;
  actions: Part<{ matrix: RunMatrix[]; slowest: SlowJob[] | null; flaky: FlakyJob[] | null }>;
  year: Part<{ days: DeckDay[] | null; byRepo: { repo: string; days: DeckDay[] }[] }>;
  unreleased: Part<Unreleased[]>;
  rate: Part<{ left: Reading; limit: Reading; resetsAt: string | null; blockedUntil: string | null }>;
}

export const unknownPart = (reason: string): Part<never> => ({
  source: { state: 'unknown', asOf: null, reason },
  data: null,
});

/** The desktop app's pull request in the shape of the screen. */
export function fromBridge(pull: Pull): DeckPull {
  return {
    key: pullKey(pull),
    repo: pull.repo,
    number: pull.number,
    title: pull.title,
    author: null,
    branch: pull.branch,
    base: pull.base,
    headSha: pull.headSha,
    state: pull.state,
    review: pull.review,
    conflicts: pull.mergeable === null ? null : !pull.mergeable,
    checks: pull.checks,
    behind: pull.behind,
    ageDays: null,
    updatedAt: pull.updatedAt,
    files: pull.files,
    own: pull,
  };
}

/** The desktop app says what can be acted on. The deck adds who wrote it, its age, and what the app left out. */
export function mergePulls(own: readonly Pull[], deck: readonly DeckPull[]): DeckPull[] {
  const rest = new Map(deck.map((pull) => [pull.key, pull]));
  const out = own.map((pull) => {
    const mine = fromBridge(pull);
    const more = rest.get(mine.key);
    rest.delete(mine.key);
    return more ? { ...mine, author: more.author, ageDays: more.ageDays } : mine;
  });
  return [...out, ...rest.values()];
}

/** `ready` is the owner's to press. The other words are the ones of the parts. */
export type LaneTone = DeckTone | 'ready';
export interface Verdict {
  tone: LaneTone;
  word: string;
}

const isOpen = (pull: DeckPull) => pull.state === 'open' || pull.state === 'draft';

/** Open ones; when there are none, the ones closed last. */
export function shownPulls(pulls: readonly DeckPull[]): { open: boolean; list: DeckPull[] } {
  const open = pulls.filter(isOpen);
  return open.length ? { open: true, list: open } : { open: false, list: [...pulls] };
}

const named = (checks: readonly DeckCheck[], word: string) =>
  checks.length === 1 ? `${checks[0]!.name} ${word}` : `${checks.length} checks ${word}`;

/** What stops this pull request, in two or three words. The worst news first. */
export function verdictOf(pull: DeckPull): Verdict {
  if (pull.state === 'merged') return { tone: 'ok', word: 'merged' };
  if (pull.state === 'closed') return { tone: 'idle', word: 'closed' };
  const checks = pull.checks ?? [];
  const failed = checks.filter((c) => c.state === 'fail');
  if (failed.length) return { tone: 'fail', word: named(failed, 'failed') };
  if (pull.conflicts) return { tone: 'wait', word: 'has conflicts' };
  if (pull.state === 'draft') return { tone: 'idle', word: 'draft' };
  const running = checks.filter((c) => c.state === 'running');
  if (running.length) return { tone: 'run', word: named(running, 'running') };
  if (!pull.checks || checks.some((c) => c.state === null))
    return { tone: 'idle', word: 'checks not known' };
  if (pull.review === 'changes') return { tone: 'wait', word: 'changes asked' };
  if (pull.review === 'none') return { tone: 'wait', word: 'needs review' };
  if (pull.review === null) return { tone: 'idle', word: 'review not known' };
  if (pull.conflicts === null) return { tone: 'idle', word: 'conflicts not known' };
  return { tone: 'ready', word: 'can merge' };
}

export type StationState = CheckState | 'wait' | 'open' | 'ready' | 'unknown';

export interface Station {
  name: string;
  state: StationState;
  /** In words, for the title and for a screen reader. */
  word: string;
}

const RANK: Record<string, number> = { skipped: 0, pass: 1, unknown: 2, running: 3, fail: 4 };
const worst = (a: StationState, b: StationState) => (RANK[a]! >= RANK[b]! ? a : b);
const stateOf = (check: DeckCheck): StationState => check.state ?? 'unknown';

/** GitHub repeats a name across workflows; the worst one counts. */
function byName(pull: DeckPull): Map<string, StationState> {
  const out = new Map<string, StationState>();
  for (const check of pull.checks ?? []) {
    const seen = out.get(check.name);
    out.set(check.name, seen === undefined ? stateOf(check) : worst(seen, stateOf(check)));
  }
  return out;
}

/** The check columns that all lanes share. With no room for each, the ones with news stay and the last says how many more. */
export function checkColumns(pulls: readonly DeckPull[], most: number): { names: string[]; rest: string[] } {
  const maps = pulls.map(byName);
  const all = [...new Set(maps.flatMap((map) => [...map.keys()]))];
  if (all.length <= most) return { names: all, rest: [] };
  const news = (name: string) =>
    maps.some((map) => ['fail', 'running', 'unknown'].includes(map.get(name) ?? '')) ? 0 : 1;
  const kept = new Set([...all].sort((a, b) => news(a) - news(b)).slice(0, Math.max(0, most - 1)));
  return { names: all.filter((name) => kept.has(name)), rest: all.filter((name) => !kept.has(name)) };
}

/** The way of one pull request to `main`: its checks, review, conflicts, merge. */
export function stationsOf(pull: DeckPull, columns: { names: string[]; rest: string[] }): Station[] {
  const checks = byName(pull);
  const known = pull.checks !== null;
  const one = (name: string): Station => {
    const state = checks.get(name) ?? (known ? 'skipped' : 'unknown');
    return { name, state, word: `${name} ${checks.has(name) || !known ? (state === 'unknown' ? 'not known' : state) : 'not run'}` };
  };
  const out = columns.names.map(one);
  if (columns.rest.length) {
    const state = columns.rest.map((name) => one(name).state).reduce(worst);
    out.push({ name: `+${columns.rest.length}`, state, word: `${columns.rest.length} more checks: ${state}` });
  }
  const gone = pull.state === 'merged';
  const review: StationState = gone || pull.review === 'approved' ? 'pass' : pull.review === null ? 'unknown' : 'wait';
  const clean: StationState = gone || pull.conflicts === false ? 'pass' : pull.conflicts ? 'wait' : 'unknown';
  const ready = verdictOf(pull).tone === 'ready';
  out.push(
    { name: 'review', state: review, word: `review ${pull.review === null ? 'not known' : pull.review === 'none' ? 'not given' : pull.review === 'changes' ? 'asks for changes' : 'approved'}` },
    { name: 'conflicts', state: clean, word: pull.conflicts === null ? 'conflicts not known' : pull.conflicts ? 'has conflicts' : 'no conflicts' },
    { name: 'merge', state: gone ? 'pass' : ready ? 'ready' : 'open', word: gone ? 'merged' : ready ? 'can merge' : 'not yet' },
  );
  return out;
}

/** The first station that is not passed. Up to here the way is done. */
export function frontOf(stations: readonly Station[]): number {
  const at = stations.findIndex((s) => s.state !== 'pass' && s.state !== 'skipped');
  return at < 0 ? stations.length - 1 : at;
}

/** Only a day that is in the calendar: 2026-02-30 is not one. */
export function isDay(text: string): boolean {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(text);
}

export const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What the newest run of each workflow says. One that is not known is not a good one. */
export function runsNote(rows: RunMatrix['rows']): string {
  const newest = rows.flatMap((row) => row.cells.find((cell) => cell !== null) ?? []);
  const failed = newest.filter((run) => run.state === 'fail').length;
  const unknown = newest.filter((run) => run.state === null).length;
  if (failed) return `${failed} failing now`;
  if (unknown) return `${unknown} not known`;
  return newest.length ? 'none failing now' : 'no runs';
}

export function staleNote(issues: readonly DeckIssue[]): string {
  const stale = issues.filter((issue) => issue.stale).length;
  const unknown = issues.filter((issue) => issue.stale === null).length;
  if (unknown && unknown === issues.length) return 'stale not known';
  return `${stale} stale${unknown ? `, ${unknown} not known` : ''}`;
}

export const shortSha = (sha: string) => sha.slice(0, 7);
export const shortRepo = (repo: string) => repo.split('/').pop() ?? repo;

/** "6:12", or "1:04:00" from an hour on. */
export function clock(seconds: number): string {
  const all = Math.max(0, Math.round(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(all / 60);
  return minutes < 60
    ? `${minutes}:${pad(all % 60)}`
    : `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(all % 60)}`;
}

export const dayOf = (at: string | null) => (at ? new Date(at).toISOString().slice(0, 10) : null);
