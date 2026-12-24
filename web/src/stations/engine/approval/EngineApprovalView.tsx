import { useRef, useState, type KeyboardEvent } from 'react';
import {
  Btn,
  DataTable,
  Empty,
  GateLadder,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  StateChip,
  type GateStep,
  type Tone,
} from '../../../components/kit/kit';
import { mapTaskStage, type SavantTask } from '../../../data/savant';
import { useEngine } from '../../../data/engineStore';
import { HARNESS_SAMPLE } from '../overview/overviewSample';
import { LEDGER_UNAVAILABLE_LABEL, type LedgerRun } from '../../../ledger/ledgerContract';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { TabBody } from '../plan/tabParts';
import { G12PhoneApprovalExample } from './G12PhoneApprovalExample';
import { MiniDag } from '../overview/parts/MiniDag';
import { PullReview } from '../github/PullReview';
import styles from './EngineApprovalView.module.css';

type Status = 'live' | 'cached' | 'denied' | 'unavailable' | 'checking' | 'idle';

function formatUtcMinutes(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown time';
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

function formatClockMinutes(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown time';
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

function formatAge(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || !Number.isFinite(nowMs)) return 'unknown age';
  const minutes = Math.max(1, Math.floor((nowMs - ms) / 60_000));
  if (minutes < 60) return `${minutes} min old`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h old`;
  return `${Math.floor(hours / 24)} days old`;
}

function machineOf(harness: string): string {
  return HARNESS_SAMPLE[harness.toLowerCase()]?.machine ?? '—';
}

interface RunStateView {
  word: string;
  note: string;
  tone: Tone;
}

function runStateView(run: LedgerRun): RunStateView {
  if (run.state === 'running') {
    return {
      word: 'Working',
      note: 'In progress. Entry counts are not reported by the ledger.',
      tone: 'ok',
    };
  }
  if (run.state === 'stopping') {
    return {
      word: 'Stopping',
      note: 'Stop in progress. Waiting for the Engine to confirm.',
      tone: 'ok',
    };
  }
  if (run.state === 'queued') {
    return { word: 'Queued', note: 'Waiting to start.', tone: 'idle' };
  }
  if (run.state === 'succeeded') {
    return run.receipt_ref
      ? { word: 'Receipt', note: `Receipt ${run.receipt_ref}`, tone: 'ok' }
      : {
          word: 'Unconfirmed',
          note: 'No ledger receipt. Success is not confirmed.',
          tone: 'wait',
        };
  }
  if (run.state === 'failed') {
    return { word: 'Error', note: 'Run failed.', tone: 'fail' };
  }
  if (run.state === 'cancelled') {
    return run.ended_at
      ? {
          word: 'Stopped',
          note: `Confirmed by Engine ledger at ${formatUtcMinutes(run.ended_at)}.`,
          tone: 'idle',
        }
      : {
          word: 'Cancelled',
          note: 'No end time recorded by the ledger.',
          tone: 'idle',
        };
  }
  return {
    word: 'Unknown outcome',
    note: 'The ledger does not report whether this run started.',
    tone: 'wait',
  };
}

function runNotice(run: LedgerRun): string | null {
  if (run.state === 'unknown') {
    return 'Outcome unknown. The run may have started. Check the run ledger before approving again. No replay.';
  }
  if (run.state === 'cancelled') {
    return run.ended_at
      ? `Stopped. Confirmed by Engine ledger at ${formatUtcMinutes(run.ended_at)}. Entry counts are not reported by the ledger.`
      : 'Cancelled. The ledger records no end time for this run.';
  }
  if (run.state === 'succeeded') {
    return run.receipt_ref
      ? `Accepted by Engine ledger · receipt ${run.receipt_ref}. A receipt confirms acceptance, not completion.`
      : 'Success is not confirmed · no ledger receipt. Success appears only after a ledger receipt.';
  }
  if (run.state === 'failed') {
    return 'Error · the run failed. Check the run ledger before approving again.';
  }
  if (run.state === 'running') {
    return 'Working · the run is in progress. Stop requires a stop transport.';
  }
  if (run.state === 'stopping') {
    return 'Stopping · the run is ending. A stop is confirmed only by the Engine ledger.';
  }
  if (run.state === 'queued') {
    return 'Queued · the run has not started.';
  }
  return null;
}

function runSteps(run: LedgerRun, view: RunStateView): GateStep[] {
  return [
    { label: 'Started', time: formatUtcMinutes(run.started_at), state: 'done' },
    {
      label: view.word,
      detail: view.note,
      state: run.state === 'failed' ? 'fail' : run.state === 'running' || run.state === 'stopping' ? 'now' : 'done',
    },
    {
      label: 'Ended',
      time: run.ended_at ? formatUtcMinutes(run.ended_at) : 'Not recorded',
      state: run.ended_at ? 'done' : 'next',
    },
    {
      label: 'Receipt',
      time: run.receipt_ref ?? 'None',
      state: run.receipt_ref ? 'done' : 'next',
    },
  ];
}

const GATE_LABELS = ['Planned', 'Built', 'Verifying', 'Signoff'] as const;

function taskSteps(task: SavantTask): GateStep[] {
  const stage = mapTaskStage(task.status);
  const gate = String(task.gateState ?? '').toUpperCase();
  let states: GateStep['state'][];
  if (stage === 'blocked' || gate === 'BLOCKED') {
    states = ['done', 'done', 'fail', 'next'];
  } else if (stage === 'todo') {
    states = ['now', 'next', 'next', 'next'];
  } else if (stage === 'done' && gate === 'VERIFIED') {
    states = ['done', 'done', 'done', 'done'];
  } else if (gate === 'VERIFIED') {
    states = ['done', 'done', 'done', 'now'];
  } else if (stage === 'done' || gate === 'AWAITING APPROVAL') {
    states = ['done', 'done', 'now', 'next'];
  } else {
    states = ['done', 'now', 'next', 'next'];
  }
  return GATE_LABELS.map((label, index) => ({ label, state: states[index]! }));
}

const AWAITING = 'AWAITING APPROVAL';

function gateView(gate: string): { word: string; tone: Tone } {
  if (gate === 'VERIFIED') return { word: 'Verified', tone: 'ok' };
  if (gate === AWAITING) return { word: 'Awaiting', tone: 'wait' };
  if (gate === 'BLOCKED') return { word: 'Blocked', tone: 'fail' };
  return { word: 'Unverified', tone: 'idle' };
}

function GateChip({ gate }: { gate: string }) {
  const view = gateView(gate);
  return <StateChip tone={view.tone}>{view.word}</StateChip>;
}

/** Two large disabled buttons and the plain reason nothing can be approved from this tab. */
function DecisionActions({ prefix }: { prefix: 'g03' | 'gate' }) {
  return (
    <div className={styles.decisions}>
      <div className={styles.decisionActions}>
        <Btn className={styles.bigBtn} data-testid={`${prefix}-decline`} disabled aria-describedby={`${prefix}-approve-reason`}>
          Reject
        </Btn>
        <Btn
          className={styles.bigBtn}
          variant="chosen"
          data-testid={`${prefix}-approve`}
          disabled
          aria-describedby={`${prefix}-approve-reason`}
        >
          Approve
        </Btn>
      </div>
      <Meta>
        <span id={`${prefix}-approve-reason`} data-testid={`${prefix}-approve-reason`}>
          Approving or rejecting from this tab is not connected yet.
        </span>
      </Meta>
    </div>
  );
}

function RunDecision({
  run,
  snapshot,
  nowMs,
}: {
  run: LedgerRun;
  snapshot: { state: 'live' | 'cached'; fetched_at: string };
  nowMs: number;
}) {
  const view = runStateView(run);
  const notice = runNotice(run);
  return (
    <Panel
      data-testid="g03-detail"
      aria-label="Run decision"
      className={styles.card}
      bodyClassName={styles.cardBody}
    >
      <header className={styles.cardHead}>
        <div>
          <h2 className={styles.cardTitle}>{run.run_id}</h2>
          <Meta>{`${run.command_id} · Harness and machine not recorded by the ledger`}</Meta>
        </div>
        <StateChip tone={view.tone}>{view.word}</StateChip>
      </header>
      <div className={styles.cardMain}>
        <section className={styles.section} aria-label="If you approve">
          <SectionTitle>If you approve</SectionTitle>
          {notice ? <p data-testid="g03-notice">{notice}</p> : null}
          {snapshot.state === 'cached' ? (
            <p>
              {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
                snapshot.fetched_at,
              )}. Recheck before approving.`}
            </p>
          ) : null}
          <p className={styles.warning} data-testid="g03-warning">
            <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs cannot be
            replayed. A stop may leave partial results.
          </p>
        </section>
        <section className={styles.section} aria-label="What changes">
          <SectionTitle>What changes</SectionTitle>
          <Empty title="No change content" data-testid="g03-binding">
            <p>Content binding unavailable · no approval target is connected.</p>
          </Empty>
        </section>
        <section className={styles.section} aria-label="Checks">
          <SectionTitle>Checks</SectionTitle>
          <ul className={styles.checks}>
            <li className={styles.check}>
              <span>Approval transport</span>
              <StateChip tone="idle" boxed>
                Not connected
              </StateChip>
            </li>
            <li className={styles.check}>
              <span>Stop transport</span>
              <StateChip tone="idle" boxed>
                Not connected
              </StateChip>
            </li>
            <li className={styles.check}>
              <span>Content binding</span>
              <StateChip tone="idle" boxed>
                Unavailable
              </StateChip>
            </li>
          </ul>
        </section>
        <DecisionActions prefix="g03" />
      </div>
      <div className={styles.cardSide}>
        <section className={styles.section} aria-label="Risk and history">
          <SectionTitle>Risk</SectionTitle>
          <div>
            <StateChip tone={view.tone}>{view.word}</StateChip>
          </div>
          <p>{view.note}</p>
          <p>The ledger does not record who asked.</p>
          <KeyValue rows={[['Command', run.command_id]]} />
          <SectionTitle>History</SectionTitle>
          <GateLadder label="Run history" steps={runSteps(run, view)} />
          <KeyValue
            rows={[
              ['Started', formatUtcMinutes(run.started_at)],
              ['Ended', run.ended_at ? formatUtcMinutes(run.ended_at) : 'Not recorded'],
              ['Receipt', run.receipt_ref ?? 'None'],
            ]}
          />
          <div className={styles.stopRow}>
            <Btn
              variant="danger"
              data-testid="g03-stop"
              disabled
              aria-describedby="g03-stop-reason"
            >
              Stop request
            </Btn>
            <Meta>
              <span id="g03-stop-reason" data-testid="g03-stop-reason">
                Stop unavailable · no stop transport connected.
              </span>
            </Meta>
          </div>
        </section>
      </div>
    </Panel>
  );
}

