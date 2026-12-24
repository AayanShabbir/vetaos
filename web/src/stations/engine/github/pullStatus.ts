import type { Tone } from '../../../components/kit/kit';
import type { Pull } from './githubContract';

/** One word for where a pull request stands, worst news first. */
export function pullStatus(pull: Pull): { label: string; tone: Tone } {
  if (pull.state === 'merged') return { label: 'Merged', tone: 'ok' };
  if (pull.state === 'closed') return { label: 'Closed', tone: 'idle' };
  if (pull.checks.some((c) => c.state === 'fail')) return { label: 'Checks failing', tone: 'fail' };
  if (pull.mergeable === false) return { label: 'Conflicts', tone: 'fail' };
  if (pull.state === 'draft') return { label: 'Draft', tone: 'idle' };
  if (pull.checks.some((c) => c.state === 'running')) return { label: 'Running', tone: 'wait' };
  if (pull.review !== 'approved') return { label: 'Needs review', tone: 'wait' };
  return { label: 'Ready', tone: 'ok' };
}

/** The pull request last chosen elsewhere, so Approval opens on it. */
export const pullPick = { key: '' };

/** Two repositories can both have a #1. */
export const pullKey = (pull: { repo: string; number: number }) => `${pull.repo}#${pull.number}`;

export const isTestFile = (path: string) => /(^|\/)tests?\/|\.test\.|\.spec\.|(^|\/)test_/.test(path);
