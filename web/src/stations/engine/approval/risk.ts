import type { Tone } from '../../../components/kit/kit';
import type { SavantTask } from '../../../data/savant';
import type { Pull } from '../github/githubContract';
import { checksByName, isTestFile } from '../github/pullStatus';
import type { Evidence, Place } from './evidence';

export interface Reason {
  id: string;
  text: string;
  /** How the points came about. Shown beside them, so no number is hidden. */
  rule: string;
  points: number;
  tone: Tone;
  /** An open reason has to be read before a yes. */
  open?: boolean;
  at?: Place;
}

export interface Risk {
  score: number;
  tone: Tone;
  word: string;
  reasons: readonly Reason[];
  /** What could not be counted, and why. */
  gaps: readonly string[];
}

export interface Answer {
  tone: Tone;
  word: string;
  why: string;
}

/** The score is the plain sum of the reasons. These are the only limits. */
export const BANDS: ReadonlyArray<{ from: number; word: string; tone: Tone }> = [
  { from: 0, word: 'Calm', tone: 'ok' },
  { from: 25, word: 'Read first', tone: 'wait' },
  { from: 60, word: 'Danger', tone: 'fail' },
];

const LINES_A_POINT = 50;
const DATABASE = /(^|[/_.-])(pg|db|sql|migrations?)([/_.-]|$)/i;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function riskOf(task: SavantTask, pull: Pull, evidence: Evidence): Risk {
  const reasons: Reason[] = [];
  const gaps: string[] = [];
  const say = (points: number, id: string, text: string, rule: string, more: Partial<Reason> = {}) =>
    points > 0 && reasons.push({ id, text, rule, points, tone: 'idle', ...more });

  const checks = [...checksByName(pull.checks)];
  for (const [name, state] of checks) {
    if (state === 'fail') say(60, `check-${name}`, `${name} failed`, '60 for each failed check', { tone: 'fail', open: true });
    if (state === 'running') say(10, `check-${name}`, `${name} still runs`, '10 for each check that runs', { tone: 'wait', open: true });
    if (state === 'skipped') say(5, `check-${name}`, `${name} was skipped`, '5 for each skipped check');
  }
  if (!checks.length) say(15, 'checks', 'No check is listed', '15 when there are none', { tone: 'wait', open: true });

  for (const review of evidence.reviews ?? []) {
    if (review.stance === 'disagree') {
      say(15, `review-${review.who}`, `${review.who} disagrees`, '15 for each reviewer against it', {
        tone: 'wait',
        open: true,
        at: review.at ?? undefined,
      });
    }
  }
  if (pull.review === 'changes') {
    say(15, 'review', 'GitHub says changes are asked', '15 for a review against it', { tone: 'wait', open: true });
  }
  if (pull.mergeable === false) say(20, 'conflict', `Conflicts with ${pull.base}`, '20 for a conflict', { tone: 'wait', open: true });

  const changed = pull.files.reduce((sum, file) => sum + file.additions + file.deletions, 0);
  say(Math.floor(changed / LINES_A_POINT), 'size', `${plural(changed, 'line')} changed`, `1 for every ${LINES_A_POINT} lines`);

  const bare = [...(evidence.untested ?? [])].flatMap(([path, lines]) => [...lines].map((line) => ({ path, line })));
  say(bare.length, 'untested', `${plural(bare.length, 'new line')} no test runs`, '1 for each line', {
    tone: 'wait',
    open: true,
    at: bare[0],
  });

  if (!pull.files.some((file) => isTestFile(file.path))) say(10, 'no-tests', 'No test file is changed', '10 when there is none');
  for (const file of pull.files) {
    const name = file.path.split('/').pop()!;
    const at = { path: file.path, line: 0 };
    if (isTestFile(file.path) && file.deletions > file.additions) {
      say(5, `lost-${file.path}`, `${name} got smaller`, '5 for each test file that shrinks', { at });
    } else if (DATABASE.test(file.path)) {
      say(5, `db-${file.path}`, `${name} reads the database`, '5 for each database file, by its name', { at });
    }
  }
  if (task.gateState !== 'VERIFIED') say(5, 'verifier', `${task.verifier} gave no verdict`, '5 while the checker is silent');
  if (pull.state === 'draft') say(5, 'draft', 'Still a draft', '5 for a draft');
  if (pull.behind) say(pull.behind, 'behind', `${plural(pull.behind, 'commit')} behind ${pull.base}`, '1 for each commit');

  if (pull.behind === null) gaps.push('how far it is behind: GitHub did not say');
  if (pull.mergeable === null) gaps.push('conflicts: GitHub is still working it out');
  if (!evidence.reviews) gaps.push('what each reviewer wrote: no source');
  if (!evidence.untested) gaps.push('lines without a test: no coverage is read');

  reasons.sort((a, b) => b.points - a.points);
  const score = reasons.reduce((sum, reason) => sum + reason.points, 0);
  const { word, tone } = BANDS.filter((band) => score >= band.from).pop()!;
  return { score, word, tone, reasons, gaps };
}

/** "Is this safe to accept?" in two or three words, with the reasons that decide it. */
export function answerOf(risk: Risk | null, reading: string | null): Answer {
  if (!risk) {
    return {
      tone: 'idle',
      word: 'Not known',
      why: reading ?? 'No pull request is linked to this gate, so there is no change to judge.',
    };
  }
  const open = risk.reasons.filter((reason) => reason.open);
  const why = `${(open.length ? open : risk.reasons).map((reason) => reason.text).join('. ')}.`;
  if (risk.tone === 'fail') return { tone: 'fail', word: 'Not safe yet', why };
  if (open.length || risk.tone === 'wait') return { tone: 'wait', word: 'Read first', why };
  return { tone: 'ok', word: 'Nothing against it', why: 'Every check passed and nobody disagrees.' };
}
