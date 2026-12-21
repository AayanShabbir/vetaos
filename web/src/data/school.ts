export interface SchoolBlock {
  course: string;
  time: string;
  kind: string;
  room: string;
}

export interface SchoolDaySchedule {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
  blocks: readonly SchoolBlock[];
}

export type SchoolItemOrigin = 'fixture' | 'local';

export interface SchoolDueItem {
  id: string;
  course: string;
  text: string;
  meta: string;
  done: boolean;
  dueOffset?: number;
  dueDate?: string;
  /** Trusted provenance from the data path; imported snapshots have this stripped. */
  origin?: SchoolItemOrigin;
}

export const DAY_NAMES: Record<string, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
};

export const SCHOOL_TIMETABLE: readonly SchoolDaySchedule[] = [
  {
    day: 'Mon',
    blocks: [
      { course: 'CHEM-107', time: '8:30–9:30a', kind: 'Lecture', room: 'LH 007' },
      { course: 'MATH-224/225', time: '9:45–11:15a', kind: 'Lecture', room: 'LH 011' },
      { course: 'CHEM-107', time: '11:30a–2:30p', kind: 'Lab', room: 'S2 103' },
    ],
  },
  {
    day: 'Tue',
    blocks: [
      { course: 'PHYS-131', time: '9:45–10:45a', kind: 'ACT', room: 'S2 G54' },
      { course: 'PHYS-131', time: '3:15–4:45p', kind: 'Lecture', room: 'LH 002' },
      { course: 'PHIL-150', time: '5:00–6:30p', kind: 'Seminar', room: 'AC G014' },
    ],
  },
  {
    day: 'Wed',
    blocks: [
      { course: 'CHEM-107', time: '8:30–9:30a', kind: 'Lecture', room: 'LH 007' },
      { course: 'MATH-224/225', time: '9:45–11:15a', kind: 'Lecture', room: 'LH 011' },
      { course: 'PHYS-131', time: '12:15–1:15p', kind: 'DIS', room: 'CW 110' },
    ],
  },
  {
    day: 'Thu',
    blocks: [
      { course: 'PHYS-131', time: '3:15–4:45p', kind: 'Lecture', room: 'LH 002' },
      { course: 'PHIL-150', time: '5:00–6:30p', kind: 'Seminar', room: 'AC G014' },
      { course: 'CHEM-107', time: '7:15–9:15p', kind: 'Disc/Lab', room: 'RA 260' },
    ],
  },
  {
    day: 'Fri',
    blocks: [
      { course: 'CHEM-107', time: '8:30–9:30a', kind: 'Lecture', room: 'LH 007' },
      { course: 'MATH-224/225', time: '9:45–11:15a', kind: 'Lecture', room: 'LH 011' },
      { course: 'PHYS-131', time: '12:15–1:15p', kind: 'DIS', room: 'CW 110' },
      { course: 'PHYS-131', time: '2:45–3:45p', kind: 'Lecture', room: 'S1 149' },
    ],
  },
];

export const INITIAL_SCHOOL_DUE_ITEMS: readonly SchoolDueItem[] = [
  { id: 'sch-1', course: 'CHEM-107', text: 'CQ9 Reactions & Stoichiometry check', meta: 'CHEM-107 · Stoichiometry', done: false, dueOffset: -3, origin: 'fixture' },
  { id: 'sch-2', course: 'CHEM-107', text: 'Partial Lab Report 1 & 2 — Methods / Intro', meta: 'CHEM-107 · Lab Writeup', done: false, dueOffset: -1, origin: 'fixture' },
  { id: 'sch-3', course: 'CHEM-107', text: 'Lab-03 Quiz & Periodic Table Video Quiz', meta: 'CHEM-107 · Brightspace D2L', done: false, dueOffset: 1, origin: 'fixture' },
  { id: 'sch-4', course: 'PHYS-131', text: 'Exam 1 Study Sheet · Kinematics & Vectors', meta: 'PHYS-131 · Exam Prep', done: false, dueOffset: 0, origin: 'fixture' },
  { id: 'sch-5', course: 'PHYS-131', text: 'HW07–08 Energy (WebAssign)', meta: 'PHYS-131 · WebAssign', done: false, dueOffset: 2, origin: 'fixture' },
  { id: 'sch-6', course: 'MATH-224/225', text: 'Integral calculus prep', meta: 'MATH-224/225 · Sequence', done: false, dueOffset: 14, origin: 'fixture' },
  { id: 'sch-7', course: 'PHIL-150', text: 'Technology, Ethics & Policy reading brief', meta: 'PHIL-150 · Seminar', done: false, origin: 'fixture' },
];

