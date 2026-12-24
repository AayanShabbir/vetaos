import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import {
  Btn,
  DataTable,
  Empty,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  StateChip,
  TaskCard,
  type Tone,
} from '../../../components/kit/kit';
import type { SavantTask } from '../../../data/savant';
import { useEngine } from '../../../data/engineStore';
import {
  LEDGER_UNAVAILABLE_LABEL,
  type LedgerRun,
} from '../../../ledger/ledgerContract';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { columnsOf, Details, TabBody, TaskFlow, type FlowColumn } from '../plan/tabParts';
import { G12PhoneApprovalExample } from './G12PhoneApprovalExample';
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

/** What happens around one pipeline task: what came before it, the task, what it lets start. */
function TaskRequest({
  task,
  tasks,
  onSelect,
}: {
  task: SavantTask;
  tasks: readonly SavantTask[];
  onSelect: (id: string) => void;
}) {
  const before = tasks.filter((t) => task.depends_on.includes(t.task_id));
  const after = tasks.filter((t) => t.depends_on.includes(task.task_id));
  const card = (t: SavantTask) => (
    <TaskCard
      who={t.harness}
      title={t.title}
      state={gateView(t.gateState).word}
      tone={gateView(t.gateState).tone}
      trailing={t.elapsed}
      selected={t.task_id === task.task_id}
      aria-pressed={t.task_id === task.task_id}
      data-testid={`approval-node-${t.task_id}`}
      onClick={() => onSelect(t.task_id)}
    />
  );
  const columns: FlowColumn[] = [
    {
      key: 'before',
      empty: 'Nothing comes before it',
      cards: before.map((t) => ({ key: t.task_id, card: card(t), out: 'lit' })),
    },
    {
      key: 'this',
      cards: [
        {
          key: task.task_id,
          card: card(task),
          into: before.length ? 'lit' : undefined,
          out: after.length ? 'dim' : undefined,
        },
      ],
    },
    {
      key: 'after',
      empty: 'Nothing waits on it',
      cards: after.map((t) => ({ key: t.task_id, card: card(t), into: 'dim' })),
    },
  ];
  const checks = [
    ...before.map((t) => ({ id: t.task_id, check: t.title, who: t.harness, gate: t.gateState })),
    { id: 'gate', check: 'Review of this task', who: task.verifier, gate: task.gateState },
  ];

  return (
    <section className={styles.request} aria-label="Task request">
      <Panel title="What will happen" className={styles.what}>
        <div className={styles.flowHead} style={columnsOf(3)}>
          <Meta>Before</Meta>
          <Meta>This request</Meta>
          <Meta>Starts after approval</Meta>
        </div>
        <TaskFlow label="Order of work" columns={columns} />
      </Panel>
      <Panel title="The change itself" meta="No diff is attached. These are the recorded steps.">
        <DataTable
          label="Recorded steps"
          columns={[
            { key: 'time', label: 'Time', width: '72px', render: (line) => line.slice(0, 8) },
            { key: 'step', label: 'Step', render: (line) => <span className={styles.wrap}>{line.slice(9)}</span> },
          ]}
          rows={task.stepLog}
          rowKey={(line) => line}
        />
      </Panel>
      <Panel title="Checks" meta="Read only · approve this gate in Pipelines.">
        <DataTable
          label="Checks"
          columns={[
            { key: 'check', label: 'Check', render: (c) => <span className={styles.wrap}>{c.check}</span> },
            { key: 'who', label: 'Harness', render: (c) => c.who },
            { key: 'gate', label: 'Result', render: (c) => <GateChip gate={c.gate} /> },
          ]}
          rows={checks}
          rowKey={(c) => c.id}
        />
      </Panel>
    </section>
  );
}

