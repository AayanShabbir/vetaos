import {
  SCHOOL_BOARD_EXTRAS,
  INITIAL_SCHOOL_DUE_ITEMS,
  KNOWN_COURSES,
  SCHOOL_TIMETABLE,
  schoolBlockMinutes,
} from '../../../data/school';
import { buildSchoolBoardRows, buildSchoolWeek } from '../../../shell/schoolBoard';
import {
  addDays,
  clock,
  dayPosition,
  dayStart,
  descent,
  hoursByTask,
  isFull,
  laterTasks,
  leadDays,
  makePlan,
  nextBlocks,
  nextExam,
  shortName,
  toTask,
  uncounted,
  untilText,
  wrapName,
  type PlanRules,
  type SchoolTask,
} from '../model';
import { plateSide } from '../Runway';
import { SCHOOL_SAMPLE } from '../schoolSample';

const NOW = new Date(2026, 11, 7, 8, 0).getTime(); // a Monday
const HOUR = 3_600_000;

const RULES: PlanRules = { from: 540, to: 1020, dayCap: 4, practiceHours: 0.5, busy: [] };

function task(id: string, days: number | null, hours: number | null, patch: Partial<SchoolTask> = {}): SchoolTask {
  return {
    id,
    course: 'TIDE-101',
    title: id,
    meta: '',
    dueLabel: '',
    provenance: 'example',
    due: days === null ? null : addDays(dayStart(NOW), days) + 17 * HOUR,
    timeKnown: true,
    weight: 10,
    hours,
    exam: false,
    practice: false,
    ...patch,
  };
}

const hoursOf = (blocks: ReadonlyArray<{ start: number; end: number }>) =>
  blocks.reduce((sum, block) => sum + (block.end - block.start) / HOUR, 0);

describe('School plan', () => {
  it('fits blocks into free hours only, and never past the landing', () => {
    const week = { Mon: [{ course: 'X', kind: 'Lecture', room: 'Y', start: 600, end: 720 }] };
    const plan = makePlan([task('a', 0, 3)], week, RULES, NOW);
    expect(plan.blocks.map((block) => `${clock(block.start)}-${clock(block.end)}`)).toEqual([
      '09:00-10:00',
      '12:00-14:00',
    ]);
    expect(plan.short).toEqual({});
    expect(plan.crunch).toBeNull();
  });

  it('says how many hours do not fit, and names the full days as the crunch', () => {
    const plan = makePlan([task('a', 1, 6), task('b', 2, 9)], {}, RULES, NOW);
    expect(hoursOf(plan.blocks)).toBe(12);
    expect(plan.short).toEqual({ b: 3 });
    expect(plan.crunch).toMatchObject({ need: 15, free: 12, short: 3 });
    expect(dayPosition(plan.crunch!.from, dayStart(NOW))).toBe(0);
    expect(dayPosition(plan.crunch!.to, dayStart(NOW))).toBe(2);
  });

  it('does not count days without a free hour behind the last full day as a crunch', () => {
    const lesson = [{ course: 'X', kind: 'Lecture', room: 'Y', start: 540, end: 1020 }];
    const week = { Tue: lesson, Wed: lesson };
    const nine = addDays(dayStart(NOW), 1) + 9 * HOUR;
    const one = makePlan([task('a', 1, 1, { due: nine })], week, { ...RULES, dayCap: 1 }, NOW);
    expect(one.days.slice(0, 3).map((day) => [day.usable, day.planned])).toEqual([[1, 1], [0, 0], [0, 0]]);
    expect(one.crunch).toBeNull();

    // Work that does not fit still ends its crunch on the last day that has work.
    const more = makePlan([task('a', 1, 3, { due: nine })], week, { ...RULES, dayCap: 1 }, NOW);
    expect(more.crunch).toMatchObject({ short: 2 });
    expect(dayPosition(more.crunch!.to, dayStart(NOW))).toBe(1);
  });

  it('starts work earlier before it calls it short', () => {
    // Three hours normally start two days before; the days before the landing are taken.
    const plan = makePlan([task('a', 6, 24), task('b', 7, 3)], {}, RULES, NOW);
    expect(leadDays(3)).toBe(2);
    expect(plan.short).toEqual({});
  });

  it('leaves a moved block empty and plans around it', () => {
    const first = makePlan([task('a', 1, 2)], {}, RULES, NOW);
    const again = makePlan([task('a', 1, 2)], {}, RULES, NOW, [first.blocks[0]!]);
    expect(again.blocks[0]!.start).toBeGreaterThanOrEqual(first.blocks[0]!.end);
    expect(hoursOf(again.blocks)).toBe(2);
  });

  it('counts worked minutes, and gives practice only what graded work leaves', () => {
    expect(makePlan([task('a', 1, 2)], {}, RULES, NOW, [], { a: 30 }).left.a).toBe(1.5);
    const drill = task('drill', 0, 1, { practice: true, weight: null });
    const plan = makePlan([drill, task('a', 0, 4)], {}, RULES, NOW);
    expect(plan.blocks.every((block) => block.taskId === 'a')).toBe(true);
    expect(plan.short).toEqual({});
  });

  it('keeps unknown out of the forecast: no date, or no hours', () => {
    const plan = makePlan([task('a', null, 2), task('b', 1, null)], {}, RULES, NOW);
    expect(plan.blocks).toEqual([]);
    expect(plan.left).toEqual({});
  });

  it('never gives sample facts to a row the owner added', () => {
    const row = {
      id: 'sch-1', course: 'ZZ-900', meta: '', title: 'Mine', dueLabel: '', dueDay: dayStart(NOW), provenance: 'local' as const,
    };
    expect(toTask(row, SCHOOL_SAMPLE)).toMatchObject({ weight: null, hours: null, timeKnown: false });
  });

  it('falls to the ground only when all the work is planned', () => {
    const fits = task('a', 2, 3);
    const line = descent(fits, makePlan([fits], {}, RULES, NOW));
    expect(line[0]!.hours).toBe(3);
    expect(line[line.length - 1]!.hours).toBe(0);
    const long = task('b', 0, 6);
    const stops = descent(long, makePlan([long], {}, RULES, NOW));
    expect(stops[stops.length - 1]!.hours).toBe(2);
  });

  it('draws a plate with an area that follows the weight', () => {
    expect(plateSide(25, 50)).toBe(50);
    expect(plateSide(6.25, 50)).toBe(25);
    expect(plateSide(null, 50)).toBe(16);
  });

  it('says a time left in the two largest units', () => {
    expect(untilText(26 * HOUR + 60_000)).toBe('1 d 2 h');
    expect(untilText(80 * 60_000)).toBe('1 h 20 min');
    expect(untilText(-5)).toBe('0 min');
  });
});

