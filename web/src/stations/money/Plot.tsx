import { useCallback, useState, type ReactNode } from 'react';
import { useCursor } from '../../components/deck/cursor';
import styles from './Graphics.module.css';

/** The inner size of an element. The deck's `useWidth` has no height, and these graphics fill theirs. */
export function useBox<T extends HTMLElement>(width = 640, height = 320) {
  const [box, setBox] = useState({ width, height });
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => {
        const next = {
          width: Math.floor(element.clientWidth) || width,
          height: Math.floor(element.clientHeight) || height,
        };
        setBox((old) => (old.width === next.width && old.height === next.height ? old : next));
      };
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [width, height],
  );
  return [ref, box] as const;
}

export interface PlotArea {
  width: number;
  height: number;
  left: number;
  right: number;
  /** The centre of a column. */
  x: (index: number) => number;
  /** The column under the cursor, or null. */
  at: number | null;
}

/** A field with one cursor for the pointer and the arrow keys, and a line of words above it. */
export function Plot({
  label,
  columns,
  margin,
  legend,
  describe,
  children,
}: {
  label: string;
  columns: number;
  margin: { left: number; right: number };
  legend: ReactNode;
  describe: (index: number) => string;
  children: (area: PlotArea) => ReactNode;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>();
  const inner = Math.max(1, width - margin.left - margin.right);
  const x = (index: number) => margin.left + (columns > 1 ? index / (columns - 1) : 0.5) * inner;
  const { cell, field } = useCursor({
    label,
    rows: columns ? 1 : 0,
    columns,
    locate: (px) => {
      const column = Math.round(((px - margin.left) / inner) * (columns - 1));
      return column >= 0 && column < columns ? { row: 0, column } : null;
    },
    describe: ({ column }) => describe(column),
  });
  const at = cell?.column ?? null;
  return (
    <div className={styles.plotFrame}>
      <div className={styles.legend} aria-hidden="true">
        {at === null ? legend : <span className={styles.readout}>{describe(at)}</span>}
      </div>
      <div ref={ref} {...field} className={styles.plot}>
        <svg width={width} height={height} aria-hidden="true">
          {children({ width, height, left: margin.left, right: width - margin.right, x, at })}
        </svg>
      </div>
    </div>
  );
}

/** Diagonal lines, so that an area is told by its texture and not only by its shade. */
export function Hatch({ id, className }: { id: string; className?: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <line className={className} x1="0" x2="0" y1="0" y2="6" />
    </pattern>
  );
}
