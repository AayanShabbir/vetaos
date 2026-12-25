import { Meta } from '../../../components/kit/kit';
import { Mark } from './Mark';
import styles from './panels.module.css';

export interface MissingPart {
  name: string;
  /** What stands here once it is known. */
  shows: string;
  reason: string;
}

/** The parts that nothing is known of, each with its reason, in one list instead of one empty panel for each. */
export function Missing({ parts }: { parts: readonly MissingPart[] }) {
  return (
    <ul className={styles.missing} aria-label="Not known">
      {parts.map((part) => (
        <li key={part.name}>
          <Mark state="unknown" />
          <b>{part.name}</b>
          <span>{part.shows}</span>
          <Meta>{part.reason}</Meta>
        </li>
      ))}
    </ul>
  );
}
