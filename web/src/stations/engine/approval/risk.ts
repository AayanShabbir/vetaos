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

/** Something that was not read. It adds no points, and it never counts as good news. */
export interface Gap {
  what: string;
  why: string;
}

export interface Risk {
  score: number;
  tone: Tone;
  word: string;
  reasons: readonly Reason[];
  /** What could not be counted, and why. */
  gaps: readonly Gap[];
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

/** Calm needs everything to be read. With a gap the most it can say is this. */
const PARTLY = { word: 'Not fully known', tone: 'idle' } as const;

const LINES_A_POINT = 50;

/** Every rule of the score: the points, and the words that stand beside them. */
const RULE = {
  failed: [60, '60 for each failed check'],
  conflict: [20, '20 for a conflict'],
  against: [15, '15 for each reviewer against it'],
  noChecks: [15, '15 when no check is listed'],
  running: [10, '10 for each check that runs'],
  noTests: [10, '10 when no test file is changed'],
  skipped: [5, '5 for each skipped check'],
  shrunk: [5, '5 for each test file that shrinks'],
  database: [5, '5 for each database file, by its name'],
  verifier: [5, '5 while the checker is silent'],
  draft: [5, '5 for a draft'],
  size: [1, `1 for every ${LINES_A_POINT} lines`],
  untested: [1, '1 for each new line no test runs'],
  behind: [1, '1 for each commit behind'],
} as const satisfies Record<string, readonly [number, string]>;

/** What would count, for a screen that has nothing to count yet. */
export const RULES: readonly string[] = Object.values(RULE).map(([, words]) => words);
const DATABASE = /(^|[/_.-])(pg|db|sql|migrations?)([/_.-]|$)/i;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function riskOf(task: SavantTask, pull: Pull, evidence: Evidence): Risk {
  const reasons: Reason[] = [];
  const gaps: Gap[] = [];
  const say = (kind: keyof typeof RULE, id: string, text: string, more: Partial<Reason> = {}, times = 1) => {
    const [points, rule] = RULE[kind];
    if (times > 0) reasons.push({ id, text, rule, points: points * times, tone: 'idle', ...more });
  };
  const open = { tone: 'wait', open: true } as const;

  const checks = [...checksByName(pull.checks)];
  for (const [name, state] of checks) {
    if (state === 'fail') say('failed', `check-${name}`, `${name} failed`, { tone: 'fail', open: true });
    if (state === 'running') say('running', `check-${name}`, `${name} still runs`, open);
    if (state === 'skipped') say('skipped', `check-${name}`, `${name} was skipped`);
  }
  if (!checks.length) say('noChecks', 'checks', 'No check is listed', open);

  for (const review of evidence.reviews ?? []) {
    if (review.stance === 'disagree') {
      say('against', `review-${review.who}`, `${review.who} disagrees`, { ...open, at: review.at ?? undefined });
    }
  }
  if (pull.review === 'changes') say('against', 'review', 'GitHub says changes are asked', open);
  if (pull.mergeable === false) say('conflict', 'conflict', `Conflicts with ${pull.base}`, open);

  const changed = pull.files.reduce((sum, file) => sum + file.additions + file.deletions, 0);
  say('size', 'size', `${plural(changed, 'line')} changed`, {}, Math.floor(changed / LINES_A_POINT));

  const bare = [...(evidence.untested ?? [])].flatMap(([path, lines]) => [...lines].map((line) => ({ path, line })));
  say('untested', 'untested', `${plural(bare.length, 'new line')} no test runs`, { ...open, at: bare[0] }, bare.length);

  if (!pull.files.some((file) => isTestFile(file.path))) say('noTests', 'no-tests', 'No test file is changed');
  for (const file of pull.files) {
    const name = file.path.split('/').pop()!;
    const at = { path: file.path, line: 0 };
    if (isTestFile(file.path) && file.deletions > file.additions) {
      say('shrunk', `lost-${file.path}`, `${name} got smaller`, { at });
    } else if (DATABASE.test(file.path)) {
      say('database', `db-${file.path}`, `${name} reads the database`, { at });
    }
  }
  // The gates are a fixed sample. Beside a real change they say nothing about it, so they add no points.
  if (!evidence.sample) gaps.push({ what: 'the checker’s verdict', why: 'the gate is a sample' });
  else if (task.gateState !== 'VERIFIED') say('verifier', 'verifier', `${task.verifier} gave no verdict`);
  if (pull.state === 'draft') say('draft', 'draft', 'Still a draft');
  if (pull.behind) say('behind', 'behind', `${plural(pull.behind, 'commit')} behind ${pull.base}`, {}, pull.behind);

  if (pull.mergeable === null) gaps.push({ what: 'conflicts', why: 'GitHub is still working it out' });
  if (pull.behind === null) gaps.push({ what: 'how far it is behind', why: 'GitHub did not say' });
  if (!evidence.reviews) gaps.push({ what: 'what each reviewer wrote', why: 'no source' });
  if (!evidence.untested) gaps.push({ what: 'lines without a test', why: 'no coverage is read' });

  reasons.sort((a, b) => b.points - a.points);
  const score = reasons.reduce((sum, reason) => sum + reason.points, 0);
  const band = BANDS.filter(({ from }) => score >= from).pop()!;
  const { word, tone } = band.tone === 'ok' && gaps.length ? PARTLY : band;
  return { score, word, tone, reasons, gaps };
}

/** "Is this safe to accept?" in two or three words, with the reasons that decide it. */
export function answerOf(risk: Risk | null): Answer {
  if (!risk) {
    return {
      tone: 'idle',
      word: 'Not known',
      why: 'No change is read, so there is nothing to judge.',
    };
  }
  const open = risk.reasons.filter((reason) => reason.open);
  const why = `${(open.length ? open : risk.reasons).map((reason) => reason.text).join('. ')}.`;
  if (risk.tone === 'fail') return { tone: 'fail', word: 'Not safe yet', why };
  if (open.length || risk.tone === 'wait') return { tone: 'wait', word: 'Read first', why };
  if (risk.gaps.length) {
    return { ...PARTLY, why: `Nothing against it in what was read. Not read: ${risk.gaps.map(({ what }) => what).join(', ')}.` };
  }
  const passed = !risk.reasons.some((reason) => reason.id.startsWith('check-'));
  return { tone: 'ok', word: 'Nothing against it', why: `${passed ? 'Every check passed' : 'No check failed'} and nobody disagrees.` };
}
