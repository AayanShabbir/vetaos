import { Panel, Spark } from '../../../../components/deck';
import { Verdict } from '../../../../components/deck/Frame';
import { Btn, Meta, RowList } from '../../../../components/kit/kit';
import { DEMO_SNAPSHOT, type SavantTask } from '../../../../data/savant';
import type { NamedAction } from '../../../../actions/namedActions';
import { clockText, isAlive, runSignal, spanShort, type DeckRun } from '../overviewRuns';
import type { OverviewRuns } from '../useOverviewRuns';
import { toolName } from '../toolNames';
import { seconds } from './hued';
import styles from './RunningNow.module.css';

/** Finished runs below the running ones, so a live read always shows what it read. */
const FINISHED = 20;

const share = (task: SavantTask) =>
  Math.min(100, (seconds(task.elapsed) / Math.max(1, seconds(task.budget))) * 100);

/** The newest line of the task's own step log, without its clock time. */
const lastLine = (task: SavantTask) => task.stepLog.at(-1)?.slice(9).replace(/^\[[^\]]+\]\s*/, '') ?? null;

function Run({ run, now, zone, onOpen }: { run: DeckRun; now: number; zone: string | undefined; onOpen: (taskId: string) => void }) {
  const task = DEMO_SNAPSHOT.tasks.find((item) => item.task_id === run.taskId);
  const signal = runSignal(run);
  // A ledger run has no budget and no words of its own, and a queued one has used nothing yet: one line each.
  const queued = run.state === 'queued';
  const line = queued || !task;
  const time = task
    ? queued
      ? ''
      : `${task.elapsed} of ${task.budget}`
    : isAlive(run)
      ? `for ${spanShort(now - run.start)}`
      : run.end === null
        ? `since ${clockText(run.start, zone)}`
        : `at ${clockText(run.end, zone)}`;
  const body = (
    <>
      <span className={styles.name} title={run.title}>{run.title}</span>
      <span className={styles.facts}>
        <Verdict signal={signal} />
        <Meta>{[run.tool && !line ? toolName(run.tool) : '', time].filter(Boolean).join(' · ')}</Meta>
      </span>
      {task && !queued ? (
        <span
          className={styles.budget}
          role="progressbar"
          aria-label={`${run.title}, budget used`}
          aria-valuenow={Math.round(share(task))}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${share(task)}%` }} />
        </span>
      ) : null}
      {task && !queued && lastLine(task) ? <Meta className={styles.line}>{`› ${lastLine(task)}`}</Meta> : null}
    </>
  );
  return (
    <li className={styles.run} data-tone={signal.tone} data-line={line || undefined}>
      {task ? (
        <button
          type="button"
          className={styles.open}
          data-testid={`overview-running-${task.task_id}`}
          data-action="overview.openRun"
          title={`${run.title} · open in Pipelines`}
          onClick={() => onOpen(task.task_id)}
        >
          {body}
        </button>
      ) : (
        <div className={styles.open} data-testid={`ledger-run-${run.id}`}>
          {body}
        </div>
      )}
      {run.beat ? (
        <div className={styles.beat}>
          <Spark label="Events a minute" values={run.beat} over={`${run.beat.length} min`} height={32} />
        </div>
      ) : null}
    </li>
  );
}

/** What runs at this moment. With a ledger read it also lists the newest finished runs. */
export function RunningNow({
  read,
  runs,
  ledgerState,
  readAgain,
  onOpen,
}: {
  read: OverviewRuns;
  runs: readonly DeckRun[] | null;
  ledgerState: string;
  readAgain: NamedAction;
  onOpen: (taskId: string) => void;
}) {
  const alive = runs?.filter(isAlive) ?? [];
  const running = alive.filter((run) => run.state === 'running').length;
  const queued = runs?.filter((run) => run.state === 'queued') ?? [];
  const finished = read.sample
    ? []
    : (runs ?? [])
        .filter((run) => !isAlive(run) && run.state !== 'queued')
        .sort((a, b) => b.start - a.start);
  return (
    <Panel
      title={runs ? `Running · ${running}` : 'Running'}
      source={read.source}
      className={styles.panel}
      data-testid={read.sample ? 'overview-running' : 'engine-ledger-panel'}
      data-ledger-state={read.sample ? undefined : ledgerState}
      actions={
        read.sample ? undefined : (
          <Btn className={styles.again} data-testid="ledger-refresh" action={readAgain}>
            Refresh
          </Btn>
        )
      }
    >
      {runs ? (
        <>
          {alive.length ? null : <Meta>Nothing runs</Meta>}
          {alive.length + queued.length ? (
            <RowList aria-label="Running tasks">
              {[...alive, ...queued].map((run) => (
                <Run key={run.id} run={run} now={read.now} zone={read.zone} onOpen={onOpen} />
              ))}
            </RowList>
          ) : null}
          {finished.length ? (
            <div className={styles.finished}>
              <h3 className={styles.sub}>{`Finished · ${finished.length}${finished.length > FINISHED ? `, the newest ${FINISHED} here` : ''}`}</h3>
              <RowList aria-label="Finished runs">
                {finished.slice(0, FINISHED).map((run) => (
                  <Run key={run.id} run={run} now={read.now} zone={read.zone} onOpen={onOpen} />
                ))}
              </RowList>
            </div>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}
