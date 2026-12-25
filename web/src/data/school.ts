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

/** Example week. Courses, rooms and times are made up and belong to no real school. */
export const SCHOOL_TIMETABLE: readonly SchoolDaySchedule[] = [
  {
    day: 'Mon',
    blocks: [
      { course: 'TIDE-101', time: '10:00–11:00a', kind: 'Lecture', room: 'Harbour Room' },
      { course: 'MAPS-210', time: '1:00–2:30p', kind: 'Lecture', room: 'Compass Room' },
      { course: 'TIDE-101', time: '3:00–5:00p', kind: 'Lab', room: 'Rock Pool Lab' },
    ],
  },
  {
    day: 'Tue',
    blocks: [
      { course: 'KITE-120', time: '10:00–11:00a', kind: 'Workshop', room: 'Kite Loft' },
      { course: 'KITE-120', time: '1:00–2:30p', kind: 'Lecture', room: 'Windmill Room' },
      { course: 'MYTH-130', time: '4:00–5:30p', kind: 'Seminar', room: 'Story Room' },
    ],
  },
  {
    day: 'Wed',
    blocks: [
      { course: 'TIDE-101', time: '10:00–11:00a', kind: 'Lecture', room: 'Harbour Room' },
      { course: 'MAPS-210', time: '1:00–2:30p', kind: 'Lecture', room: 'Compass Room' },
      { course: 'KITE-120', time: '3:00–4:00p', kind: 'Discussion', room: 'Kite Loft' },
    ],
  },
  {
    day: 'Thu',
    blocks: [
      { course: 'KITE-120', time: '1:00–2:30p', kind: 'Lecture', room: 'Windmill Room' },
      { course: 'MYTH-130', time: '4:00–5:30p', kind: 'Seminar', room: 'Story Room' },
      { course: 'TIDE-101', time: '7:00–8:00p', kind: 'Discussion', room: 'Harbour Room' },
    ],
  },
  {
    day: 'Fri',
    blocks: [
      { course: 'TIDE-101', time: '10:00–11:00a', kind: 'Lecture', room: 'Harbour Room' },
      { course: 'MAPS-210', time: '11:30a–1:00p', kind: 'Lecture', room: 'Compass Room' },
      { course: 'KITE-120', time: '2:00–3:00p', kind: 'Discussion', room: 'Kite Loft' },
      { course: 'KITE-120', time: '3:30–4:30p', kind: 'Lecture', room: 'Windmill Room' },
    ],
  },
];

/** "11:30a–1:00p" as minutes of the day. The start takes the end's half unless that puts it after the end. */
export function schoolBlockMinutes(time: string): { start: number; end: number } | null {
  const match = /^(\d{1,2}):(\d{2})([ap]?)–(\d{1,2}):(\d{2})([ap])$/.exec(time);
  if (!match) return null;
  const minutes = (hour: string, minute: string, half: string) =>
    (Number(hour) % 12) * 60 + Number(minute) + (half === 'p' ? 720 : 0);
  const end = minutes(match[4]!, match[5]!, match[6]!);
  let start = minutes(match[1]!, match[2]!, match[3] || match[6]!);
  if (start >= end && !match[3]) start -= 720;
  return start >= 0 && start < end ? { start, end } : null;
}

export const INITIAL_SCHOOL_DUE_ITEMS: readonly SchoolDueItem[] = [
  { id: 'sch-1', course: 'TIDE-101', text: 'Harbour log 3', meta: 'TIDE-101 · Field log', done: false, dueOffset: -1, origin: 'fixture' },
  { id: 'sch-2', course: 'KITE-120', text: 'Box kite build report', meta: 'KITE-120 · Lab report', done: false, dueOffset: 5, origin: 'fixture' },
  { id: 'sch-3', course: 'TIDE-101', text: 'Buoy sketches', meta: 'TIDE-101 · Drawing', done: false, dueOffset: -2, origin: 'fixture' },
  { id: 'sch-4', course: 'KITE-120', text: 'Wind diary check', meta: 'KITE-120 · Homework', done: false, dueOffset: 0, origin: 'fixture' },
  { id: 'sch-5', course: 'MAPS-210', text: 'Map 5: Isle of Nowhere', meta: 'MAPS-210 · Drawing', done: false, dueOffset: 6, origin: 'fixture' },
  { id: 'sch-6', course: 'MYTH-130', text: 'Exam 1: sea monsters', meta: 'MYTH-130 · Exam', done: false, dueOffset: 8, origin: 'fixture' },
  { id: 'sch-7', course: 'MYTH-130', text: 'Dragon reading brief', meta: 'MYTH-130 · Reading', done: false, origin: 'fixture' },
];

