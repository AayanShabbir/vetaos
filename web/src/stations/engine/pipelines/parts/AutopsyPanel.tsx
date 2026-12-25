import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../../../actions/namedActions';
import type { Source } from '../../../../components/deck';
import { Btn, KeyValue, Row, SectionTitle } from '../../../../components/kit/kit';
import type { Autopsy } from '../run/autopsy';
import { clockText, type Run, type RunEvent } from '../run/runModel';
import { DetailPanel } from './DetailPanel';
import { fmtDuration } from './runTimelineModel';
import { RunLog } from './RunLog';
import { StateWord } from './StateMark';
import styles from './AutopsyPanel.module.css';

type Stage = 'closed' | 'review' | 'prepared';

/** Why a task failed, and what a next try would carry. It prepares a retry and never starts one. */
export function AutopsyPanel({
  autopsy,
  run,
  source,
  docked,
  lesson,
  at,
  nameOf,
  onSeek,
  onClose,
}: {
  autopsy: Autopsy;
  run: Run;
  source: Source;
  docked: boolean;
  /** What the record says the next try has to know. Null when it says nothing. */
  lesson: string | null;
  at: number | null;
  nameOf: (taskId: string) => string;
  onSeek: (event: RunEvent) => void;
  onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>('closed');
  const { chain, failure, lastGood, again, keep, causeKnown } = autopsy;
  const first = chain[0] ?? null;
  const restart = first?.taskId ?? autopsy.taskId;
  // A task without a time adds nothing to the sum, so the sum says which ones are missing.
  const timed = again.filter((id) => run.rows.get(id)?.start != null);
  const cost = timed.reduce((sum, id) => sum + run.rows.get(id)!.duration, 0);
  const untimed = again.filter((id) => !timed.includes(id));

  const actions = useMemo(() => {
    const list = {
      prepare: {
        name: 'pipelines.prepareRetry',
        label: () => 'Show what a retry with this context would do',
        blocked: () => (stage === 'closed' ? null : 'The retry is already on the screen'),
        run: () => setStage('review'),
      },
      confirm: {
        name: 'pipelines.confirmRetry',
        label: () => 'Confirm the prepared retry. Nothing is sent',
        blocked: () => (stage === 'review' ? null : 'There is no retry to confirm'),
        run: () => setStage('prepared'),
      },
      cancel: {
        name: 'pipelines.cancelRetry',
        label: () => 'Put the prepared retry away',
        blocked: () => (stage === 'closed' ? 'There is no retry to put away' : null),
        run: () => setStage('closed'),
      },
    } satisfies Record<string, NamedAction>;
    return list;
  }, [stage]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  return (
    <DetailPanel
      id="pipeline-autopsy"
      data-testid="pipelines-autopsy"
      title="Autopsy"
      source={source}
      open
      docked={docked}
      onClose={onClose}
      closeLabel="Back to task"
    >
      <section className={styles.verdict}>
        <h3>{nameOf(autopsy.taskId)}</h3>
        <StateWord phase="failed">{failure ? `Failed at ${failure.clock}` : 'Failed'}</StateWord>
        <p>{failure?.text ?? 'The record holds no line that says how it failed.'}</p>
      </section>

      <section className={styles.part} aria-label="Cause chain">
        <SectionTitle>
          {causeKnown ? `Cause chain, first bad event on top` : 'Cause chain'}
        </SectionTitle>
        <ol className={styles.chain}>
          {chain.map((event, index) => (
            <li
              key={event.id}
              data-first={(causeKnown && index === 0) || undefined}
              data-last={index === chain.length - 1 || undefined}
            >
              <Row
                selected={at !== null && event.at === at}
                aria-label={`Show ${event.clock}: ${event.text}`}
                title={<span className={styles.text}>{event.text}</span>}
                trailing={event.clock}
                meta={
                  causeKnown && index === 0
                    ? `First bad event · ${nameOf(event.taskId)}`
                    : index === chain.length - 1
                      ? `Gave up · ${nameOf(event.taskId)}`
                      : `Led on · ${nameOf(event.taskId)}`
                }
                onClick={() => onSeek(event)}
              />
            </li>
          ))}
        </ol>
        {causeKnown ? null : (
          <p>First bad event: not known. The record names no cause for this failure.</p>
        )}
      </section>

      <section className={styles.part} aria-label="Last good step">
        <SectionTitle>Last good step</SectionTitle>
        {lastGood ? (
          <Row
            selected={at !== null && lastGood.at === at}
            aria-label={`Show ${lastGood.clock}: ${lastGood.text}`}
            title={<span className={styles.text}>{lastGood.text}</span>}
            trailing={lastGood.clock}
            meta={nameOf(lastGood.taskId)}
            onClick={() => onSeek(lastGood)}
          />
        ) : (
          <p>Not known. No step was finished before the first bad event.</p>
        )}
      </section>

      <section className={styles.part} aria-label="Retry with this context">
        <SectionTitle>Retry with this context</SectionTitle>
        {stage === 'closed' ? (
          <>
            <p>Shows first what would run again. It starts nothing.</p>
            <Btn
              action={actions.prepare}
              data-testid="pipelines-retry-prepare"
              className={styles.main}
            >
              Prepare the retry
            </Btn>
          </>
        ) : (
          <div className={styles.packet} data-stage={stage} data-testid="pipelines-retry">
            <KeyValue
              rows={[
                ['Starts at', nameOf(restart)],
                ['Tells it', lesson ?? 'Not known: the record holds no lesson'],
                [
                  'Gives it',
                  failure ? `The failure of ${failure.clock} and its cause chain` : 'Not known',
                ],
                ['Keeps', keep.length ? keep.map(nameOf).join(', ') : 'Nothing'],
                ['Runs again', again.map(nameOf).join(', ')],
                [
                  'Work last time',
                  !timed.length
                    ? 'Not known: no time is recorded for these tasks'
                    : untimed.length
                      ? `At least ${fmtDuration(cost)}. No time is recorded for ${untimed.map(nameOf).join(', ')}`
                      : fmtDuration(cost),
                ],
              ]}
            />
            {stage === 'review' ? (
              <div className={styles.buttons}>
                <Btn
                  variant="chosen"
                  action={actions.confirm}
                  data-testid="pipelines-retry-confirm"
                >
                  Confirm
                </Btn>
                <Btn action={actions.cancel}>Cancel</Btn>
              </div>
            ) : (
              <>
                <p role="status" className={styles.state}>
                  <StateWord phase="queued">Prepared, not sent</StateWord>
                  This screen has no runner to send it to.
                </p>
                <div className={styles.buttons}>
                  <Btn action={actions.cancel}>Put it away</Btn>
                </div>
              </>
            )}
          </div>
        )}
      </section>
      {at === null ? null : (
        <p className={styles.at}>{`The graph and the timeline show ${clockText(at)}.`}</p>
      )}
      {docked ? (
        <section className={`${styles.part} ${styles.whole}`} aria-label="Whole run">
          <SectionTitle>Log of the whole run</SectionTitle>
          <RunLog run={run} at={at} selectedId={autopsy.taskId} nameOf={nameOf} />
        </section>
      ) : null}
    </DetailPanel>
  );
}
