import { describe, expect, it } from 'vitest';
import { DEMO_ACTIVITY } from '../../../data/fitness';
import { INITIAL_LIFE_TASKS, INITIAL_ROUTINE_ANCHORS } from '../../../data/life';
import { DEMO_MONEY_PAPER, moneyQuote } from '../../../data/money';
import { INITIAL_SCHOOL_DUE_ITEMS } from '../../../data/school';
import { GITHUB_SAMPLE } from '../../engine/github/githubSample';
import type { Ask, Inbox } from '../../inbox/asks';
import { buildBrief, minutesOf, MOST_LINES, phaseAt, type BriefInput } from '../brief';

const at = (hour: number, day = 25) => new Date(2026, 11, day, hour, 0);
const ask = {
  id: 'plan:P-05',
  origin: 'Plan',
  title: 'Define export contract',
  question: 'Send it?',
  holds: [{ id: 'P-06' }, { id: 'P-07' }],
  state: 'sample',
  place: { path: '/engine/plan' },
} as unknown as Ask;
const inbox = (asks: Ask[] = [ask]): Inbox => ({
  asks,
  readers: [],
  source: { state: 'sample', asOf: null },
});
const input = (over: Partial<BriefInput> = {}): BriefInput => ({
  now: at(7),
  phase: 'morning',
  inbox: inbox(),
  pulls: GITHUB_SAMPLE.pulls,
  pullState: 'sample',
  school: INITIAL_SCHOOL_DUE_ITEMS,
  tasks: INITIAL_LIFE_TASKS,
  routine: INITIAL_ROUTINE_ANCHORS,
  activity: DEMO_ACTIVITY,
  holdings: DEMO_MONEY_PAPER.holdings,
  quote: moneyQuote,
  ...over,
});
const quiet = (over: Partial<BriefInput> = {}) =>
  input({
    inbox: inbox([]),
    pulls: [],
    school: [],
    tasks: [],
    routine: [],
    activity: [],
    holdings: {},
    // A Saturday, so no class follows today or tomorrow.
    now: at(12, 26),
    ...over,
  });
const ids = (over: Partial<BriefInput> = {}) =>
  buildBrief(input(over)).lines.map((line) => line.id);

describe('the lines', () => {
  it('are at most seven, and what is left out is said', () => {
    // One more thing than fits, in the morning too.
    const school = [...INITIAL_SCHOOL_DUE_ITEMS, { ...INITIAL_SCHOOL_DUE_ITEMS[0]!, id: 'sch-x', dueOffset: 1 }];
    for (const phase of ['morning', 'night'] as const) {
      const { lines, left } = buildBrief(input({ phase, school, now: at(phase === 'night' ? 21 : 7) }));
      expect(lines).toHaveLength(MOST_LINES);
      expect(left.length).toBeGreaterThan(0);
      expect(new Set([...lines, ...left].map((line) => line.id)).size).toBe(
        lines.length + left.length,
      );
    }
  });

  it('put decisions first in the morning and what is due first at night', () => {
    expect(ids()[0]).toBe('inbox:waiting');
    expect(ids({ phase: 'night', now: at(21) })[0]).toBe('school:today');
  });

  it('all open a source, and all carry a word beside the colour', () => {
    const { lines, left } = buildBrief(input({ phase: 'night', now: at(21) }));
    for (const line of [...lines, ...left]) {
      expect(line.place.path).toMatch(/^\//);
      expect(line.word).not.toBe('');
    }
  });

  it('use red only for a failed check, never for late work or a falling price', () => {
    const falling = () => ({ ...moneyQuote('NVDA'), changePct: -6 });
    const { lines, left } = buildBrief(input({ quote: falling }));
    const red = [...lines, ...left].filter((line) => line.tone === 'fail');
    expect(red.map((line) => line.module)).toEqual(['GitHub']);
    expect([...lines, ...left].find((line) => line.module === 'Money')).toMatchObject({
      tone: 'wait',
    });
    expect(lines.find((line) => line.id === 'school:late')).toMatchObject({
      tone: 'wait',
      word: 'late',
    });
  });

  it('say not known when the Inbox could not be read, never zero', () => {
    const unread: Inbox = {
      asks: [],
      readers: [],
      source: { state: 'unknown', asOf: null, reason: 'No answer.' },
    };
    const line = buildBrief(quiet({ inbox: unread })).lines[0]!;
    expect(line).toMatchObject({ id: 'inbox:unknown', state: 'unknown', note: 'No answer.' });
    expect(line.text).not.toMatch(/\d/);
  });

  it('are none on a quiet day', () => {
    expect(buildBrief(quiet())).toEqual({ lines: [], left: [], first: null });
  });

  it('name the next class that has not begun', () => {
    const text = (now: Date) =>
      buildBrief(quiet({ now })).lines.find((line) => line.id === 'school:class')?.text;
    expect(text(at(7))).toBe('TIDE-101 Lecture at 10:00a');
    expect(text(at(11))).toBe('MAPS-210 Lecture at 11:30a');
    // Friday evening: no class on Saturday. Sunday evening: Monday's first.
    expect(text(at(20))).toBeUndefined();
    expect(text(at(20, 27))).toBe('TIDE-101 Lecture at 10:00a');
  });
});

describe('the first step', () => {
  const first = (over: Partial<BriefInput>) => buildBrief(input(over)).first;

  it('frees the agents first in the morning', () => {
    expect(first({})).toMatchObject({ title: 'Define export contract', button: 'Open in Plan' });
    expect(first({})!.reason).toContain('2 tasks');
  });

  it('finishes what is due today first at night', () => {
    expect(first({ phase: 'night', now: at(21) })!.reason).toBe('It is due before the day ends.');
  });

  it('takes own work when no decision holds other work', () => {
    const free = { ...ask, holds: [] };
    expect(first({ inbox: inbox([free]) })!.button).toBe('Open in Life');
    expect(buildBrief(quiet({ inbox: inbox([free]) })).first!.title).toBe(ask.title);
  });
});

it('reads the times of the timetable', () => {
  expect([minutesOf('8:30a'), minutesOf('12:15p'), minutesOf('12:05a'), minutesOf('late')]).toEqual(
    [510, 735, 5, null],
  );
});

it('turns from morning to night at three, and stays night until four', () => {
  expect([3, 4, 14, 15, 23].map((hour) => phaseAt(at(hour)))).toEqual([
    'night',
    'morning',
    'morning',
    'night',
    'night',
  ]);
});
