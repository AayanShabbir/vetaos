import type { Pull } from './githubContract';
import styles from './github.module.css';
import { checksByName } from './pullStatus';

/** One square a check, in the order GitHub lists them. */
export function CheckDots({ checks }: { checks: Pull['checks'] }) {
  const named = [...checksByName(checks)];
  return (
    <span
      className={styles.dots}
      role="img"
      aria-label={named.map(([name, state]) => `${name} ${state}`).join(', ') || 'No checks'}
    >
      {named.slice(0, 12).map(([name, state]) => (
        <span key={name} data-check={state} title={`${name}: ${state}`} />
      ))}
    </span>
  );
}
