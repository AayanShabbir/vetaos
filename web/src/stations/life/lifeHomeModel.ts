import type { StationId } from '../../data/shell';
import { schoolDueDate, type SchoolDueItem } from '../../data/school';
import type { LedgerReadResult } from '../../ledger/ledgerContract';

export interface SchoolHomeSummary {
  headline: string;
  why: string;
  stationMeta: string;
  stationRight: string;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function summarizeSchoolHome(
  items: readonly SchoolDueItem[],
  now: Date,
): SchoolHomeSummary {
  const open = items.filter((item) => !item.done);
  let overdue = 0;
  let dueToday = 0;
  for (const item of open) {
    const due = schoolDueDate(item, now);
    if (!due) {
      continue;
    } else if (isSameLocalDay(due, now)) {
      dueToday += 1;
    } else if (due.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
      overdue += 1;
    }
  }

  const headline = open.length > 0 ? 'School: open the board' : 'School: nothing due today';
  const readOnly = 'Opening the board reads only; nothing submits.';
  let why: string;
  if (dueToday > 0 && overdue > 0) {
    why = `${dueToday} due today, ${overdue} overdue. ${readOnly}`;
  } else if (dueToday > 0) {
    why = `${dueToday} due today. ${readOnly}`;
  } else if (overdue > 0) {
    why = `${overdue} overdue. ${readOnly}`;
  } else if (open.length > 0) {
    const noun = open.length === 1 ? 'item' : 'items';
    why = `${open.length} open ${noun} not due today. ${readOnly}`;
  } else {
    why = `No open School items. ${readOnly}`;
  }

  let stationMeta: string;
  if (dueToday > 0 && overdue > 0) stationMeta = `${dueToday} due today, ${overdue} overdue.`;
  else if (dueToday > 0) stationMeta = `${dueToday} due today.`;
  else if (overdue > 0) stationMeta = `${overdue} overdue.`;
  else if (open.length > 0) stationMeta = `${open.length} open.`;
  else stationMeta = 'No open items.';

  const stationRight =
    dueToday > 0 ? 'Today' : overdue > 0 ? `${overdue} overdue` : open.length > 0 ? 'Open' : 'Clear';

  return { headline, why, stationMeta, stationRight };
}

export type LifeLedgerStatus = 'idle' | 'loading' | 'live' | 'cached' | 'unavailable' | 'denied';

export interface LifeStationEntry {
  id: StationId;
  number: string;
  label: string;
  meta: string;
  right: string;
}

function engineStation(
  status: LifeLedgerStatus,
  result: LedgerReadResult | null,
): Pick<LifeStationEntry, 'meta' | 'right'> {
  if ((status === 'live' || status === 'cached') && result && (result.state === 'live' || result.state === 'cached')) {
    const active = result.runs.filter((run) => run.state === 'running').length;
    const queued = result.runs.filter((run) => run.state === 'queued').length;
    return {
      meta: `${active} active run${active === 1 ? '' : 's'}. Queue ${queued}.`,
      right: `${active} run${active === 1 ? '' : 's'}`,
    };
  }
  if (status === 'idle') return { meta: 'Not probed. No run status.', right: 'Unprobed' };
  if (status === 'loading') return { meta: 'Ledger checking. No run status.', right: 'Checking' };
  if (status === 'denied') return { meta: 'Ledger denied. No run status.', right: 'Denied' };
  return { meta: 'Ledger unavailable. No run status.', right: 'Unavailable' };
}

export function buildLifeStations({
  school,
  ledgerStatus,
  ledgerResult,
}: {
  school: SchoolHomeSummary;
  ledgerStatus: LifeLedgerStatus;
  ledgerResult: LedgerReadResult | null;
}): LifeStationEntry[] {
  const engine = engineStation(ledgerStatus, ledgerResult);
  return [
    {
      id: 'school',
      number: '01',
      label: 'School · Mars',
      meta: school.stationMeta,
      right: school.stationRight,
    },
    {
      id: 'fitness',
      number: '02',
      label: 'Fitness · Venus',
      meta: 'Demo data only. No live sync.',
      right: 'Demo',
    },
    {
      id: 'money',
      number: '03',
      label: 'Money · Jupiter',
      meta: 'Paper account only. No order path.',
      right: 'Paper',
    },
    {
      id: 'knowledge',
      number: '04',
      label: 'Knowledge · Saturn',
      meta: 'Unavailable. Never shown as live.',
      right: 'Unavailable',
    },
    {
      id: 'engine',
      number: '05',
      label: 'Engine · Earth',
      meta: engine.meta,
      right: engine.right,
    },
  ];
}

export function formatSavedClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown time';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
