import type { SourceState } from '../../components/deck';
import type { Tone } from '../../components/kit/kit';
import type { ActivityRingItem } from '../../data/fitness';
import { getTodaySchedule, splitScheduleStart, type LifeChecklistItem } from '../../data/life';
import type { MoneyHolding, MoneyQuote } from '../../data/money';
import {
  SCHOOL_TIMETABLE,
  schoolDueDate,
  schoolStart,
  type SchoolDueItem,
} from '../../data/school';
import type { Pull } from '../engine/github/githubContract';
import { pullKey, pullStatus } from '../engine/github/pullStatus';
import {
  holdsOf,
  holdWords,
  isComplete,
  openLabel,
  plural,
  pullPlace,
  schoolPlace,
  waitWords,
  type Ask,
  type Inbox,
  type Place,
} from '../inbox/asks';

/* What matters today, by fixed rules. No model: the same stores always give the same page. */

export type Phase = 'morning' | 'night';
export const MOST_LINES = 7;
export const INBOX_PATH = '/inbox';
const DAY_TURNS_AT = 15;
const NIGHT_ENDS_AT = 4;
/** A held stock says something from this much in a day. */
const STOCK_MOVE = 3;
const DAY_MS = 86_400_000;

export interface Line {
  id: string;
  module: string;
  text: string;
  note: string;
  tone: Tone;
  /** The state in a word, so colour is never the only sign. */
  word: string;
  state: SourceState;
  /** When its own source was read. Null for a sample, or when that is not known. */
  asOf: string | null;
  /** Higher comes first. */
  weight: number;
  place: Place;
}

export interface FirstStep {
  title: string;
  reason: string;
  button: string;
  place: Place;
  state: SourceState;
  asOf: string | null;
}

/** A module that gave no answer. It gets a line, so that silence is not taken for calm. */
export interface Unread {
  name: string;
  reason: string;
  place: Place;
}

/** The stores of the owner's own day that only have samples so far. */
export interface OwnDay {
  school: readonly SchoolDueItem[];
  tasks: readonly LifeChecklistItem[];
  routine: readonly LifeChecklistItem[];
  activity: readonly ActivityRingItem[];
  holdings: Readonly<Record<string, MoneyHolding>>;
  quote: (symbol: string) => MoneyQuote;
}

export interface BriefInput {
  now: Date;
  phase: Phase;
  inbox: Inbox;
  /** Null when GitHub could not be read. */
  pulls: readonly Pull[] | null;
  pullState: SourceState;
  pullsAsOf: string | null;
  /** Null in the desktop app: a sample never stands beside real records. */
  own: OwnDay | null;
  /** Modules other than the Inbox that could not be read. */
  unread: readonly Unread[];
}
type OwnInput = Pick<BriefInput, 'now' | 'phase'> & OwnDay;

export interface Brief {
  lines: Line[];
  /** What the rules found but did not fit. It is said, not hidden. */
  left: Line[];
  first: FirstStep | null;
}

export function phaseAt(now: Date): Phase {
  const hour = now.getHours();
  return hour >= NIGHT_ENDS_AT && hour < DAY_TURNS_AT ? 'morning' : 'night';
}

const life = (id: string): Place => ({
  path: '/life',
  row: `[data-life-id="${id}"]`,
});
/** Opens the tab and picks no row: in Goals a press on a row ticks it off. */
const GOALS: Place = { path: '/life?life=goals' };

/** "2:30p" to minutes after midnight. */
export function minutesOf(time: string): number | null {
  const found = /^(\d{1,2}):(\d{2})([ap])$/.exec(time);
  if (!found) return null;
  return (Number(found[1]) % 12) * 60 + Number(found[2]) + (found[3] === 'p' ? 720 : 0);
}

const daysTo = (item: SchoolDueItem, now: Date): number | null => {
  const due = schoolDueDate(item, now);
  return due ? Math.round((due.getTime() - schoolStart(now).getTime()) / DAY_MS) : null;
};

function schoolLines(input: OwnInput): Line[] {
  const open = input.school
    .filter((item) => !item.done)
    .map((item) => ({ item, days: daysTo(item, input.now) }))
    .filter((entry): entry is { item: SchoolDueItem; days: number } => entry.days !== null)
    .sort((a, b) => a.days - b.days);
  const group = (id: string, list: typeof open, word: string, weight: number, tone: Tone) => {
    const [head] = list;
    if (!head) return [];
    const more = list.length - 1;
    return [
      {
        id: `school:${id}`,
        module: 'School',
        text: head.item.text,
        note: [
          head.item.course,
          ...(head.days < 0 ? [`${plural(-head.days, 'day')} late`] : []),
          ...(more ? [`${more} more ${word}`] : []),
        ].join(' · '),
        tone,
        word,
        state: 'sample' as const,
        asOf: null,
        weight,
        place: schoolPlace(head.item.id),
      },
    ];
  };
  const night = input.phase === 'night';
  return [
    ...group(
      'today',
      open.filter((e) => e.days === 0),
      'due today',
      night ? 95 : 85,
      'wait',
    ),
    ...group(
      'late',
      open.filter((e) => e.days < 0),
      'late',
      80,
      'wait',
    ),
    ...group(
      'tomorrow',
      open.filter((e) => e.days === 1),
      'due tomorrow',
      night ? 75 : 45,
      'idle',
    ),
  ];
}

