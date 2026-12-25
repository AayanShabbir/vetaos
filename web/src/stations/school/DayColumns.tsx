import type { PlanDay, PlanRules, StudyBlock } from './model';
import { clock, dayPosition, shortName, wrapName } from './model';
import styles from './DayColumns.module.css';

/**
 * The hours of each day, one column for a day: class, fixed hours, and the study blocks in what is
 * left free. It draws inside the SVG of its screen, on that screen's own day scale.
 */
export function DayColumns({
  days,
  blocks,
  rules,
  origin,
  x,
  dayWidth,
  top,
  height,
  active,
  names,
  letter = 7.25,
  quiet,
}: {
  days: readonly PlanDay[];
  blocks: readonly StudyBlock[];
  rules: PlanRules;
  origin: number;
  /** Where a day begins, in pixels. */
  x: (days: number) => number;
  dayWidth: number;
  top: number;
  height: number;
  active: string | null;
  /** Writes names into the boxes. Leave it out where a column is too narrow to read. */
  names?: (taskId: string) => string;
  /** The width of one letter, in pixels. */
  letter?: number;
  /** Blocks of practice, which has no weight, step back. */
  quiet: (taskId: string) => boolean;
}) {
  const y = (at: number) => {
    const date = new Date(at);
    const minute = date.getHours() * 60 + date.getMinutes();
    return top + ((minute - rules.from) / (rules.to - rules.from)) * height;
  };
  const inset = names ? 4 : 3;
  const wide = dayWidth - inset * 2;
  const box = (start: number, end: number) => ({
    x: Math.round(x(Math.floor(dayPosition(start, origin)))) + inset + 0.5,
    y: Math.round(y(start)) + 0.5,
    width: Math.max(1, Math.round(wide) - 1),
    height: Math.max(2, Math.round(y(end) - y(start)) - 1),
  });
  const letters = Math.floor((wide - 12) / letter);
  const title = (place: { x: number; y: number; height: number }, lines: string[], strong = 1) => {
    if (!names || letters < 6) return null;
    return lines
      .filter((_, index) => place.height >= 18 + index * 16)
      .map((line, index) => (
        <text key={index} x={place.x + 6} y={place.y + 14 + index * 16} data-strong={index < strong || undefined}>
          {shortName(line, letters)}
        </text>
      ));
  };
  return (
    <g className={styles.columns}>
      {days.map((day) => (
        <g key={day.at}>
          {day.busy.map((item) => {
            const place = box(item.start, item.end);
            return (
              <g key={item.name} className={styles.busy}>
                <rect {...place} />
                {title(place, [item.name])}
              </g>
            );
          })}
          {day.classes.map((item) => {
            const place = box(item.start, item.end);
            return (
              <g key={item.start} className={styles.class}>
                <rect {...place} />
                {title(place, [item.course, item.kind, item.room])}
              </g>
            );
          })}
        </g>
      ))}
      {blocks.map((block) => {
        const place = box(block.start, block.end);
        const name = names?.(block.taskId) ?? '';
        const lines = place.height >= 50 ? wrapName(name, letters) : [name];
        const time = `${clock(block.start)}–${clock(block.end)}`;
        return (
          <g
            key={`${block.taskId}-${block.start}`}
            className={styles.block}
            data-quiet={quiet(block.taskId) || undefined}
            data-active={active === block.taskId || undefined}
          >
            <rect {...place} />
            {title(place, [...lines, time], lines.length)}
          </g>
        );
      })}
    </g>
  );
}