describe('School sample data', () => {
  const rows = buildSchoolBoardRows(INITIAL_SCHOOL_DUE_ITEMS, new Date(NOW));

  it('has one set of weights, courses and dates in the store and in the course plans', () => {
    const pieces = SCHOOL_SAMPLE.courses.flatMap((course) =>
      course.pieces.map((piece) => ({ ...piece, course: course.id })),
    );
    for (const item of INITIAL_SCHOOL_DUE_ITEMS) {
      if (item.dueOffset === undefined) continue;
      expect(pieces.find((piece) => piece.taskId === item.id)).toMatchObject({
        title: item.text,
        course: item.course,
        offset: item.dueOffset,
        weight: SCHOOL_SAMPLE.facts[item.id]!.weight,
      });
    }
    for (const course of SCHOOL_SAMPLE.courses) {
      const total = course.pieces.reduce((sum, piece) => sum + piece.weight, 0);
      expect(total, course.id).toBeLessThanOrEqual(100);
    }
  });

  it('uses made-up courses only, and every class time can be read', () => {
    const courses = new Set(KNOWN_COURSES.filter((course) => course !== 'all') as string[]);
    for (const item of [...INITIAL_SCHOOL_DUE_ITEMS, ...SCHOOL_BOARD_EXTRAS]) {
      expect(courses.has(item.course), item.id).toBe(true);
    }
    for (const day of SCHOOL_TIMETABLE) {
      for (const block of day.blocks) {
        expect(courses.has(block.course)).toBe(true);
        expect(schoolBlockMinutes(block.time), block.time).not.toBeNull();
      }
    }
    expect(schoolBlockMinutes('11:30a–1:00p')).toEqual({ start: 690, end: 780 });
    expect(schoolBlockMinutes('11:30–1:00p')).toEqual({ start: 690, end: 780 });
    expect(schoolBlockMinutes('soon')).toBeNull();
  });

  it('shows a crunch, with three different tasks as the next actions', () => {
    const tasks = rows.map((row) => toTask(row, SCHOOL_SAMPLE));
    const plan = makePlan(
      [...tasks, ...laterTasks(SCHOOL_SAMPLE.courses, NOW)],
      buildSchoolWeek(SCHOOL_TIMETABLE),
      SCHOOL_SAMPLE.rules,
      NOW,
    );
    expect(plan.crunch!.short).toBeGreaterThan(0);
    expect(new Set(nextBlocks(plan, tasks).map((next) => next.task.id)).size).toBe(3);
  });

  it('does not call a day full, or a crunch, when no work is in it', () => {
    // Half an hour a day is free, and nothing is due.
    const narrow: PlanRules = { ...RULES, from: 540, to: 570 };
    const plan = makePlan([], {}, narrow, NOW);
    expect(plan.days[1]).toMatchObject({ usable: 0.5, planned: 0 });
    expect(isFull(plan.days[1]!)).toBe(false);
    expect(plan.crunch).toBeNull();
  });

  it('takes the first exam ahead, and only one of the example rows', () => {
    const exams = [
      { taskId: 'past', topics: [] },
      { taskId: 'far', topics: [] },
      { taskId: 'near', topics: [] },
      { taskId: 'mine', topics: [] },
    ];
    const tasks = [
      task('past', -1, 1),
      task('far', 9, 1),
      task('near', 3, 1),
      task('mine', 1, null, { provenance: 'local' }),
    ];
    expect(nextExam(exams, tasks, NOW)?.task.id).toBe('near');
    expect(nextExam(exams, [tasks[0]!, tasks[3]!], NOW)).toBeNull();
  });

  it('counts dated tasks without hours, and sums the planned hours by task', () => {
    const tasks = [task('a', 2, 3), task('b', 2, null), task('c', null, null)];
    expect(uncounted(tasks)).toBe(1);
    const plan = makePlan(tasks, {}, RULES, NOW);
    expect(hoursByTask(plan, dayStart(NOW), addDays(dayStart(NOW), 7))).toEqual([
      { id: 'a', planned: 3, left: 3, short: 0 },
    ]);
  });

  it('shortens a name at its colon or at a word, never inside one', () => {
    expect(shortName('Map 5: Isle of Nowhere', 30)).toBe('Map 5: Isle of Nowhere');
    expect(shortName('Map 5: Isle of Nowhere', 12)).toBe('Map 5');
    expect(shortName('Box kite build report', 12)).toBe('Box kite…');
    // A word that ends where the room ends is whole, so it stays.
    expect(shortName('Box kite build report', 15)).toBe('Box kite build…');
    expect(shortName('Estuary', 5)).toBe('Estu…');
    expect(wrapName('Map 5: Isle of Nowhere', 18)).toEqual(['Map 5: Isle of', 'Nowhere']);
  });
});
