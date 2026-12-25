import { useEffect, useRef } from 'react';
import { EVENT_MARK } from '../run/phases';
import { eventsUntil, type Run } from '../run/runModel';
import styles from './RunLog.module.css';

/** Every line the run wrote up to the moment that is shown. */
export function RunLog({
  run,
  at,
  selectedId,
  nameOf,
}: {
  run: Run;
  at: number | null;
  selectedId: string | null;
  nameOf: (taskId: string) => string;
}) {
  const box = useRef<HTMLOListElement>(null);
  const { shown, later } = eventsUntil(run, at);
  const count = shown.length;
  const firstLate = shown.find((event) => event.late && event.at !== null)?.id;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);

  return (
    <div className={styles.log} data-testid="pipelines-run-log">
      <ol ref={box} aria-label="Run log" tabIndex={0}>
        {shown.map((event, index) => (
          <li
            key={event.id}
            data-tone={event.tone}
            data-own={event.taskId === selectedId || undefined}
            data-newest={index === count - 1 || undefined}
          >
            <time>{event.clock || 'no clock'}</time>
            <span className={styles.what}>
              <span className={styles.who}>{nameOf(event.taskId)}</span>
              {EVENT_MARK[event.tone]}
              {event.text}
              {event.id === firstLate ? (
                <span className={styles.late}>Written after the last recorded work</span>
              ) : null}
            </span>
          </li>
        ))}
        {count ? null : <li>Nothing was written yet</li>}
      </ol>
      {later ? (
        <p>{`${later} later ${later === 1 ? 'line is' : 'lines are'} not shown: this is the past`}</p>
      ) : null}
    </div>
  );
}
