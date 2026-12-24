import type { Pull } from './githubContract';
import styles from './github.module.css';

/** One square a check, in the order GitHub lists them. */
export function CheckDots({ checks }: { checks: Pull['checks'] }) {
  return (
    <span
      className={styles.dots}
      role="img"
      aria-label={checks.map((c) => `${c.name} ${c.state}`).join(', ') || 'No checks'}
    >
      {checks.map((c) => (
        <span key={c.name} data-check={c.state} title={`${c.name}: ${c.state}`} />
      ))}
    </span>
  );
}