export type SchoolCourseId = 'all' | 'CHEM-107' | 'PHYS-131' | 'MATH-224/225' | 'PHIL-150';

/** Chip order, verbatim from js/domains.js:12. */
export const KNOWN_COURSES: readonly SchoolCourseId[] = ['all', 'CHEM-107', 'PHYS-131', 'MATH-224/225', 'PHIL-150'];

/** Legacy course colours (domains.js:1632-1642) as token references. */
export const SCHOOL_COURSE_COLORS: Readonly<Record<string, string>> = {
  'CHEM-107': 'var(--apple-course-chem-107)',
  'PHYS-131': 'var(--apple-course-phys-131)',
  'MATH-224/225': 'var(--apple-course-math-224-225)',
  'PHIL-150': 'var(--apple-course-phil-150)',
  'CHEM-105': 'var(--apple-course-chem-105)',
  'CS-220': 'var(--apple-course-cs-220)',
};
export const SCHOOL_COURSE_FALLBACK = 'var(--apple-school-neutral)';

export function schoolCourseColor(course: string): string {
  return SCHOOL_COURSE_COLORS[course] ?? SCHOOL_COURSE_FALLBACK;
}

export type SchoolColumnKey = 'overdue' | 'week' | 'later' | 'done';
export type SchoolGlyphKind = 'overdue' | 'week' | 'later' | 'done' | 'calendar';
export interface SchoolColumnSpec {
  key: SchoolColumnKey;
  kind: SchoolGlyphKind;
  title: string;
  color: string;
  empty: string;
}

/** Verbatim from js/domains.js:1959-1964. Colours are tokens. */
export const SCHOOL_COLUMNS: readonly SchoolColumnSpec[] = [
  { key: 'overdue', kind: 'overdue', title: 'Overdue', color: 'var(--apple-system-red)', empty: 'Nothing overdue' },
  { key: 'week', kind: 'week', title: 'This Week', color: 'var(--apple-system-blue)', empty: 'Nothing this week' },
  { key: 'later', kind: 'later', title: 'Later', color: 'var(--apple-school-later)', empty: 'Nothing later' },
  { key: 'done', kind: 'done', title: 'Done', color: 'var(--apple-system-green)', empty: 'Nothing done' },
];

/** Verbatim from js/domains.js:1614-1630. Course order = insertion order. */
const SCHOOL_EXTRA_TITLES: Readonly<Record<string, readonly string[]>> = {
  'CHEM-107': ['Atomic structure problem set', 'Stoichiometry corrections', 'Limiting reagent worksheet', 'Solution concentration practice', 'Thermochemistry lab notes', 'Calorimetry analysis', 'Gas laws practice', 'Molecular geometry models', 'Bond polarity worksheet', 'Equilibrium calculations', 'Acid-base titration prep', 'Titration lab report', 'Solubility rules review', 'Electrochemistry worksheet', 'Reaction rates discussion', 'Final lab notebook'],
  'PHYS-131': ['Motion graphs practice', 'Vector components worksheet', 'Projectile motion lab', 'Newton’s laws problems', 'Friction experiment analysis', 'Work and energy worksheet', 'Conservation of energy lab', 'Momentum practice', 'Collision lab report', 'Rotational motion problems', 'Torque discussion', 'Angular momentum review', 'Oscillations worksheet', 'Wave properties lab', 'Electric fields practice', 'Final formula review'],
  'MATH-224/225': ['Limits and continuity review', 'Derivative rules practice', 'Implicit differentiation', 'Related rates problems', 'Optimization worksheet', 'Integration techniques', 'Area between curves', 'Volumes of revolution', 'Sequences and series', 'Convergence tests', 'Taylor polynomial practice', 'Parametric curves', 'Partial derivatives', 'Multiple integrals', 'Vector fields review', 'Final exam practice'],
  'PHIL-150': ['Argument structure notes', 'Validity and soundness', 'Plato reading response', 'Aristotle discussion', 'Descartes reflection', 'Empiricism comparison', 'Hume reading notes', 'Kant discussion questions', 'Utilitarianism response', 'Virtue ethics outline', 'Free will position paper', 'Justice reading notes', 'Moral responsibility debate', 'Ethics essay draft', 'Peer feedback revision', 'Final essay submission'],
};

