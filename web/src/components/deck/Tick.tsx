import { useEffect, useState } from 'react';
import { isKnown, NOT_KNOWN, whole, type Format } from './format';
import { useStill } from './hooks';
import type { Reading } from './types';
import styles from './Tick.module.css';

export const SETTLE_MS = 400;

const ease = (t: number) => 1 - (1 - t) ** 3;

/**
 * A number that settles from the old value to the new one. The first value is shown at once: counting
 * up from 0 would show numbers that were never read. When a value breaks it glitches once.
 */
export function Tick({
  value,
  unit = '',
  format = whole,
  label,
}: {
  value: Reading;
  unit?: string;
  format?: Format;
  /** What the number is, when no text beside it says so. */
  label?: string;
}) {
  const still = useStill();
  const [run, setRun] = useState({ value, from: value, shown: value });
  if (!Object.is(run.value, value)) {
    const moves = !still && isKnown(value) && isKnown(run.shown);
    setRun({ value, from: run.shown, shown: moves ? run.shown : value });
  }

  const { from } = run;
  useEffect(() => {
    if (still || !isKnown(value) || !isKnown(from) || from === value) return;
    let frame = 0;
    let start: number | null = null;
    const step = (time: number) => {
      start ??= time;
      const done = Math.min(1, (time - start) / SETTLE_MS);
      const shown = done === 1 ? value : from + (value - from) * ease(done);
      setRun((old) => (Object.is(old.value, value) ? { ...old, shown } : old));
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, from, still]);

  const known = isKnown(value);
  const broke = !known && isKnown(from);
  // Reduced motion can switch on halfway, so the end value wins over the last frame.
  const shown = still ? value : run.shown;
  const words = known ? `${format(value)}${unit === '%' ? '%' : unit && ` ${unit}`}` : NOT_KNOWN;
  return (
    <span className={styles.tick} data-known={known}>
      <span className="sr-only">{label ? `${label}: ${words}` : words}</span>
      <span aria-hidden="true" className={broke && !still ? styles.broke : undefined}>
        {isKnown(shown) ? format(shown) : NOT_KNOWN}
        {known && unit ? (
          <span className={styles.unit}>{unit === '%' ? unit : ` ${unit}`}</span>
        ) : null}
      </span>
    </span>
  );
}