function TaskDecision({
  task,
  tasks,
  onPick,
}: {
  task: SavantTask;
  tasks: readonly SavantTask[];
  onPick: (id: string) => void;
}) {
  const before = tasks.filter((t) => task.depends_on.includes(t.task_id));
  const after = tasks.filter((t) => t.depends_on.includes(task.task_id));
  const view = gateView(task.gateState);
  const checks = [
    ...before.map((t) => ({ id: t.task_id, check: t.title, who: t.harness, gate: t.gateState })),
    { id: 'gate', check: 'Review of this task', who: task.verifier, gate: task.gateState },
  ];
  return (
    <Panel
      data-testid="gate-detail"
      aria-label="Request decision"
      className={styles.card}
      bodyClassName={styles.cardBody}
    >
      <header className={styles.cardHead}>
        <div>
          <h2 className={styles.cardTitle}>{task.title}</h2>
          <Meta>{`${task.harness} · ${machineOf(task.harness)}`}</Meta>
        </div>
        <StateChip tone={view.tone}>{view.word}</StateChip>
      </header>
      <div className={styles.cardMain}>
        <section className={styles.section} aria-label="If you approve">
          <SectionTitle>If you approve</SectionTitle>
          <p>
            The gate is approved.{' '}
            {after.length
              ? `These tasks can start: ${after.map((t) => t.title).join(', ')}.`
              : 'Nothing waits on this task.'}
          </p>
        </section>
        <section className={styles.section} aria-label="What changes">
          <SectionTitle>What changes</SectionTitle>
          <Meta>No diff is attached. These are the recorded steps.</Meta>
          <DataTable
            label="Recorded steps"
            columns={[
              { key: 'time', label: 'Time', width: '72px', render: (line) => line.slice(0, 8) },
              {
                key: 'step',
                label: 'Step',
                render: (line) => <span className={styles.wrap}>{line.slice(9)}</span>,
              },
            ]}
            rows={task.stepLog}
            rowKey={(line) => line}
          />
        </section>
        <section className={styles.section} aria-label="Checks">
          <SectionTitle>Checks</SectionTitle>
          <ul className={styles.checks}>
            {checks.map((c) => (
              <li key={c.id} className={styles.check}>
                <span>
                  {c.check} · {c.who}
                </span>
                <StateChip tone={gateView(c.gate).tone} boxed>
                  {gateView(c.gate).word}
                </StateChip>
              </li>
            ))}
          </ul>
        </section>
        <DecisionActions prefix="gate" />
        <section className={styles.section} aria-label="Where this sits">
          <SectionTitle>Where this sits</SectionTitle>
          <MiniDag
            label="This task in its pipeline"
            tasks={tasks.filter((t) => t.workspace_id === task.workspace_id)}
            onPick={onPick}
          />
        </section>
      </div>
      <div className={styles.cardSide}>
        <section className={styles.section} aria-label="Risk and history">
          <SectionTitle>Risk</SectionTitle>
          <div>
            <GateChip gate={task.gateState} />
          </div>
          <KeyValue
            rows={[
              ['Priority', task.priority],
              ['Workspace mode', task.workspaceMode],
              ['Time used', `${task.elapsed} of ${task.budget}`],
            ]}
          />
          <p>The sample records no requester.</p>
          <SectionTitle>History</SectionTitle>
          <GateLadder label="Gate ladder" steps={taskSteps(task)} />
          <KeyValue
            rows={[
              ['Created', formatUtcMinutes(task.created_at)],
              ['Updated', formatUtcMinutes(task.updated_at)],
              ['Status', task.status],
            ]}
          />
        </section>
      </div>
    </Panel>
  );
}

