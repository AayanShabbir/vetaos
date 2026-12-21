import { useMemo } from 'react';
import {
  schoolCompareDue,
  schoolDueDate,
  schoolFormatDue,
  type SchoolDueItem,
} from '../data/school';
import { useOptionalDomains } from '../data/domainsStore';
import { SchoolStation, type SchoolStationProps } from '../stations/school';

export type SchoolRowProvenance = 'example' | 'local';

export interface SchoolBoardRow {
  id: string;
  course: string;
  meta: string;
  title: string;
  dueLabel: string;
  provenance: SchoolRowProvenance;
}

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
        provenance: item.origin === 'fixture' ? 'example' : 'local',
      };
    });
}

/** Connects local School fixture rows from the domain store without importing data inside the station. */
export function SchoolStationHost(props: SchoolStationProps) {
  const domains = useOptionalDomains();
  const rows = useMemo(
    () => (domains ? buildSchoolBoardRows(domains.schoolDueItems) : []),
    [domains],
  );
  return <SchoolStation {...props} rows={rows} />;
}
