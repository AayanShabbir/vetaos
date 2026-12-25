import type { DeckTone } from '../../components/deck';
import type { Place } from '../inbox/asks';

/* The day as two rails: what was planned and what happened. Hours are decimals, 9.5 is half past nine. */

export const DAY_FROM = 6;
export const DAY_TO = 24;
/** Ten minutes are not a delay. */
const SLACK = 1 / 6;
const STRING = 1 / 12;

export type Span = readonly [from: number, to: number];

/** What a source has to give for one thing in the day. */
export interface DayItem {
  id: string;
  side: 'you' | 'agents';
  title: string;
  plan: Span | null;
  /** When it was worked on. Null when it never began. */
  real: Span | null;
  place: Place;
}

export type Outcome =
  'on time' | 'late' | 'cut short' | 'not done' | 'not planned' | 'runs' | 'ahead';

export interface DayBlock extends DayItem {
  outcome: Outcome;
  /** The part of `real` that has passed. */
  real: Span | null;
  /** Minutes between the planned and the true start. */
  slip: number;
}

export const OUTCOME_TONE: Record<Outcome, DeckTone> = {
  'on time': 'ok',
  late: 'wait',
  'cut short': 'wait',
  'not done': 'wait',
  'not planned': 'idle',
  runs: 'run',
  ahead: 'idle',
};

const length = ([from, to]: Span) => to - from;

function outcomeOf(plan: Span | null, real: Span | null, runs: boolean, now: number): Outcome {
  if (runs) return 'runs';
  if (!plan) return 'not planned';
  if (!real) return plan[1] <= now ? 'not done' : 'ahead';
  if (length(real) < length(plan) * 0.75) return 'cut short';
  return real[0] - plan[0] > SLACK || real[1] - plan[1] > SLACK ? 'late' : 'on time';
}

/** The day as it stands at `now`. What lies ahead is never shown as happened. */
export function dayAt(items: readonly DayItem[], now: number): DayBlock[] {
  return items.flatMap((item) => {
    const begun = item.real && item.real[0] <= now ? item.real : null;
    if (!begun && !item.plan) return [];
    const runs = begun !== null && begun[1] > now;
    const real: Span | null = begun && [begun[0], Math.min(begun[1], now)];
    return [
      {
        ...item,
        real,
        outcome: outcomeOf(item.plan, begun, runs, now),
        slip: begun && item.plan ? Math.round((begun[0] - item.plan[0]) * 60) : 0,
      },
    ];
  });
}

/** Each way of not arriving has a length of its own, so it reads without colour. */
const REACH = { ahead: 0.75, 'not done': 0.5, 'cut short': 0.35, runs: 0.2 } as const;

export interface Thread {
  from: number;
  to: number;
  /** How far down it gets: 1 reaches what happened, and only that. Less hangs in the air. */
  reach: number;
}

/** One thread for five planned minutes. Upright is on time, leaning is late, a short one was never done. */
export function threads({ plan, real, outcome }: DayBlock, now: number): Thread[] {
  if (!plan) return [];
  const count = Math.max(1, Math.round(length(plan) / STRING));
  return Array.from({ length: count + 1 }, (_, index) => {
    const share = index / count;
    const from = plan[0] + share * length(plan);
    if (!real)
      return { from, to: from, reach: outcome === 'ahead' ? REACH.ahead : REACH['not done'] };
    if (outcome === 'cut short') {
      const to = real[0] + share * length(plan);
      return to <= real[1] ? { from, to, reach: 1 } : { from, to: from, reach: REACH['cut short'] };
    }
    if (outcome === 'runs') {
      const to = real[0] + share * length(plan);
      return to <= now ? { from, to, reach: 1 } : { from, to: from, reach: REACH.runs };
    }
    return { from, to: real[0] + share * length(real), reach: 1 };
  });
}

export function clock(hour: number): string {
  const minutes = Math.round(hour * 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

const span = (value: Span) => `${clock(value[0])} to ${clock(value[1])}`;

/** The whole truth of one block in words. */
export function blockWords({ plan, real, outcome, slip }: DayBlock): string {
  const planned = plan ? `planned ${span(plan)}` : 'not planned';
  if (outcome === 'ahead') return `${planned}, still ahead`;
  if (!real) return `${planned}, not done`;
  const began = slip > 10 ? `, ${slip} min late` : '';
  if (outcome === 'runs') return `${planned}, runs since ${clock(real[0])}${began}`;
  return `${planned}, happened ${span(real)}${began}${outcome === 'cut short' ? ', cut short' : ''}`;
}

const SHORT: Partial<Record<Outcome, string>> = { 'cut short': 'cut', 'not planned': 'added' };

/** The tag on a block: what went different, in the longest words that have room. */
export function blockTag({ outcome, slip, plan, real }: DayBlock, room = Infinity): string | null {
  const late = slip > 10 ? slip : plan && real ? Math.round((real[1] - plan[1]) * 60) : 0;
  const words = outcome === 'late' ? [`+${late} min`, `+${late}`] : [outcome, SHORT[outcome] ?? ''];
  return words.find((word) => word && word.length <= room) ?? null;
}

export type Tally = Record<Outcome, number>;

export function tally(blocks: readonly DayBlock[]): Tally {
  const counts: Tally = {
    'on time': 0,
    late: 0,
    'cut short': 0,
    'not done': 0,
    'not planned': 0,
    runs: 0,
    ahead: 0,
  };
  for (const block of blocks) counts[block.outcome] += 1;
  return counts;
}

/** The day in one sentence, from the blocks alone. */
export function dayWords(blocks: readonly DayBlock[]): string {
  const counts = tally(blocks);
  const planned = blocks.filter((block) => block.plan).length;
  if (!planned) return 'No plan is recorded for today.';
  const past = planned - counts.ahead - blocks.filter((b) => b.plan && b.outcome === 'runs').length;
  // Early in the day what comes next says more than a score over one plan.
  if (past <= counts.ahead) {
    const [next] = blocks
      .filter((block) => block.outcome === 'ahead')
      .sort((a, b) => a.plan![0] - b.plan![0]);
    return next
      ? `${counts.ahead} of ${planned} plans lie ahead. ${next.title} is next, at ${clock(next.plan![0])}.`
      : 'Every plan of the day runs now.';
  }
  const worst = blocks.filter((b) => b.outcome === 'late').sort((a, b) => b.slip - a.slip)[0];
  const missed = blocks.filter((block) => block.outcome === 'not done');
  return [
    `${counts['on time']} of ${past} plans went on time.`,
    worst && worst.slip > 10 ? `${worst.title} began ${worst.slip} min late.` : '',
    missed.length === 1 ? `${missed[0]!.title} was not done.` : '',
    missed.length > 1 ? `${missed.length} were not done.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
