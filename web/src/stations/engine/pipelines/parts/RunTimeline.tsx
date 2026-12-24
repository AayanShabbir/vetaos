import type { JSX } from 'react';
import { hueProps } from '../../../../components/kit/kit';
import { resolveHarnessRecord } from '../../../../data/harnesses';
import type { SavantTask } from '../../../../data/savant';
import styles from './RunTimeline.module.css';

const LANE_H = 28;
const TICK_STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');
const two = (n: number) => String(n).padStart(2, '0');

// Seconds of day from a stepLog line that starts "HH:MM:SS ".
const parseClock = (line: string): number | null => {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})(?:\s|$)/.exec(line);
  if (!m) return null;
  const h = Number(m[1] ?? -1);
  const min = Number(m[2] ?? -1);
  const s = Number(m[3] ?? -1);
  if (h < 0 || h > 23 || min < 0 || min > 59 || s < 0 || s > 59) return null;
  return h * 3600 + min * 60 + s;
};

const firstClock = (task: SavantTask): number | null => {
  const log: unknown = task.stepLog;
  if (!Array.isArray(log)) return null;
  for (const line of log) {
    if (typeof line !== 'string') continue;
    const t = parseClock(line);
    if (t !== null) return t;
  }
  return null;
};

// "14m 20s" -> 860 seconds. Unparsable or empty values are zero.
const parseElapsed = (raw: string): number => {
  const m = /^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s\s*)?$/.exec(String(raw ?? '').trim());
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
};

const fmtClock = (sec: number) =>
  `${two(Math.floor(sec / 3600) % 24)}:${two(Math.floor((sec % 3600) / 60))}`;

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

  const rows = [...tasks]
    .sort((a, b) => a.seq - b.seq)
    .map((task) => {
      const start = firstClock(task);
      const end = start === null ? null : start + parseElapsed(task.elapsed);
      return { task, start, end };
    });

  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const row of rows) {
    if (row.start === null || row.end === null) continue;
    minStart = Math.min(minStart, row.start);
    maxEnd = Math.max(maxEnd, row.end);
  }
  const hasTime = Number.isFinite(minStart);
  const span = hasTime ? Math.max(maxEnd - minStart, 600) : 1;
  const domainStart = hasTime ? minStart : 0;
  const pct = (t: number) => ((t - domainStart) / span) * 100;

  const ticks: number[] = [];
  if (hasTime) {
    const step = TICK_STEPS.find((s) => span / s <= 6) ?? 14400;
    for (let t = Math.ceil(domainStart / step) * step; t <= domainStart + span; t += step) {
      ticks.push(t);
    }
  }

  const indexById = new Map(rows.map((row, index) => [row.task.task_id, index] as const));

  const connectors: JSX.Element[] = [];
  if (hasTime) {
    rows.forEach((row, laneIndex) => {
      const start = row.start;
      if (start === null) return;
      for (const depId of row.task.depends_on) {
        const depIndex = indexById.get(depId);
        if (depIndex === undefined) continue;
        const dep = rows[depIndex];
        if (!dep || dep.end === null) continue;
        const x1 = pct(dep.end);
        const x2 = pct(start);
        const y1 = depIndex * LANE_H + LANE_H / 2;
        const y2 = laneIndex * LANE_H + LANE_H / 2;
        const key = `${row.task.task_id}->${depId}`;
        connectors.push(
          <span
            key={`${key}:h`}
            className={styles.connectorH}
            style={{ left: `${Math.min(x1, x2)}%`, width: `${Math.abs(x2 - x1)}%`, top: y2 }}
          />,
        );
        if (depIndex !== laneIndex) {
          connectors.push(
            <span
              key={`${key}:v`}
              className={styles.connectorV}
              style={{ left: `${x1}%`, top: Math.min(y1, y2), height: Math.abs(y2 - y1) }}
            />,
          );
        }
      }
    });
  }

  return (
    <div className={styles.timeline} role="group" aria-label="Run timeline">
      {ticks.length > 0 ? (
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
        </div>
      ) : null}
      <div className={styles.body}>
        <div className={styles.connectors} aria-hidden="true">
          {connectors}
        </div>
        {rows.map((row) => {
          const { task } = row;
          const selected = task.task_id === selectedId;
          const { spec } = resolveHarnessRecord(task.harness);
          const hue = hueProps(spec?.id ?? '');
          const width =
            row.start !== null && row.end !== null ? Math.max(pct(row.end) - pct(row.start), 0) : 0;
          return (
            <button
              key={task.task_id}
              type="button"
              className={cx(styles.lane, selected && styles.selected, hue.className)}
              data-harness={hue['data-harness']}
              data-task-id={task.task_id}
              aria-pressed={selected}
              onClick={() => onSelect(task.task_id)}
            >
              <span className={styles.label}>{task.title || task.task_id}</span>
              <span className={styles.track}>
                {row.start === null ? (
                  <span className={styles.noTime}>no time</span>
                ) : (
                  <span
                    className={cx(styles.bar, statusClass(task.status))}
                    style={{ left: `${pct(row.start)}%`, width: `${width}%` }}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
