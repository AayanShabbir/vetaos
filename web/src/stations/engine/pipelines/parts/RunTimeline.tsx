import type { JSX } from 'react';
import { hueProps } from '../../../../components/kit/kit';
import { resolveHarnessRecord } from '../../../../data/harnesses';
import type { SavantTask } from '../../../../data/savant';
import { buildTimeline, fmtClock, fmtDuration } from './runTimelineModel';
import styles from './RunTimeline.module.css';

const LANE_H = 28;
const BAR_Y = 9;
const TICK_STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

const statusClass = (status: string): string => {
  const s = status.toLowerCase();
  if (s === 'done') return styles.done ?? '';
  if (s === 'in-progress' || s === 'active' || s === 'running') return styles.progress ?? '';
  if (s === 'ready') return styles.ready ?? '';
  if (s === 'blocked') return styles.blocked ?? '';
  return styles.todo ?? '';
};

export function RunTimeline({
  tasks,
  selectedId,
  onSelect,
}: {
  tasks: readonly SavantTask[];
  selectedId: string | null;
  onSelect: (taskId: string) => void;
}): JSX.Element {
  if (tasks.length === 0) {
    return <div className={styles.empty}>No runs to plot.</div>;
  }

  const { rows, hasTime, minStart, maxEnd, snapshot } = buildTimeline(tasks);
  const domainStart = hasTime ? minStart : 0;
  const rawSpan = hasTime ? Math.max(maxEnd - minStart, 600) : 1;
  const pct = (t: number) => ((t - domainStart) / rawSpan) * 100;

  const ticks: number[] = [];
  if (hasTime) {
    const step = TICK_STEPS.find((s) => rawSpan / s <= 6) ?? 14400;
    for (let t = Math.ceil(domainStart / step) * step; t <= maxEnd; t += step) {
      ticks.push(t);
    }
  }

  const indexById = new Map(rows.map((row, index) => [String(row.task.task_id), index] as const));

  const connectors: JSX.Element[] = [];
  rows.forEach((row, laneIndex) => {
    if (row.start === null) return;
    for (const depId of row.task.depends_on ?? []) {
      const depIndex = indexById.get(String(depId));
      if (depIndex === undefined) continue;
      const dep = rows[depIndex];
      if (!dep || dep.end === null) continue;
      const x1 = pct(dep.end);
      const x2 = pct(row.start);
      const y1 = depIndex * LANE_H + BAR_Y;
      const y2 = laneIndex * LANE_H + BAR_Y;
      const strong = row.critical && dep.critical;
      const key = `${row.task.task_id}->${depId}`;
      connectors.push(
        <span
          key={`${key}:h`}
          className={cx(styles.connectorH, strong && styles.connectorStrong)}
          style={{ left: `${Math.min(x1, x2)}%`, width: `${Math.abs(x2 - x1)}%`, top: y2 }}
        />,
      );
      if (depIndex !== laneIndex) {
        connectors.push(
          <span
            key={`${key}:v`}
            className={cx(styles.connectorV, strong && styles.connectorStrong)}
            style={{ left: `${x1}%`, top: Math.min(y1, y2), height: Math.abs(y1 - y2) }}
          />,
        );
      }
    }
  });

  return (
    <div className={styles.timeline} role="group" aria-label="Run timeline">
      {hasTime || snapshot !== null ? (
        <div className={styles.axisRow} aria-hidden="true">
          <span />
          <div className={styles.axis}>
            {ticks.map((t) => {
              const p = pct(t);
              const shift = p <= 2 ? 'translateX(0)' : p >= 98 ? 'translateX(-100%)' : 'translateX(-50%)';
              return (
                <span key={t} className={styles.tick} style={{ left: `${p}%`, transform: shift }}>
                  {fmtClock(t)}
                </span>
              );
            })}
          </div>
          <div className={styles.axisGutter}>
            {snapshot !== null ? (
              <span className={styles.snapshotTag}>{`Snapshot ${fmtClock(snapshot)}`}</span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className={styles.body} style={{ height: rows.length * LANE_H }}>
        <div className={styles.plot} aria-hidden="true">
          {ticks.map((t) => (
            <span
              key={`grid-${t}`}
              className={styles.gridline}
              style={{ left: `${pct(t)}%` }}
            />
          ))}
          {snapshot !== null ? (
            <span
              className={styles.snapshotLine}
              style={{ left: `${pct(snapshot)}%` }}
            />
          ) : null}
          {connectors}
        </div>
        {rows.map((row) => {
          const { task } = row;
          const selected = task.task_id === selectedId;
          const { spec } = resolveHarnessRecord(task.harness);
          const hue = hueProps(spec?.id ?? '');
          const timed = row.start !== null && row.end !== null;
          const waitWidth = row.wait ? pct(row.wait.to) - pct(row.wait.from) : 0;
          return (
            <button
              key={task.task_id}
              type="button"
              className={cx(
                styles.lane,
                selected && styles.selected,
                row.critical && styles.criticalLane,
                hue.className,
              )}
              data-harness={hue['data-harness']}
              data-task-id={task.task_id}
              data-critical={row.critical ? 'true' : undefined}
              aria-pressed={selected}
              onClick={() => onSelect(String(task.task_id))}
            >
              <span className={styles.label}>{task.title || task.task_id}</span>
              <span className={styles.track}>
                {row.wait ? (
                  <span
                    className={cx(styles.wait, row.critical && styles.waitStrong)}
                    style={{ left: `${pct(row.wait.from)}%`, width: `${waitWidth}%` }}
                    title={`Wait ${fmtDuration(row.wait.seconds)}`}
                  >
                    {waitWidth >= 22 ? (
                      <span className={styles.waitLabel}>{`wait ${fmtDuration(row.wait.seconds)}`}</span>
                    ) : null}
                  </span>
                ) : null}
                {timed ? (
                  <>
                    <span
                      className={cx(
                        styles.bar,
                        statusClass(task.status),
                        row.critical && styles.criticalBar,
                      )}
                      style={{
                        left: `${pct(row.start!)}%`,
                        width: `${Math.max(pct(row.end!) - pct(row.start!), 0)}%`,
                      }}
                    />
                    <span
                      className={cx(styles.duration, row.critical && styles.criticalText)}
                      style={{ left: `${pct(row.end!)}%` }}
                    >
                      {row.wait && waitWidth < 22
                        ? `${fmtDuration(row.duration)} · waited ${fmtDuration(row.wait.seconds)}`
                        : fmtDuration(row.duration)}
                    </span>
                  </>
                ) : (
                  <span className={styles.noTime}>{row.queued ? 'queued' : 'no time'}</span>
                )}
              </span>
              <span className={styles.gutter} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <ul className={styles.legend} aria-label="Timeline legend">
        <li><span className={cx(styles.swatch, styles.done)} />Done</li>
        <li><span className={cx(styles.swatch, styles.progress)} />In progress</li>
        <li><span className={cx(styles.swatch, styles.ready)} />Ready</li>
        <li><span className={cx(styles.swatch, styles.blocked)} />Blocked</li>
        <li><span className={cx(styles.swatch, styles.todo)} />Queued</li>
        <li><span className={cx(styles.swatch, styles.waitSwatch)} />Wait</li>
        <li><span className={cx(styles.swatch, styles.criticalSwatch)} />Longest chain</li>
        <li><span className={styles.snapshotSwatch} />Snapshot</li>
      </ul>
    </div>
  );
}