/** The next class that has not begun: today, or in the evening tomorrow's first one. */
function classLine({ now }: OwnInput): Line[] {
  const minute = now.getHours() * 60 + now.getMinutes();
  for (const ahead of [0, 1]) {
    const day = new Date(now);
    day.setDate(day.getDate() + ahead);
    const plan = getTodaySchedule(day, SCHOOL_TIMETABLE);
    if (!plan.isToday) continue;
    const next = plan.day.blocks.find(
      (block) => ahead || (minutesOf(splitScheduleStart(block.time)) ?? -1) > minute,
    );
    if (!next) continue;
    return [
      {
        id: 'school:class',
        module: 'School',
        text: `${next.course} ${next.kind} at ${splitScheduleStart(next.time)}`,
        note: next.room,
        tone: 'idle',
        word: ahead ? 'tomorrow' : 'next class',
        state: 'sample',
        asOf: null,
        weight: 60,
        // School draws its classes on the runway, without a row of their own.
        place: schoolPlace(),
      },
    ];
  }
  return [];
}

function lifeLines({ phase, tasks, routine }: OwnInput): Line[] {
  const night = phase === 'night';
  const lines: Line[] = [];
  const open = tasks.filter((item) => !item.done);
  if (open[0]) {
    lines.push({
      id: 'life:tasks',
      module: 'Life',
      text: open[0].text,
      note: `${open.length} of ${tasks.length} tasks are open`,
      tone: 'idle',
      word: 'open',
      state: 'sample',
      asOf: null,
      weight: 55,
      place: GOALS,
    });
  }
  const left = routine.filter((item) => !item.done);
  if (night && left[0]) {
    lines.push({
      id: 'life:routine',
      module: 'Life',
      text: left[0].text,
      note: `${routine.length - left.length} of ${routine.length} routines are done`,
      tone: 'idle',
      word: 'open',
      state: 'sample',
      asOf: null,
      weight: 70,
      place: GOALS,
    });
  }
  return lines;
}

function fitnessLine({ phase, activity }: OwnInput): Line[] {
  // In the morning nobody has moved yet, so a short ring says nothing.
  if (phase === 'morning') return [];
  const short = activity
    .filter((ring) => ring.goal > 0 && ring.value < ring.goal)
    .sort((a, b) => a.value / a.goal - b.value / b.goal);
  const [worst] = short;
  if (!worst) return [];
  return [
    {
      id: 'fitness:rings',
      module: 'Fitness',
      text: `${worst.label} is ${worst.goal - worst.value} ${worst.unit} short of its goal`,
      note: `${worst.value} of ${worst.goal} ${worst.unit}`,
      tone: 'idle',
      word: 'open',
      state: 'sample',
      asOf: null,
      weight: 50,
      place: life('activity'),
    },
  ];
}

function moneyLine({ holdings, quote }: OwnInput): Line[] {
  const moved = Object.keys(holdings)
    .map(quote)
    .filter((item) => Math.abs(item.changePct) >= STOCK_MOVE)
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
  const [most] = moved;
  if (!most) return [];
  // A falling price is news, not a task and not a danger: steel, a shape and a word.
  const word = most.changePct > 0 ? 'rose' : 'fell';
  return [
    {
      id: `money:${most.symbol}`,
      module: 'Money',
      text: `${most.symbol} ${word} ${Math.abs(most.changePct).toFixed(2)}% in a day`,
      note: `${holdings[most.symbol]!.shares} shares on paper`,
      tone: 'idle',
      word,
      state: 'sample',
      asOf: null,
      weight: 40,
      place: life(`stock-${most.symbol}`),
    },
  ];
}