export type SchoolCourseId = 'all' | 'TIDE-101' | 'KITE-120' | 'MAPS-210' | 'MYTH-130';

/** Chip order. The courses are made up. */
export const KNOWN_COURSES: readonly SchoolCourseId[] = ['all', 'TIDE-101', 'KITE-120', 'MAPS-210', 'MYTH-130'];

/** Courses have no colour of their own: they are told apart by name and place. */
export const SCHOOL_COURSE_COLORS: Readonly<Record<string, string>> = {
  'TIDE-101': 'var(--text-secondary)',
  'KITE-120': 'var(--text-secondary)',
  'MAPS-210': 'var(--text-secondary)',
  'MYTH-130': 'var(--text-secondary)',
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

/** Colours are tokens. Late work waits for the owner, so it is amber and not red. */
export const SCHOOL_COLUMNS: readonly SchoolColumnSpec[] = [
  { key: 'overdue', kind: 'overdue', title: 'Overdue', color: 'var(--hv-status-attention)', empty: 'Nothing overdue' },
  { key: 'week', kind: 'week', title: 'This Week', color: 'var(--apple-system-blue)', empty: 'Nothing this week' },
  { key: 'later', kind: 'later', title: 'Later', color: 'var(--apple-school-later)', empty: 'Nothing later' },
  { key: 'done', kind: 'done', title: 'Done', color: 'var(--apple-system-green)', empty: 'Nothing done' },
];

/** Ungraded practice, 16 for each course. Course order = insertion order. */
const SCHOOL_EXTRA_TITLES: Readonly<Record<string, readonly string[]>> = {
  'TIDE-101': [
    'Moon phase chart', 'Rock pool sketch', 'Buoy bell practice', 'Low water walk notes',
    'Wave height worksheet', 'Sandbar profile', 'Foghorn timing drill', 'Harbour chart review',
    'Seaweed key practice', 'Current drift worksheet', 'Lighthouse range drill', 'Knot table review',
    'Storm tide problems', 'Estuary cross-section', 'Pier survey notes', 'Harbour log tidy-up',
  ],
  'KITE-120': [
    'Bridle knot practice', 'Spar weight table', 'Tail length trials', 'Paper folding drill',
    'Wind scale worksheet', 'Line tension practice', 'Delta kite sketch', 'Launch checklist',
    'Drag estimate practice', 'Reel gearing worksheet', 'Sail area problems', 'Gust diary',
    'Night kite lights plan', 'Lift angle practice', 'Kite train sketch', 'Repair kit review',
  ],
  'MAPS-210': [
    'Compass rose drawing', 'Scale bar practice', 'Contour line drill', 'Legend symbols sheet',
    'Island outline draft', 'Fold pattern practice', 'Hill shading trial', 'Grid reference drill',
    'Sea serpent ornaments', 'Coast tracing practice', 'Bearing worksheet', 'Paper ageing trial',
    'Imaginary border notes', 'Lettering practice', 'Cave plan sketch', 'Atlas index review',
  ],
  'MYTH-130': [
    'Giant family tree', 'Troll bridge notes', 'Riddle practice', 'Oracle quote sheet',
    'Phoenix timeline', 'Labyrinth sketch', 'Griffin comparison', 'Siren song notes',
    'Kraken source notes', 'Mermaid tale summary', 'Golden fleece map', 'Hydra logic practice',
    'Sphinx riddle set', 'Selkie reading notes', 'Trickster comparison', 'Quest outline',
  ],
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
        done: index < 8,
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

/** Null due dates sort last. */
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
