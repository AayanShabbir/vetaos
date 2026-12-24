import styles from '../TaskFirst.module.css';

const R = 12;
const LENGTH = 2 * Math.PI * R;

/** A round gauge. share is 0..1; null draws an empty dashed ring. */
export function Ring({ share, label }: { share: number | null; label: string }) {
  const value = share === null ? 0 : Math.min(1, Math.max(0, share));
  return (
    <svg className={styles.ring} viewBox="0 0 32 32" role="img" aria-label={label}>
      <circle cx="16" cy="16" r={R} className={share === null ? styles.ringNone : styles.ringTrack} />
      {value > 0 ? (
        <circle
          cx="16"
          cy="16"
          r={R}
          className={value >= 0.8 ? styles.ringHot : styles.ringFill}
          strokeDasharray={`${value * LENGTH} ${LENGTH}`}
          transform="rotate(-90 16 16)"
        />
      ) : null}
      <text x="16" y="20" textAnchor="middle" className={styles.ringText}>
        {share === null ? '—' : Math.round(value * 100)}
      </text>
    </svg>
  );
}

export function Spark({ values, label }: { values: readonly number[]; label: string }) {
  const top = Math.max(1, ...values);
  const step = 56 / Math.max(1, values.length - 1);
  return (
    <svg className={styles.spark} viewBox="0 0 56 20" preserveAspectRatio="none" role="img" aria-label={label}>
      <polyline points={values.map((v, i) => `${i * step},${19 - (v / top) * 18}`).join(' ')} />
    </svg>
  );
}
