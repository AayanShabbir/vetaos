import { StateChip } from '../../../components/kit/kit';
import { QUEUE, STAGES, type StageState } from './samples';
import styles from './ExportQueue.module.css';

const MARK: Record<StageState, string> = { done: '●', waits: '◆', next: '○' };
const WORD: Record<StageState, string> = { done: 'done', waits: 'waits for you', next: 'not started' };

/** What is on its way out, and at which step each clip stands. The kit's GateLadder runs down; this one runs across. */
export function ExportQueue() {
  return (
    <ul className={styles.queue} aria-label="Export queue - Example data" data-testid="g11-queue">
      {QUEUE.map((item) => (
        <li key={item.id} className={styles.item}>
          <span className={styles.title}>{item.title}</span>
          <span className={styles.length}>{item.length}</span>
          <ol className={styles.stages}>
            {item.stages.map((state, index) => (
              <li key={STAGES[index]} data-state={state}>
                <span className={styles.mark} aria-hidden="true">
                  {MARK[state]}
                </span>
                {STAGES[index]}
                <span className="sr-only"> · {WORD[state]}</span>
              </li>
            ))}
          </ol>
          <StateChip tone="wait">
            <span className={styles.waits}>{item.waits}</span>
          </StateChip>
        </li>
      ))}
    </ul>
  );
}
