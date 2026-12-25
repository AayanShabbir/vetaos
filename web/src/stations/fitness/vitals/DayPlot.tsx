import type { PointerEvent, ReactNode } from 'react';
import { dayAndYear, dayFrom, shortDay, slotX } from './model';
import { moveDay } from './dayKeys';
import styles from './Vitals.module.css';

/** Days as whole numbers. `first` to `last` is the file, `start` and `length` the part on the screen. */
export interface DayView {
  first: number;
  last: number;
  start: number;
  length: number;
}

const TICKS = [0.05, 0.22, 0.39, 0.56, 0.73, 0.9];

/** A graphic over days that is one slider: the pointer picks a day on the screen, the keys any day of the file. */
export function DayPlot({
  label,
  text,
  view,
  shown,
  picked,
  onDay,
  side,
  children,
}: {
  label: string;
  text: string;
  view: DayView;
  shown: number;
  /** The owner chose this day, so the line through it is drawn. */
  picked: boolean;
  onDay: (day: string) => void;
  side: ReactNode;
  children: ReactNode;
}) {
  const { first, last, start, length } = view;
  const total = last - first + 1;
  const index = shown - start;
  const point = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width ? (event.clientX - box.left) / box.width : 0;
    const day = start + Math.min(length - 1, Math.max(0, Math.floor(share * length)));
    onDay(dayFrom(Math.max(first, day)));
  };
  return (
    <div className={styles.plotFrame}>
      <div className={styles.yAxis} aria-hidden="true">
        {side}
      </div>
      <div
        className={styles.plot}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={shown - first + 1}
        aria-valuetext={text}
        onKeyDown={(event) => moveDay(event, shown - first, total - 1, (i) => onDay(dayFrom(first + i)))}
        onPointerMove={point}
        onPointerDown={point}
      >
        {children}
        {picked && index >= 0 && index < length ? (
          <span className={styles.cursorOn} style={{ left: `${slotX(index, length)}%` }} aria-hidden="true" />
        ) : null}
      </div>
      <div className={styles.dayAxis} aria-hidden="true">
        {TICKS.map((share, i) => {
          const at = Math.round(share * length);
          const day = dayFrom(start + at);
          return (
            <span key={share} style={{ left: `${slotX(at, length)}%` }}>
              {i ? shortDay(day) : dayAndYear(day)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
