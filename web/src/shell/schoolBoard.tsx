import { useMemo } from 'react';
import {
  SCHOOL_TIMETABLE,
  schoolBlockMinutes,
  schoolCompareDue,
  schoolDueDate,
  schoolFormatDue,
  type SchoolDaySchedule,
  type SchoolDueItem,
} from '../data/school';
import { useOptionalDomains } from '../data/domainsStore';
import {
  SCHOOL_SAMPLE,
  SchoolStation,
  type SchoolBoardRow,
  type SchoolStationProps,
  type SchoolWeek,
} from '../stations/school';

export type { SchoolBoardRow, SchoolRowProvenance } from '../stations/school';

/** Local example rows stay fixture-labelled; School never reads Brightspace in this build. */
export function buildSchoolBoardRows(
  items: readonly SchoolDueItem[],
  today: Date = new Date(),
): SchoolBoardRow[] {
  return items
    .filter((item) => !item.done)
    .slice()
    .sort((a, b) => schoolCompareDue(a, b, today))
    .map((item) => {
      const due = schoolDueDate(item, today);
      return {
        id: item.id,
        course: item.course,
        meta: item.meta,
        title: item.text,
        dueLabel: due ? `Due ${schoolFormatDue(due)}` : 'No due date',
        dueDay: due ? due.getTime() : null,
        provenance: item.origin === 'fixture' ? 'example' : 'local',
      };
    });
}

export function buildSchoolWeek(timetable: readonly SchoolDaySchedule[]): SchoolWeek {
  return Object.fromEntries(
    timetable.map(({ day, blocks }) => [
      day,
      blocks.flatMap(({ course, kind, room, time }) => {
        const minutes = schoolBlockMinutes(time);
        return minutes ? [{ course, kind, room, ...minutes }] : [];
      }),
    ]),
  );
}

const WEEK = buildSchoolWeek(SCHOOL_TIMETABLE);

/** Connects local School rows from the domain store without importing data inside the station. */
export function SchoolStationHost(props: SchoolStationProps) {
  const domains = useOptionalDomains();
  const rows = useMemo(() => (domains ? buildSchoolBoardRows(domains.schoolDueItems) : []), [domains]);
  const practice = useMemo(
    () => (domains ? buildSchoolBoardRows(domains.schoolBoardExtras) : []),
    [domains],
  );
  const doneIds = useMemo(
    () =>
      (domains?.schoolDueItems ?? [])
        .filter((item) => item.done && item.origin === 'fixture')
        .map((item) => item.id),
    [domains],
  );
  return (
    <SchoolStation
      sample={SCHOOL_SAMPLE}
      week={WEEK}
      {...props}
      rows={rows}
      practice={practice}
      doneIds={doneIds}
    />
  );
}