export function EngineApprovalView() {
  const { ledgerReadStatus, ledgerResult, refreshLedger, now, maxAgeMs } = useLedger();
  const { allWorkspaceTasks, activeWorkspace } = useEngine();
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    rawSnapshot !== null && liveExpired
      ? { ...rawSnapshot, state: 'cached' as const }
      : rawSnapshot;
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
  const tasks = status === 'denied' ? [] : allWorkspaceTasks;
  const waiting = tasks.filter((t) => t.gateState === AWAITING);
  // A run is shown first; a chosen task replaces it; with no run the first waiting task is shown.
  const chosenTask = tasks.find((t) => t.task_id === selectedId) ?? null;
  const selectedRun = runs.find((run) => run.run_id === selectedId) ?? (chosenTask ? null : (runs[0] ?? null));
  // No approval target is shown while the ledger has no snapshot (denied, checking, unavailable, idle).
  const selectedTask = selectedRun ? null : (chosenTask ?? waiting[0] ?? null);
  const tabStop = selectedRun?.run_id ?? runs[0]?.run_id;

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

  const selectAndFocus = (runId: string) => {
    setSelectedId(runId);
    rowRefs.current[runId]?.focus();
  };

  const moveSelection = (index: number) => {
    const next = runs[(index + runs.length) % runs.length];
    if (next) selectAndFocus(next.run_id);
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveSelection(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveSelection(runs.length - 1);
    }
  };

  const choose = (id: string) => setSelectedId(id);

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

  return (
    <>
      <EnginePageHeading
        title="Approval"
        facts={`${waiting.length} ${waiting.length === 1 ? 'gate' : 'gates'} awaiting approval · ${activeWorkspace?.name ?? 'No workspace'} · Example data`}
        sources={[
          {
            id: 'gates',
            name: 'Pipeline gates',
            tone: 'idle',
            state: 'Fixed sample',
            detail: 'Gates and the phone request are samples. No gate can be approved from this tab.',
          },
        ]}
        actions={
          <Btn
            data-testid="g03-check-ledger"
            disabled={status === 'checking'}
            onClick={() => {
              void refreshLedger();
            }}
          >
            Check run ledger
          </Btn>
        }
      />
      <TabBody data-testid="g03-approval" className={styles.bodyLayout}>
        <Panel aria-label="Requests" title="Queue" className={styles.queue}>
          <SectionTitle>Waiting for approval</SectionTitle>
          <RowList>
            {waiting.map((task) => (
              <li key={task.task_id}>
                <Row
                  title={task.title}
                  meta={`${task.harness} · ${task.priority} · checked by ${task.verifier}`}
                  selected={selectedTask?.task_id === task.task_id}
                  aria-current={selectedTask?.task_id === task.task_id ? 'true' : undefined}
                  data-testid={`approval-task-${task.task_id}`}
                  onClick={() => choose(task.task_id)}
                />
              </li>
            ))}
          </RowList>
          {waiting.length === 0 ? (
            <Empty title={status === 'denied' ? 'Denied' : 'No gates'}>
              <p>{status === 'denied' ? 'No gate is shown.' : 'Nothing in this workspace is waiting for approval.'}</p>
            </Empty>
          ) : null}

          <section className={styles.timeline} aria-label="Recently verified">
            <SectionTitle>Recently verified</SectionTitle>
            <RowList>
              {tasks
                .filter((t) => t.gateState === 'VERIFIED')
                .slice(0, 6)
                .map((t) => (
                  <li key={t.task_id}>
                    <Row
                      title={t.title}
                      meta={`${t.harness} · checked by ${t.verifier}`}
                      selected={selectedTask?.task_id === t.task_id}
                      aria-current={selectedTask?.task_id === t.task_id ? 'true' : undefined}
                      onClick={() => choose(t.task_id)}
                    />
                  </li>
                ))}
            </RowList>
          </section>

          <section className={styles.timeline} aria-label="Run timeline">
            <SectionTitle>Run timeline</SectionTitle>
            <span className={styles.provenance} data-testid="g03-provenance" role="status" aria-live="polite">
              {provenance}
            </span>
            {ledgerState ? (
              <Empty title="Run ledger" data-testid="g03-state">
                <p>{ledgerState}</p>
                <Meta>{approvalState}</Meta>
              </Empty>
            ) : (
              <RowList>
                {runs.map((run, index) => {
                  const view = runStateView(run);
                  const selected = selectedRun?.run_id === run.run_id;
                  return (
                    <li key={run.run_id}>
                      <Row
                        ref={(el: HTMLButtonElement | null) => {
                          rowRefs.current[run.run_id] = el;
                        }}
                        title={run.run_id}
                        trailing={<StateChip tone={view.tone}>{view.word}</StateChip>}
                        meta={`${run.command_id} · ${view.note}`}
                        selected={selected}
                        data-testid={`g03-run-${run.run_id}`}
                        aria-current={selected ? 'true' : undefined}
                        tabIndex={run.run_id === tabStop ? 0 : -1}
                        onClick={() => choose(run.run_id)}
                        onKeyDown={(event) => onRowKeyDown(event, index)}
                      />
                    </li>
                  );
                })}
              </RowList>
            )}
          </section>
        </Panel>

        <div className={styles.work}>
          <PullReview className={styles.pulls} />
          {selectedRun && snapshot ? (
            <RunDecision run={selectedRun} snapshot={snapshot} nowMs={nowMs} />
          ) : selectedTask ? (
            <TaskDecision task={selectedTask} tasks={allWorkspaceTasks} onPick={choose} />
          ) : (
            <Panel aria-label="Request decision" className={styles.card} bodyClassName={styles.cardEmpty}>
              <Empty title={status === 'denied' ? 'Denied' : 'No request'}>
                <p>{approvalState}</p>
              </Empty>
            </Panel>
          )}

          <G12PhoneApprovalExample ledgerDenied={status === 'denied'} />
        </div>
      </TabBody>
    </>
  );
}
