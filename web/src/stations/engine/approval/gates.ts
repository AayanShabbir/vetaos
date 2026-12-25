import type { Tone } from '../../../components/kit/kit';
import type { SavantTask } from '../../../data/savant';
import type { Pull } from '../github/githubContract';
import { HARNESS_SAMPLE } from '../overview/overviewSample';

export const AWAITING = 'AWAITING APPROVAL';

export function gateView(gate: string): { word: string; tone: Tone } {
  if (gate === 'VERIFIED') return { word: 'Verified', tone: 'ok' };
  if (gate === AWAITING) return { word: 'Awaiting', tone: 'wait' };
  if (gate === 'BLOCKED') return { word: 'Blocked', tone: 'fail' };
  return { word: 'Unverified', tone: 'idle' };
}

export const machineOf = (harness: string): string => HARNESS_SAMPLE[harness.toLowerCase()]?.machine ?? '—';

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

/** Links a queued task to the pull request that carries its code, when words overlap. */
export function linkedPullOf(task: SavantTask, pulls: readonly Pull[]): Pull | undefined {
  const core = words(task.title.replace(/^[a-z]+\s*:\s*/i, ''));
  if (core.length === 0) return undefined;
  return pulls.find((pull) => {
    const branch = words(pull.branch.split('/').pop() ?? '');
    if (core.every((word) => branch.includes(word))) return true;
    const hay = new Set([...words(pull.title), ...branch]);
    return core.every((word) => hay.has(word));
  });
}
