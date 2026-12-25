import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Empty, Meta, Row, RowList, StateChip } from '../../../components/kit/kit';
import { useEngine } from '../../../data/engineStore';
import type { SavantTask } from '../../../data/savant';
import { LEDGER_UNAVAILABLE_LABEL, type LedgerRun } from '../../../ledger/ledgerContract';
import { useLedger } from '../../../ledger/ledgerStore';
import type { Pull } from '../github/githubContract';
import { useGitHub } from '../github/useGitHub';
import { TabBody } from '../plan/tabParts';
import { useWide } from '../shared/useWide';
import { ApprovalHeading } from './ApprovalHeading';
import { Decision } from './Decision';
import { evidenceOf } from './evidence';
import { AWAITING, linkedPullOf, machineOf } from './gates';
import { AskPane, RequestPane, RequestQueue, useRequests } from './Requests';
import { riskOf } from './risk';
import { RunRecord, type EngineCancel } from './RunRecord';
import { runStateView, runTone } from './runState';
import { barOf, lengthOf, MOST, scaleOf } from './runTime';
import { useNamedActions } from './useNamedActions';
import { formatAge, formatClockMinutes, formatUtcMinutes } from './when';
import styles from './EngineApprovalView.module.css';

type Status = 'live' | 'cached' | 'denied' | 'unavailable' | 'checking' | 'idle';
type Selection = { kind: 'task' | 'run' | 'request' | 'ask'; id: string };

function desktopEngineCancel(): EngineCancel | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { vetaosDesktop?: { engine?: { cancel?: EngineCancel } } }).vetaosDesktop;
  return bridge?.engine?.cancel ?? null;
}

/** The mark, the word and the number of a gate's risk. A gate without a change has no number. */
function RiskMark({ task, pull, sample }: { task: SavantTask; pull: Pull | undefined; sample: boolean }) {
  if (!pull) return <StateChip tone="idle">risk not known</StateChip>;
  const risk = riskOf(task, pull, evidenceOf(pull, sample));
  // What was not read can only add points.
  return <StateChip tone={risk.tone}>{`risk ${risk.score}${risk.gaps.length ? ' or more' : ''}`}</StateChip>;
}

/** The first words of the note when they fit in a row, else how long the run took. The tip has it all. */
function briefly(run: LedgerRun, note: string): string {
  const first = note.split('. ')[0]!.replace(/\.$/, '');
  return first.length <= 20 ? first : lengthOf(run);
}