export function makeSchoolExtras(): SchoolDueItem[] {
  const out: SchoolDueItem[] = [];
  Object.entries(SCHOOL_EXTRA_TITLES).forEach(([course, titles], courseIndex) => {
    titles.forEach((text, index) => {
      const dueOffset =
        index < 8
          ? -28 + index * 3 + courseIndex
          : index < 12
            ? (index - 8) * 2 + courseIndex
            : 8 + (index - 12) * 4 + courseIndex;
      out.push({
        id: `sch-${8 + courseIndex * titles.length + index}`,
        course,
        text,
        meta: course,
        done: index < 4,
        dueOffset,
        origin: 'fixture',
      });
    });
  });
  return out;
}

/** School-only rows (ids sch-8..sch-71). Never counted in Life. */
export const SCHOOL_BOARD_EXTRAS: readonly SchoolDueItem[] = makeSchoolExtras();

export function schoolStart(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function schoolDueDate(item: SchoolDueItem, today: Date): Date | null {
  if (typeof item.dueOffset === 'number' && Number.isFinite(item.dueOffset)) {
    const due = schoolStart(today);
    due.setDate(due.getDate() + item.dueOffset);
    return due;
  }
  if (item.dueDate) {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.dueDate);
    if (dateOnly) {
      const year = Number(dateOnly[1]);
      const month = Number(dateOnly[2]) - 1;
      const day = Number(dateOnly[3]);
      const due = new Date(year, month, day);
      if (due.getFullYear() !== year || due.getMonth() !== month || due.getDate() !== day) {
        return null;
      }
      return schoolStart(due);
    }
    const parsed = new Date(item.dueDate);
    if (!Number.isNaN(parsed.getTime())) return schoolStart(parsed);
  }
  return null;
}

/** Legacy byDue comparator: null due dates sort last. */
export function schoolCompareDue(a: SchoolDueItem, b: SchoolDueItem, today: Date): number {
  const ad = schoolDueDate(a, today);
  const bd = schoolDueDate(b, today);
  if (!ad && !bd) return 0;
  if (!ad) return 1;
  if (!bd) return -1;
  return ad.getTime() - bd.getTime();
}

export function schoolColumnKey(item: SchoolDueItem, today: Date): SchoolColumnKey {
  if (item.done) return 'done';
  const due = schoolDueDate(item, today);
  if (!due) return 'later';
  const start = schoolStart(today);
  if (due < start) return 'overdue';
  const weekEnd = new Date(start);
  weekEnd.setDate(weekEnd.getDate() + 7);
  if (due < weekEnd) return 'week';
  return 'later';
}

export function schoolFormatDue(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Board filter: course chip and free-text query over text + course. */
export function schoolFilterItems(
  items: readonly SchoolDueItem[],
  course: SchoolCourseId,
  query: string,
): SchoolDueItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (course !== 'all' && item.course !== course) return false;
    if (!q) return true;
    return (item.text + ' ' + item.course).toLowerCase().includes(q);
  });
}

/** Up Next: up to 3 open dated items, unique due days, future first (domains.js:1966-1983). */
export function schoolUpNextItems(visible: readonly SchoolDueItem[], today: Date): SchoolDueItem[] {
  const start = schoolStart(today);
  const ranked = visible
    .flatMap((item) => {
      const due = item.done ? null : schoolDueDate(item, today);
      return due ? [{ item, due }] : [];
    })
    .sort((a, b) => a.due.getTime() - b.due.getTime());
  const future = ranked.filter((entry) => entry.due.getTime() >= start.getTime());
  const pool = future.length ? future : ranked;
  const seenDays = new Set<number>();
  const next: SchoolDueItem[] = [];
  for (const entry of pool) {
    if (next.length >= 3) break;
    const key = entry.due.getTime();
    if (seenDays.has(key)) continue;
    seenDays.add(key);
    next.push(entry.item);
  }
  return next;
}
