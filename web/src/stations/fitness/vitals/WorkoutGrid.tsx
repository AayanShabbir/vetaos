import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { DataTable, Panel } from '../../../components/kit/kit';
import type { SourceState, Workout } from './contract';
import { addDays, dayNumber, longDay, monthOf, shortDay, weekday } from './model';
import { SourceTag } from './marks';
import styles from './Vitals.module.css';

const CELL = 20;
const FULL = 90;
const DAY_NAMES = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

const amount = (value: number | null, unit: string) => (value === null ? `${unit} not known` : `${value} ${unit}`);
const say = (w: Workout) =>
  `${w.kind}, ${Math.round(w.minutes)} min, ${amount(w.kcal, 'kcal')}, ${w.avgHr === null ? 'heart rate not known' : `average ${w.avgHr} bpm`}`;

function textFor(day: string, list: readonly Workout[], from: string): string {
  if (day < from) return `${longDay(day)}: before this file starts`;
  return `${longDay(day)}: ${list.length ? list.map(say).join('; ') : 'no workout recorded'}`;
}

/** One square a day, one column a week. The square fills up with minutes, so it reads without colour. */
export function WorkoutGrid({
  workouts,
  range,
  source,
  day,
  onDay,
}: {
  workouts: readonly Workout[] | null;
  range: { from: string; to: string };
  source: SourceState;
  day: string | null;
  onDay: (day: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(13);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(([entry]) => {
      if (entry) setFit(Math.max(4, Math.floor((entry.contentRect.width - 40) / CELL)));
    });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  const monday = addDays(range.to, -weekday(range.to));
  const covered = Math.ceil((dayNumber(monday) + 7 - dayNumber(range.from)) / 7);
  // Older weeks stay reachable: the grid moves back with the chosen day.
  const weeks = Math.max(4, Math.min(fit, Math.max(covered, 13), 53));
  const back = day && day <= range.to ? Math.max(0, Math.ceil((dayNumber(monday) - (weeks - 1) * 7 - dayNumber(day)) / 7)) : 0;
  const start = addDays(monday, -7 * (weeks - 1 + back));
  const byDay = useMemo(() => {
    const map = new Map<string, Workout[]>();
    for (const w of workouts ?? []) map.set(w.day, [...(map.get(w.day) ?? []), w]);
    return map;
  }, [workouts]);
  const shown = day && day <= range.to ? day : (workouts?.at(-1)?.day ?? range.to);
  const inGrid = shown >= start && shown <= addDays(start, weeks * 7 - 1);
  const stop = inGrid ? shown : range.to;

  const focusDay = useRef<string | null>(null);
  useEffect(() => {
    if (!focusDay.current) return;
    box.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay.current}"]`)?.focus();
    focusDay.current = null;
  });
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
    const target =
      event.key === 'Home' ? range.from : event.key === 'End' ? range.to : step ? addDays(stop, step) : null;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const next = target < range.from ? range.from : target > range.to ? range.to : target;
    focusDay.current = next;
    onDay(next);
  };

  return (
    <Panel
      className={styles.work}
      title="Workouts"
      meta={`minutes a day, full at ${FULL} or more`}
      aria-label="Workouts"
      actions={<SourceTag state={workouts ? source : 'unknown'} />}
    >
      {workouts ? (
        <>
          <div ref={box} className={styles.calendar}>
            <div className={styles.weekdays} aria-hidden="true">
              {DAY_NAMES.map((name, i) => (
                <span key={i}>{name}</span>
              ))}
            </div>
            <div className={styles.weeks}>
              <div className={styles.cells} role="group" aria-label="Minutes of workouts, one square a day" onKeyDown={onKeyDown}>
                {Array.from({ length: weeks * 7 }, (_, i) => {
                  const cell = addDays(start, i);
                  if (cell > range.to) return null;
                  const list = byDay.get(cell) ?? [];
                  const minutes = list.reduce((sum, w) => sum + w.minutes, 0);
                  return (
                    <button
                      key={cell}
                      type="button"
                      className={styles.cell}
                      data-day={cell}
                      data-outside={cell < range.from ? '' : undefined}
                      aria-pressed={cell === shown}
                      aria-label={textFor(cell, list, range.from)}
                      tabIndex={cell === stop ? 0 : -1}
                      onClick={() => onDay(cell)}
                    >
                      {minutes > 0 ? (
                        <span style={{ height: `${Math.max(12, Math.min(1, minutes / FULL) * 100)}%` }} />
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div className={styles.months} aria-hidden="true">
                {Array.from({ length: weeks }, (_, w) => {
                  const last = addDays(start, w * 7 + 6);
                  const fresh = w > 0 && Number(last.slice(8)) <= 7 && w < weeks - 1;
                  return <span key={w}>{fresh ? monthOf(last) : ''}</span>;
                })}
              </div>
            </div>
          </div>
          <div className={styles.readout}>
            <output>{textFor(shown, byDay.get(shown) ?? [], range.from)}</output>
          </div>
          <div className={styles.log}>
            <DataTable
              label="Last workouts"
              rows={workouts.slice(-24).reverse().map((w, i) => ({ ...w, key: `${w.day}-${i}` }))}
              rowKey={(w) => w.key}
              columns={[
                { key: 'day', label: 'Day', width: '80px', render: (w) => shortDay(w.day) },
                { key: 'kind', label: 'Kind', render: (w) => w.kind },
                { key: 'min', label: 'Minutes', render: (w) => Math.round(w.minutes) },
                { key: 'kcal', label: 'kcal', render: (w) => w.kcal ?? '—' },
                { key: 'hr', label: 'Average bpm', render: (w) => w.avgHr ?? '—' },
              ]}
            />
          </div>
        </>
      ) : (
        <p className={styles.why}>Unknown. The workouts in the file could not be read.</p>
      )}
    </Panel>
  );
}
