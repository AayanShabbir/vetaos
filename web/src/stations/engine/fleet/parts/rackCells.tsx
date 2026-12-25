import type { ReactNode } from 'react';
import { MOST_RUNS_A_DAY, RACK_DAYS, rackDay, type DayRuns } from '../fleetRackSample';
import type { Burn, RackUnit } from '../fleetRack';
import styles from './rackCells.module.css';

/** The word for a reading that is missing. */
export function Unknown({ children = 'not known' }: { children?: ReactNode }) {
  return <span className={styles.unknown}>{children}</span>;
}

const lamp = (x: number, level: number, flip: boolean, width: number) => {
  const y = flip ? level + 0.3334 : MOST_RUNS_A_DAY - level - 1;
  return `M${x} ${y}h${width}v.6666h-${width}z`;
};

/**
 * One lamp for each run, one column for each day. Accepted runs fill the column from the base; runs
 * that came back stand on top as short lamps. The deck's Strip holds one state a moment, so this one is local.
 */
export function RunStrip({ unit, flip = false }: { unit: Pick<RackUnit, 'name' | 'days' | 'accepted' | 'runs' | 'harness'>; flip?: boolean }) {
  const { days, name, accepted, runs } = unit;
  if (!runs) return <span className={styles.noRuns}>no runs in {RACK_DAYS} days</span>;
  const running = unit.harness.holoStatus === 'working';
  let taken = '';
  let back = '';
  let none = '';
  days.forEach((day, x) => {
    if (!day) {
      none += `M${x + 0.25} ${flip ? 0.3334 : MOST_RUNS_A_DAY - 1}h.3333v.6666h-.3333z`;
      return;
    }
    for (let i = 0; i < day.accepted; i += 1) taken += lamp(x, i, flip, 0.8333);
    for (let i = 0; i < day.returned; i += 1) back += lamp(x + 0.25, day.accepted + i, flip, 0.3333);
  });
  const today = days[days.length - 1];
  const top = today ? today.accepted + today.returned : 0;
  return (
    <svg
      className={styles.strip}
      viewBox={`0 0 ${RACK_DAYS} ${MOST_RUNS_A_DAY + 0.3334}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`${name}, ${RACK_DAYS} days: ${accepted} of ${runs} runs accepted${running ? ', one running now' : ''}. By day: ${days
        .map((day, index) => sayDay(day, index))
        .join('; ')}`}
    >
      <path className={styles.none} d={none} />
      <path className={styles.taken} d={taken} />
      <path className={styles.back} d={back} />
      {running && top < MOST_RUNS_A_DAY ? <path className={styles.running} d={lamp(days.length - 1, top, flip, 0.8333)} /> : null}
      {days.map((day, x) => (
        <rect key={x} className={styles.hit} x={x} width="1" height="100%">
          <title>{sayDay(day, x)}</title>
        </rect>
      ))}
    </svg>
  );
}

function sayDay(day: DayRuns | null, index: number): string {
  return `${rackDay(index)}, ${day ? `${day.accepted} accepted, ${day.returned} returned` : 'no runs'}`;
}

/** Limit used, as one solid bar on a quiet track. A mark shows where an even use would stand. Amber is ahead of it. */
export function BurnBar({ name, burn }: { name: string; burn: Burn }) {
  const pace = burn.shortDays === null ? null : burn.pacePart;
  const used = burn.usedPart;
  const even = pace === null ? used : Math.min(used, pace);
  const span = (from: number, to: number) => (to > from ? `M${from} 0h${to - from}v1h-${to - from}z` : '');
  return (
    <svg
      className={styles.burn}
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      role="meter"
      aria-label={`${name} plan limit used`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used * 100)}
    >
      <path className={styles.empty} d={span(0, 1)} />
      <path className={styles.taken} d={span(0, even)} />
      <path className={styles.ahead} d={span(even, used)} />
      {burn.pacePart === null ? null : (
        <line className={styles.pace} x1={burn.pacePart} x2={burn.pacePart} y1="-0.5" y2="1.5" />
      )}
    </svg>
  );
}

/** A figure with a hair-thin bar under it, on the scale of the longest one in the rack. */
export function Figure({ part, children }: { part: number | null; children: ReactNode }) {
  return (
    <span className={styles.figure}>
      <span>{children}</span>
      <span className={styles.bar} data-known={part !== null}>
        {part === null ? null : <span style={{ width: `${Math.min(1, part) * 100}%` }} />}
      </span>
    </span>
  );
}

/** One block for each job that waits. */
export function Queue({ count }: { count: number }) {
  return (
    <span className={styles.queue}>
      {count}
      <span aria-hidden="true">
        {Array.from({ length: Math.min(count, 6) }, (_, i) => (
          <i key={i} />
        ))}
      </span>
    </span>
  );
}