function engineLines({ inbox, pulls, pullState, pullsAsOf }: BriefInput): Line[] {
  const lines: Line[] = [];
  if (inbox.asks.length) {
    lines.push({
      id: 'inbox:waiting',
      module: 'Inbox',
      text: waitWords(inbox),
      note: holdWords(inbox.asks),
      tone: 'wait',
      word: 'waits',
      state: inbox.source.state,
      asOf: inbox.source.asOf,
      weight: 90,
      place: { path: INBOX_PATH },
    });
  } else if (inbox.source.state === 'unknown') {
    lines.push({
      id: 'inbox:unknown',
      module: 'Inbox',
      text: 'Not known if a decision waits for you',
      note: inbox.readers.length
        ? 'None of its modules answered'
        : (inbox.source.reason ?? 'Reason not given'),
      tone: 'idle',
      word: 'not known',
      state: 'unknown',
      asOf: null,
      weight: 90,
      place: { path: INBOX_PATH },
    });
  }
  const broken = (pulls ?? []).filter(
    (pull) => (pull.state === 'open' || pull.state === 'draft') && pullStatus(pull).tone === 'fail',
  );
  if (broken[0]) {
    const [pull] = broken;
    const checks = pull.checks.filter((check) => check.state === 'fail').map((c) => c.name);
    lines.push({
      id: `github:${pullKey(pull)}`,
      module: 'GitHub',
      text: `#${pull.number} ${pull.title.replace(/\s+/g, ' ')}`,
      note: [
        checks.length ? `${checks.join(', ')} failed` : 'It has conflicts',
        ...(broken.length > 1 ? [`${broken.length - 1} more`] : []),
      ].join(' · '),
      tone: checks.length ? 'fail' : 'wait',
      word: checks.length ? 'failed' : 'conflict',
      state: pullState,
      asOf: pullsAsOf,
      weight: 78,
      place: pullPlace(pull),
    });
  }
  return lines;
}

/** Claims no more about the other decisions than what was read and is recorded of them. */
function askStep(ask: Ask, inbox: Pick<Inbox, 'asks' | 'readers'>): FirstStep {
  const { asks } = inbox;
  const complete = isComplete(inbox);
  const held = holdsOf(ask);
  const why = held
    ? complete && asks.every((item) => item.holds)
      ? 'No other open decision holds more.'
      : 'No other is known to hold more.'
    : asks.length === 1
      ? complete
        ? 'It is the only decision that waits.'
        : 'It is the only decision found in what was read.'
      : ask.since
        ? 'None is known to wait longer.'
        : 'How long the decisions wait is not recorded.';
  return {
    title: ask.title,
    reason: `${held ? `Your answer lets ${plural(held, 'task')} go.` : ask.question} ${why}`,
    button: openLabel(ask.place),
    place: ask.place,
    state: ask.state,
    asOf: ask.asOf,
  };
}

const REASONS: Record<string, string> = {
  'school:today': 'It is due before the day ends.',
  'school:late': 'It is late, and nothing is due today.',
  'life:routine': 'Nothing is due or late. This closes the day.',
};

/** Morning: free the agents first, they work while the owner does. Night: what ends with the day first. */
export function firstStep(
  phase: Phase,
  inbox: Pick<Inbox, 'asks' | 'readers'>,
  lines: readonly Line[],
): FirstStep | null {
  const { asks } = inbox;
  const holding = asks.find((ask) => holdsOf(ask) > 0);
  const own = ['school:today', 'school:late', 'life:routine']
    .map((id) => lines.find((line) => line.id === id))
    .find((line) => line !== undefined);
  const mine: FirstStep | null = own
    ? {
        title: own.text,
        reason: REASONS[own.id]!,
        button: openLabel(own.place),
        place: own.place,
        state: own.state,
        asOf: own.asOf,
      }
    : null;
  const urgent = own?.id === 'school:today' ? mine : null;
  if (phase === 'night' && urgent) return urgent;
  if (holding) return askStep(holding, inbox);
  return mine ?? (asks[0] ? askStep(asks[0], inbox) : null);
}

const unreadLine = ({ name, reason, place }: Unread): Line => ({
  id: `unread:${name.toLowerCase()}`,
  module: name,
  text: `${name} was not read`,
  note: reason,
  tone: 'idle',
  word: 'not known',
  state: 'unknown',
  asOf: null,
  weight: 0,
  place,
});

export function buildBrief(input: BriefInput): Brief {
  const own = input.own && { now: input.now, phase: input.phase, ...input.own };
  const all = [
    ...engineLines(input),
    ...(own
      ? [
          ...schoolLines(own),
          ...classLine(own),
          ...lifeLines(own),
          ...fitnessLine(own),
          ...moneyLine(own),
        ]
      : []),
  ].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  const lines = all.slice(0, MOST_LINES);
  return {
    // What matters keeps its place. Only the room that is left tells what was not read.
    lines: [...lines, ...input.unread.slice(0, MOST_LINES - lines.length).map(unreadLine)],
    left: all.slice(MOST_LINES),
    first: firstStep(input.phase, input.inbox, all),
  };
}