export function EngineApprovalView() {
  const { ledgerReadStatus, ledgerResult, refreshLedger, now, maxAgeMs } = useLedger();
  const { allWorkspaceTasks, activeWorkspace } = useEngine();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);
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

  const notice = selectedRun ? runNotice(selectedRun) : null;
  const selectedState = selectedRun ? runStateView(selectedRun) : null;
  const choose = (id: string) => {
    setSelectedId(id);
    setDetailsOpen(true);
  };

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
        facts={`${waiting.length} gates awaiting approval · ${activeWorkspace?.name ?? 'No workspace'} · Example data`}
        sources={[
          {
            id: 'gates',
            name: 'Pipeline gates',
            tone: 'idle',
            state: 'Fixed sample',
            detail: 'Gates and the phone request are samples. Nothing can be approved from this tab.',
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
      <TabBody data-testid="g03-approval">
        <Panel aria-label="Requests" title="Requests">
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
          {selectedRun && selectedState && snapshot ? (
            <section className={styles.request} aria-label="Run detail" data-testid="g03-detail">
              <Panel
                title="What will happen"
                meta={selectedRun.run_id}
                className={styles.what}
                actions={<StateChip tone={selectedState.tone}>{selectedState.word}</StateChip>}
              >
                <KeyValue
                  rows={[
                    ['Run', selectedRun.run_id],
                    ['Command', selectedRun.command_id],
                  ]}
                />
                {notice ? <p data-testid="g03-notice">{notice}</p> : null}
                {snapshot.state === 'cached' ? (
                  <p>
                    {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
                      snapshot.fetched_at,
                    )}. Recheck before approving.`}
                  </p>
                ) : null}
              </Panel>
              <Panel title="The change itself">
                <Empty title="No change content" data-testid="g03-binding">
                  <p>Content binding unavailable · no approval target is connected.</p>
                </Empty>
              </Panel>
              <Panel title="Checks">
                <p className={styles.warning} data-testid="g03-warning">
                  <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs cannot
                  be replayed. A stop may leave partial results.
                </p>
                <div className={styles.action}>
                  <Btn variant="chosen" data-testid="g03-approve" disabled aria-describedby="g03-approve-reason">
                    Approve run
                  </Btn>
                  <Meta>
                    <span id="g03-approve-reason" data-testid="g03-approve-reason">
                      Disabled · no approval transport connected.
                    </span>
                  </Meta>
                </div>
                <div className={styles.action}>
                  <Btn data-testid="g03-decline" disabled aria-describedby="g03-decline-reason">
                    Decline · keep draft
                  </Btn>
                  <Meta>
                    <span id="g03-decline-reason" data-testid="g03-decline-reason">
                      Disabled · no approval draft to keep.
                    </span>
                  </Meta>
                </div>
                <div className={styles.action}>
                  <Btn variant="danger" data-testid="g03-stop" disabled aria-describedby="g03-stop-reason">
                    Stop request
                  </Btn>
                  <Meta>
                    <span id="g03-stop-reason" data-testid="g03-stop-reason">
                      Stop unavailable · no stop transport connected.
                    </span>
                  </Meta>
                </div>
                <Meta>Read only · nothing submits.</Meta>
              </Panel>
            </section>
          ) : (
            selectedTask && <TaskRequest task={selectedTask} tasks={allWorkspaceTasks} onSelect={choose} />
          )}

          <G12PhoneApprovalExample ledgerDenied={status === 'denied'} />
        </div>

        <Details
          open={detailsOpen}
          onClose={closeDetails}
          aria-label="Request details"
          title="Risk and history"
          meta={selectedRun?.run_id ?? selectedTask?.title}
        >
          {selectedRun && selectedState ? (
            <>
              <SectionTitle>Risk</SectionTitle>
              <div>
                <StateChip tone={selectedState.tone}>{selectedState.word}</StateChip>
              </div>
              <p>{selectedState.note}</p>
              <SectionTitle>Who asked</SectionTitle>
              <p>The ledger does not record who asked.</p>
              <KeyValue rows={[['Command', selectedRun.command_id]]} />
              <SectionTitle>History</SectionTitle>
              <KeyValue
                rows={[
                  ['Started', formatUtcMinutes(selectedRun.started_at)],
                  ['Ended', selectedRun.ended_at ? formatUtcMinutes(selectedRun.ended_at) : 'Not recorded'],
                  ['Receipt', selectedRun.receipt_ref ?? 'None'],
                ]}
              />
            </>
          ) : selectedTask ? (
            <>
              <SectionTitle>Risk</SectionTitle>
              <div>
                <GateChip gate={selectedTask.gateState} />
              </div>
              <KeyValue
                rows={[
                  ['Priority', selectedTask.priority],
                  ['Workspace mode', selectedTask.workspaceMode],
                  ['Time used', `${selectedTask.elapsed} of ${selectedTask.budget}`],
                ]}
              />
              <SectionTitle>Who asked</SectionTitle>
              <p>The sample records no requester.</p>
              <KeyValue
                rows={[
                  ['Runs on', selectedTask.harness],
                  ['Checked by', selectedTask.verifier],
                ]}
              />
              <SectionTitle>History</SectionTitle>
              <KeyValue
                rows={[
                  ['Created', formatUtcMinutes(selectedTask.created_at)],
                  ['Updated', formatUtcMinutes(selectedTask.updated_at)],
                  ['Status', selectedTask.status],
                ]}
              />
            </>
          ) : (
            <Empty title="No request selected" />
          )}
        </Details>
      </TabBody>
    </>
  );
}
