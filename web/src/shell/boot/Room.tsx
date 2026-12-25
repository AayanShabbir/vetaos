import { useId, type CSSProperties } from 'react';
import { buildAisle } from './aisle';
import styles from './Room.module.css';

/** `dark`: not asked yet. `pending`: asked, no answer yet. */
export type BayState = 'dark' | 'pending' | 'ok' | 'off';

/** The hero of the cold start. It carries no words, so the same states must also stand in a list beside it. */
export function Room({
  bays,
  width,
  height,
  a,
  b,
  className,
}: {
  bays: readonly BayState[];
  width: number;
  height: number;
  /** Half the width and height of the opening at the far end. */
  a: number;
  b: number;
  className?: string;
}) {
  const id = useId();
  const [side, floor] = [`${id}-side`, `${id}-floor`];
  const aisle = buildAisle(width, height, a, b, bays.length);
  return (
    <svg
      className={`${styles.room} ${className ?? ''}`}
      style={{ '--side': `url(#${side})`, '--floor': `url(#${floor})` } as CSSProperties}
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={side} gradientUnits="userSpaceOnUse" x1={a} x2={width / 2} y1="0" y2="0">
          <stop className={styles.sideFar} offset="0" />
          <stop className={styles.sideNear} offset="1" />
        </linearGradient>
        <linearGradient id={floor} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={b} y2={height / 2}>
          <stop className={styles.floorFar} offset="0" />
          <stop className={styles.floorNear} offset="1" />
        </linearGradient>
      </defs>
      <polygon
        className={styles.floor}
        points={`${-a},${b} ${a},${b} ${(a * height) / 2 / b},${height / 2} ${(-a * height) / 2 / b},${height / 2}`}
      />
      {/* Nearest last, so that it covers what stands behind it. */}
      {aisle.map((bay, i) => (
        <g key={i} className={styles.bay} data-state={bays[i]}>
          <rect
            className={styles.frame}
            x={-bay.frame.x}
            y={-bay.frame.y}
            width={bay.frame.x * 2}
            height={bay.frame.y * 2}
          />
          <polygon className={styles.gleam} points={bay.gleam} />
          <polygon className={styles.lamp} points={bay.lamp} />
          {[1, -1].map((mirror) => (
            <g key={mirror} transform={`scale(${mirror} 1)`}>
              <polygon className={styles.cheek} points={bay.cheek} />
              <polygon className={styles.cabinet} points={bay.cabinet} />
              <path className={styles.shelves} d={bay.shelves} />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
