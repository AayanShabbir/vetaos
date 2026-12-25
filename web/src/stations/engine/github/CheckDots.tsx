import type { Pull } from './githubContract';
import styles from './github.module.css';
import { Mark } from './Mark';
import { checksByName } from './pullStatus';

/** One mark a check, in the order GitHub lists them. Each state has its own shape. */
export function CheckDots({ checks }: { checks: Pull['checks'] }) {
  const named = [...checksByName(checks)];
  return (
    <span
      className={styles.dots}
      role="img"
      aria-label={named.map(([name, state]) => `${name} ${state}`).join(', ') || 'No checks'}
    >
      {named.slice(0, 12).map(([name, state]) => (
        <Mark key={name} state={state} title={`${name}: ${state}`} />
      ))}
    </span>
  );
}