export function EngineApprovalView() {
  const wide = useWide();
  const { ledgerReadStatus, ledgerResult, refreshLedger, now, maxAgeMs } = useLedger();
  const { allWorkspaceTasks, activeWorkspace } = useEngine();
  const github = useGitHub();
  const requests = useRequests();
  const [selected, setSelected] = useState<Selection | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const nowMs = now();
  const loading = ledgerReadStatus === 'loading';

  const rawSnapshot =
    !loading &&
    ledgerResult !== null &&
    (ledgerResult.state === 'live' || ledgerResult.state === 'cached')
      ? ledgerResult
      : null;
  const fetchedMs = rawSnapshot ? Date.parse(rawSnapshot.fetched_at) : Number.NaN;
  const liveExpired =
    rawSnapshot !== null &&
    rawSnapshot.state === 'live' &&
    Number.isFinite(fetchedMs) &&
    Number.isFinite(nowMs) &&
    Number.isFinite(maxAgeMs) &&
    maxAgeMs >= 0 &&
    nowMs - fetchedMs > maxAgeMs;
  const snapshot =
    rawSnapshot !== null && liveExpired ? { ...rawSnapshot, state: 'cached' as const } : rawSnapshot;
  const status: Status = loading
    ? 'checking'
    : ledgerReadStatus === 'idle'
      ? 'idle'
      : snapshot
        ? snapshot.state
        : ledgerResult?.state === 'denied' || ledgerReadStatus === 'denied'
          ? 'denied'
          : 'unavailable';

  const runs = snapshot ? snapshot.runs : [];
  const timed = runs.slice(0, MOST);
  const scale = scaleOf(timed);
  const tasks = status === 'denied' ? [] : allWorkspaceTasks;
  const waiting = tasks.filter((t) => t.gateState === AWAITING);
  // The decision stays readable without a ledger; its buttons need a read.
  const canShowTask = status !== 'denied';
  const selectedTask =
    canShowTask && selected?.kind === 'task'
      ? (tasks.find((t) => t.task_id === selected.id) ?? null)
      : null;
  const selectedRun =
    snapshot && selected?.kind === 'run'
      ? (runs.find((run) => run.run_id === selected.id) ?? null)
      : null;
  const effectiveTask = canShowTask
    ? (selectedTask ?? (selected && selected.kind !== 'task' ? null : (waiting[0] ?? null)))
    : null;
  const effectiveRun = snapshot
    ? (selectedRun ?? (selected?.kind === 'task' ? null : effectiveTask ? null : (runs[0] ?? null)))
    : null;
  const tabStop = effectiveRun?.run_id ?? runs[0]?.run_id;
  const requesting = selected?.kind === 'request' || selected?.kind === 'ask';

  const provenance =
    status === 'live' && snapshot
      ? `Source: Engine ledger · Live · as of ${formatClockMinutes(snapshot.fetched_at)}`
      : status === 'cached' && snapshot
        ? `Source: Engine ledger · Cached · ${formatAge(snapshot.fetched_at, nowMs)} · as of ${formatUtcMinutes(snapshot.fetched_at)}`
        : status === 'denied'
          ? 'Source: Engine ledger · Denied'
          : status === 'checking'
            ? 'Source: Engine ledger · Checking'
            : status === 'idle'
              ? 'Source: Engine ledger · Unprobed'
              : 'Source: Engine ledger · Unavailable';

  const ledgerState =
    status === 'denied'
      ? 'Access denied · cache cleared. Nothing is shown from memory.'
      : status === 'unavailable'
        ? LEDGER_UNAVAILABLE_LABEL
        : status === 'checking'
          ? 'Checking ledger…'
          : status === 'idle'
            ? 'Unprobed · no ledger read has run.'
            : runs.length === 0
              ? 'No runs in ledger · First run · nothing has run yet.'
              : null;
  const approvalState =
    status === 'denied'
      ? 'Denied. No cached run or approval target is shown.'
      : status === 'unavailable'
        ? 'Approval unavailable · Engine ledger could not be read.'
        : status === 'checking'
          ? 'Checking the ledger before showing any run.'
          : status === 'idle'
            ? 'Unprobed. Check the run ledger to read runs.'
            : 'No run selected. First run has no approval target yet.';

  const ledgerSource: Source = snapshot
    ? { state: snapshot.state === 'live' ? 'live' : 'stale', asOf: snapshot.fetched_at }
    : { state: 'unknown', asOf: null, reason: ledgerState ?? undefined };

  // A commit can move while the owner is in another window, and a moved commit locks the approval.
  const { bridge, refresh } = github;
  const { example, reread } = requests;
  useEffect(() => {
    if (!bridge) return;
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [bridge, refresh]);
  useEffect(() => {
    if (example) return;
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, [example, reread]);

  const checkLedger: NamedAction = {
    name: 'approval.checkLedger',
    label: () => 'Check the run ledger',
    blocked: () => (status === 'checking' ? 'The ledger is being read' : null),
    run: () => void refreshLedger(),
  };
  const readGitHub: NamedAction = {
    name: 'approval.readGitHub',
    label: () => 'Read the pull requests again',
    blocked: () => (bridge ? null : 'Needs the desktop app'),
    run: refresh,
  };
  useNamedActions([checkLedger, readGitHub]);

  const moveSelection = (index: number) => {
    const next = runs[(index + runs.length) % runs.length];
    if (!next) return;
    setSelected({ kind: 'run', id: next.run_id });
    rowRefs.current[next.run_id]?.focus();
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: runs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    moveSelection(to);
  };

  return (
    <>
      <ApprovalHeading
        title="Approval"
        facts={`${status === 'denied' ? 'Gates not known' : `${waiting.length} ${waiting.length === 1 ? 'gate' : 'gates'} awaiting approval`} · ${activeWorkspace?.name ?? 'No workspace'} · Example data`}
        sources={[
          {
            id: 'gates',
            name: 'Pipeline gates',
            tone: 'idle',
            state: 'Fixed sample',
            detail:
              'Queue, files, checks and proof logs are samples. Approve uses the linked GitHub pull request when the desktop bridge is present; otherwise the choice is recorded locally.',
          },
        ]}
        actions={
          <>
            {bridge ? <Btn action={readGitHub}>Read GitHub again</Btn> : null}
            <Btn data-testid="g03-check-ledger" disabled={status === 'checking'} action={checkLedger}>
              Check run ledger
            </Btn>
          </>
        }
      />
      <TabBody data-testid="g03-approval" className={styles.bodyLayout}>
        <div className={styles.queue}>
          <Panel
            title="Queue"
            className={styles.fit}
            source={
              status === 'denied'
                ? { state: 'unknown', asOf: null, reason: 'Access denied.' }
                : { state: 'sample', asOf: null }
            }
          >
            <section aria-label="Waiting for a decision">
              <RowList>
                {waiting.map((task) => {
                  const isSelected = effectiveTask?.task_id === task.task_id;
                  return (
                    <li key={task.task_id}>
                      <Row
                        title={task.title}
                        meta={
                          <>
                            <RiskMark
                              task={task}
                              pull={linkedPullOf(task, github.pulls)}
                              sample={github.source === 'sample'}
                            />
                            <span>{`${task.harness} on ${machineOf(task.harness)}, checked by ${task.verifier}`}</span>
                          </>
                        }
                        className={styles.gateRow}
                        selected={isSelected}
                        aria-current={isSelected ? 'true' : undefined}
                        data-testid={`approval-task-${task.task_id}`}
                        onClick={() => setSelected({ kind: 'task', id: task.task_id })}
                      />
                    </li>
                  );
                })}
              </RowList>
              {waiting.length === 0 ? (
                <Empty title={status === 'denied' ? 'Denied' : 'No gates'}>
                  <p>
                    {status === 'denied'
                      ? 'No gate is shown.'
                      : 'Nothing in this workspace is waiting for approval.'}
                  </p>
                </Empty>
              ) : null}
            </section>
          </Panel>

          <RequestQueue
            requests={requests}
            selectedId={selected?.kind === 'request' ? selected.id : null}
            onPick={(id) => setSelected({ kind: 'request', id })}
            onAsk={() => setSelected({ kind: 'ask', id: '' })}
          />

          <Panel
            title="Run timeline"
            source={{ ...ledgerSource, reason: snapshot ? undefined : 'The run ledger was not read.' }}
            className={styles.timeline}
          >
            <Meta>
              <span data-testid="g03-provenance" role="status" aria-live="polite">
                {provenance}
              </span>
            </Meta>
            {ledgerState ? (
              <Empty title="Run ledger" data-testid="g03-state">
                <p>{ledgerState}</p>
              </Empty>
            ) : (
              <>
                {scale ? (
                  <p className={styles.hours} aria-hidden="true">
                    <span>{formatClockMinutes(new Date(scale.from).toISOString())}</span>
                    <span style={{ marginRight: `${100 - scale.at(scale.last)}%` }}>{`${formatClockMinutes(new Date(scale.last).toISOString())} UTC`}</span>
                  </p>
                ) : null}
                <RowList>
                  {runs.map((run, index) => {
                    const view = runStateView(run);
                    const bar = scale && index < MOST ? barOf(run, scale) : null;
                    const isSelected = effectiveRun?.run_id === run.run_id;
                    return (
                      <li key={run.run_id}>
                        <Row
                          ref={(el: HTMLButtonElement | null) => {
                            rowRefs.current[run.run_id] = el;
                          }}
                          title={run.run_id}
                          trailing={<StateChip tone={view.tone}>{view.word}</StateChip>}
                          className={styles.runRow}
                          meta={
                            <>
                              <span title={view.note}>{`${run.command_id} · ${briefly(run, view.note)}`}</span>
                              {bar ? (
                                <i className={styles.when} title={lengthOf(run)}>
                                  <i
                                    data-tone={runTone(run)}
                                    data-open={bar.open || undefined}
                                    style={{ left: `${bar.start}%`, right: `${100 - bar.end}%` }}
                                  />
                                </i>
                              ) : null}
                            </>
                          }
                          selected={isSelected}
                          data-testid={`g03-run-${run.run_id}`}
                          aria-current={isSelected ? 'true' : undefined}
                          tabIndex={run.run_id === tabStop ? 0 : -1}
                          onClick={() => setSelected({ kind: 'run', id: run.run_id })}
                          onKeyDown={(event) => onRowKeyDown(event, index)}
                        />
                      </li>
                    );
                  })}
                </RowList>
              </>
            )}
          </Panel>
        </div>

        {selected?.kind === 'ask' ? (
          <AskPane requests={requests} onCreated={(id) => setSelected({ kind: 'request', id })} />
        ) : selected?.kind === 'request' ? (
          <RequestPane key={selected.id} requests={requests} requestId={selected.id} />
        ) : null}
        {requesting ? null : effectiveTask ? (
          <Decision
            key={effectiveTask.task_id}
            task={effectiveTask}
            tasks={allWorkspaceTasks}
            pull={linkedPullOf(effectiveTask, github.pulls)}
            github={github}
            snapshot={snapshot}
            nowMs={nowMs}
            wide={wide}
            onPick={(id) => setSelected({ kind: 'task', id })}
          />
        ) : effectiveRun && snapshot ? (
          <RunRecord
            key={effectiveRun.run_id}
            run={effectiveRun}
            runs={runs}
            snapshot={snapshot}
            source={ledgerSource}
            nowMs={nowMs}
            engineCancel={desktopEngineCancel()}
          />
        ) : (
          <Panel
            hero
            title="Is this safe to accept?"
            className={`${styles.hero} ${styles.alone}`}
            source={{ state: 'unknown', asOf: null, reason: 'There is nothing to judge.' }}
            data-testid="g03-detail"
          >
            <header className={styles.answer} data-tone="idle">
              <div className={styles.said}>
                <h2 className={styles.verdict}>{status === 'denied' ? 'Denied' : 'No request'}</h2>
                <p>{approvalState}</p>
              </div>
            </header>
            <div className={styles.dark} aria-hidden="true" />
          </Panel>
        )}
      </TabBody>
    </>
  );
}
