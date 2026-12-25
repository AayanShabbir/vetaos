import type { JSX } from 'react';
import { phaseAt, type Run } from '../run/runModel';
import { PHASE } from '../run/phases';
import { fmtClock, fmtDuration } from './runTimelineModel';
import { StateMark } from './StateMark';
import styles from './RunTimeline.module.css';

const TICK_STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];
/** A wait at least this wide, in percent, has room for its words. */
const WORDS = 22;
/** A bar that ends past this share of the axis has room for its own time only. */
const FULL = 80;

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

/**
 * The lanes of a run up to one moment. What comes after that moment is only an outline, so the past
 * never looks like the present.
 */
export function RunTimeline({
  run,
  shownIds,
  now,
  past,
  selectedId,
  onSelect,
  laneHeight = 28,
}: {
  run: Run;
  /** The tasks that pass the filters. The time axis stays that of the whole run. */
  shownIds: ReadonlySet<string>;
  now: number;
  past: boolean;
  selectedId: string | null;
  onSelect: (taskId: string) => void;
  laneHeight?: number;
}): JSX.Element {
  const rows = run.timeline.rows.filter((row) => shownIds.has(String(row.task.task_id)));
  if (rows.length === 0) return <div className={styles.empty}>No runs to plot.</div>;

  const at = past ? now : null;
  const span = Math.max(1, run.end - run.start);
  const pct = (time: number) => ((time - run.start) / span) * 100;
  const width = (from: number, to: number) => `${Math.max(0, pct(to) - pct(from))}%`;

  const ticks: number[] = [];
  if (run.hasTime) {
    const step = TICK_STEPS.find((size) => span / size <= 6) ?? 14400;
    for (let time = Math.ceil(run.start / step) * step; time <= run.end; time += step)
      ticks.push(time);
  }

  const middle = laneHeight / 2;
  const indexOf = new Map(rows.map((row, index) => [String(row.task.task_id), index] as const));
  const chain = run.timeline.criticalIds;
  const links = rows.flatMap((row, lane) => {
    if (row.start === null) return [];
    const { start } = row;
    return (row.task.depends_on ?? []).flatMap((id) => {
      const from = indexOf.get(String(id));
      const source = from === undefined ? undefined : rows[from];
      if (from === undefined || !source || source.end === null || from === lane) return [];
      const index = chain.indexOf(String(row.task.task_id));
      return [
        <span
          key={`${id}->${row.task.task_id}`}
          className={styles.link}
          data-critical={(index >= 0 && chain[index + 1] === String(id)) || undefined}
          data-future={now < start || undefined}
          style={{
            left: `${pct(source.end)}%`,
            top: Math.min(from, lane) * laneHeight + middle,
            height: Math.abs(lane - from) * laneHeight,
          }}
        />,
      ];
    });
  });

  return (
    <div
      className={styles.timeline}
      role="group"
      aria-label="Run timeline"
      data-past={past || undefined}
      style={{ '--lane': `${laneHeight}px` } as React.CSSProperties}
    >
      <div className={styles.axis} aria-hidden="true">
        {ticks.map((time) => (
          <span
            key={time}
            className={styles.tick}
            data-edge={pct(time) < 3 ? 'start' : pct(time) > 97 ? 'end' : undefined}
            style={{ left: `${pct(time)}%` }}
          >
            {fmtClock(time)}
          </span>
        ))}
      </div>
      <div className={styles.lanes}>
        <div className={styles.plot} aria-hidden="true">
          {ticks.map((time) => (
            <span key={time} className={styles.gridline} style={{ left: `${pct(time)}%` }} />
          ))}
          {links}
        </div>
        {rows.map((row) => {
          const id = String(row.task.task_id);
          const phase = phaseAt(run, id, at);
          const { start, end, wait } = row;
          const timed = start !== null && end !== null;
          const waitShare = wait ? pct(wait.to) - pct(wait.from) : 0;
          return (
            <button
              key={id}
              type="button"
              className={styles.lane}
              data-task-id={id}
              data-phase={phase}
              data-critical={row.critical || undefined}
              aria-pressed={id === selectedId}
              onClick={() => onSelect(id)}
            >
              <span className={styles.label}>
                <StateMark phase={phase} />
                <span className={styles.name}>{row.task.title || id}</span>
                <span className="sr-only">{PHASE[phase].word}</span>
              </span>
              <span className={styles.track}>
                {wait && now > wait.from ? (
                  <span
                    className={styles.wait}
                    style={{
                      left: `${pct(wait.from)}%`,
                      width: width(wait.from, Math.min(now, wait.to)),
                    }}
                  />
                ) : null}
                {wait && now >= wait.to && waitShare >= WORDS ? (
                  <span
                    className={styles.waitWords}
                    style={{ left: `${pct(wait.from) + waitShare / 2}%` }}
                  >
                    {`waited ${fmtDuration(wait.seconds)}`}
                  </span>
                ) : null}
                {timed ? (
                  <>
                    <span
                      className={cx(styles.bar, styles.outline)}
                      style={{ left: `${pct(start)}%`, width: width(start, end) }}
                    />
                    {now > start ? (
                      <span
                        className={styles.bar}
                        style={{ left: `${pct(start)}%`, width: width(start, Math.min(now, end)) }}
                      />
                    ) : null}
                    <span
                      className={styles.duration}
                      data-future={now < start || undefined}
                      style={{ left: `${pct(end)}%` }}
                    >
                      {now < start
                        ? `starts ${fmtClock(start)}`
                        : now < end
                          ? `${fmtDuration(now - start)} so far`
                          : wait && waitShare < WORDS && pct(end) <= FULL
                            ? `${fmtDuration(row.duration)} · waited ${fmtDuration(wait.seconds)}`
                            : fmtDuration(row.duration)}
                    </span>
                  </>
                ) : (
                  <span className={styles.noTime}>
                    {phase === 'unknown' ? 'no time recorded' : 'not started in this record'}
                  </span>
                )}
              </span>
            </button>
          );
        })}
        {run.hasTime ? (
          <div className={styles.over} aria-hidden="true">
            <span className={styles.future} style={{ left: `${pct(now)}%` }} />
            <span className={styles.playhead} style={{ left: `${pct(now)}%` }} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
