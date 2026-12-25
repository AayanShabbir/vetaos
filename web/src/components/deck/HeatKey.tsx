import { HEAT_CSS } from './heat';
import styles from './HeatKey.module.css';

/** What the shades mean, from a measured 0 to the top of the scale, and what a gap looks like. */
export function HeatKey({ top }: { top: string | null }) {
  return (
    <span className={styles.key} aria-hidden="true">
      {top === null ? null : (
        <>
          <span>0</span>
          <span className={styles.steps}>
            {HEAT_CSS.map((background) => (
              <span key={background} style={{ background }} />
            ))}
          </span>
          <span>{top}</span>
        </>
      )}
      <span className={styles.gap}>no reading</span>
    </span>
  );
}
