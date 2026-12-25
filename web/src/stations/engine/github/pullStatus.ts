import type { Tone } from '../../../components/kit/kit';
import type { CheckState, Pull } from './githubContract';

/** One word for where a pull request stands, worst news first. */
export function pullStatus(pull: Pull): { label: string; tone: Tone } {
  if (pull.state === 'merged') return { label: 'Merged', tone: 'ok' };
  if (pull.state === 'closed') return { label: 'Closed', tone: 'idle' };
  if (pull.checks.some((c) => c.state === 'fail')) return { label: 'Checks failing', tone: 'fail' };
  if (pull.mergeable === false) return { label: 'Conflicts', tone: 'wait' };
  if (pull.state === 'draft') return { label: 'Draft', tone: 'idle' };
  if (pull.checks.some((c) => c.state === 'running')) return { label: 'Running', tone: 'wait' };
  if (pull.review !== 'approved') return { label: 'Needs review', tone: 'wait' };
  return { label: 'Ready', tone: 'ok' };
}

const RANK: Record<CheckState, number> = { skipped: 0, pass: 1, running: 2, fail: 3 };

/** One state per check name. GitHub repeats names across workflows; the worst one wins. */
export function checksByName(checks: Pull['checks']): Map<string, CheckState> {
  const out = new Map<string, CheckState>();
  for (const { name, state } of checks) {
    const seen = out.get(name);
    if (seen === undefined || RANK[state] > RANK[seen]) out.set(name, state);
  }
  return out;
}

/** The open pull requests; when there are none, the recently merged and closed ones. */
export function listedPulls(pulls: readonly Pull[]): { open: boolean; list: Pull[] } {
  const open = pulls.filter((p) => p.state === 'open' || p.state === 'draft');
  return open.length ? { open: true, list: open } : { open: false, list: [...pulls] };
}

/** The pull request last chosen elsewhere, so Approval opens on it. */
export const pullPick = { key: '' };

/** Two repositories can both have a #1. */
export const pullKey = (pull: { repo: string; number: number }) => `${pull.repo}#${pull.number}`;

export const isTestFile = (path: string) => /(^|\/)tests?\/|\.test\.|\.spec\.|(^|\/)test_/.test(path);
