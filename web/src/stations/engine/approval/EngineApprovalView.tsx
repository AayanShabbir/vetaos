import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Btn,
  Empty,
  GateLadder,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  Segments,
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
import type { CheckState, Pull } from '../github/githubContract';
import { useGitHub } from '../github/useGitHub';
import { StripGraph } from '../shared/FlowGraph';
import { useWide } from '../shared/useWide';
import { DiffView } from './DiffView';
import { EXAMPLE_PATCHES } from './examplePatch';
import { AskPane, RequestPane, RequestQueue, useRequests } from './Requests';
import styles from './EngineApprovalView.module.css';

type Status = 'live' | 'cached' | 'denied' | 'unavailable' | 'checking' | 'idle';
type ProofTab = 'engineer' | 'verifier';
type Choice = 'approved' | 'held';

const CHOICE_PREFIX = 'vetaos.approval.choice.';

const TONE_CLASS: Record<Tone, string | undefined> = {
  ok: styles.toneOk,
  wait: styles.toneWait,
  fail: styles.toneFail,
  idle: styles.toneIdle,
};

const OUT_CLASS: Record<Tone, string | undefined> = {
  ok: styles.outOk,
  wait: styles.outWait,
  fail: styles.outFail,
  idle: styles.outIdle,
};

type EngineBridge = { cancel?: (commandId: string) => Promise<unknown> };

function desktopEngineBridge(): EngineBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { vetaosDesktop?: { engine?: EngineBridge } }).vetaosDesktop;
  return bridge?.engine ?? null;
}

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

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Links a queued task to the pull request that carries its code, when words overlap. */
function linkedPullOf(task: SavantTask, pulls: readonly Pull[]): Pull | undefined {
  const core = words(task.title.replace(/^[a-z]+\s*:\s*/i, ''));
  if (core.length === 0) return undefined;
  return pulls.find((pull) => {
    const branch = words(pull.branch.split('/').pop() ?? '');
    if (core.every((word) => branch.includes(word))) return true;
    const hay = new Set([...words(pull.title), ...branch]);
    return core.every((word) => hay.has(word));
  });
}

function recordChoice(taskId: string, decision: Choice, sent: string) {
  try {
    window.localStorage?.setItem(
      `${CHOICE_PREFIX}${taskId}`,
      JSON.stringify({ decision, at: new Date().toISOString(), sent, example: true }),
    );
  } catch {
    // Storage can be unavailable; the visible choice still reports the result truthfully.
  }
}

/** Workspace tasks in the graph's shape: real statuses and dependencies only. */
function sitsTasks(tasks: readonly SavantTask[]) {
  return tasks.map((task) => ({
    id: task.task_id,
    title: task.title,
    // Lanes by role, read from the "Engineer: …" title the same way Pipelines names its columns.
    role: task.title.includes(':') ? task.title.split(':')[0]! : 'Task',
    status: mapTaskStage(task.status) === 'done' ? 'complete' : task.gateState === AWAITING ? 'approval' : task.status,
    harness: task.harness,
    dependsOn: task.depends_on,
  }));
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
      state:
        run.state === 'failed' ? 'fail' : run.state === 'running' || run.state === 'stopping' ? 'now' : 'done',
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

const AWAITING = 'AWAITING APPROVAL';

function gateView(gate: string): { word: string; tone: Tone } {
  if (gate === 'VERIFIED') return { word: 'Verified', tone: 'ok' };
  if (gate === AWAITING) return { word: 'Awaiting', tone: 'wait' };
  if (gate === 'BLOCKED') return { word: 'Blocked', tone: 'fail' };
  return { word: 'Unverified', tone: 'idle' };
}

const CHECK_TONE: Record<CheckState, Tone> = {
  pass: 'ok',
  fail: 'fail',
  running: 'wait',
  skipped: 'idle',
};

function stopResultText(result: unknown): { text: string; tone: Tone } {
  const state =
    typeof result === 'object' && result !== null ? (result as { state?: unknown }).state : undefined;
  if (state === 'accepted') {
    return { text: 'Stop request accepted. A stop is confirmed only by the Engine ledger.', tone: 'ok' };
  }
  if (state === 'declined') return { text: 'Stop declined by the Engine.', tone: 'wait' };
  if (state === 'indeterminate') {
    return { text: 'Stop outcome unknown. Check the run ledger before trying again.', tone: 'wait' };
  }
  if (state === 'unavailable') {
    return { text: 'Stop unavailable · the Engine could not be reached.', tone: 'fail' };
  }
  return { text: 'Stop was not accepted. Check the run ledger before trying again.', tone: 'fail' };
}

function RunDecision({
  run,
  snapshot,
  nowMs,
  engineCancel,
  wide,
}: {
  run: LedgerRun;
  snapshot: { state: 'live' | 'cached'; fetched_at: string };
  nowMs: number;
  engineCancel: ((commandId: string) => Promise<unknown>) | null;
  wide: boolean;
}) {
  const view = runStateView(run);
  const notice = runNotice(run);
  const [busy, setBusy] = useState(false);
  const [stopStatus, setStopStatus] = useState<{ text: string; tone: Tone } | null>(null);
  const canStopState = run.state === 'running' || run.state === 'queued';
  const stopReason = !engineCancel
    ? 'Stop unavailable · no stop transport connected.'
    : !canStopState
      ? 'Stop unavailable · this run is not running.'
      : snapshot.state !== 'live'
        ? 'Stop unavailable · recheck the run ledger first.'
        : null;

  const stop = async () => {
    if (!engineCancel || stopReason) return;
    setBusy(true);
    setStopStatus(null);
    try {
      const result = await engineCancel(run.command_id);
      setStopStatus(stopResultText(result));
    } catch {
      setStopStatus({ text: 'Stop failed. Check the run ledger before trying again.', tone: 'fail' });
    }
    setBusy(false);
  };

  return (
    <Panel
      data-testid="g03-detail"
      aria-label="Run record"
      className={styles.pane}
      bodyClassName={styles.decisionBody}
    >
      <header className={styles.cardHead}>
        <div>
          <h2 className={styles.cardTitle}>{run.run_id}</h2>
          <Meta>{`${run.command_id} · Harness and machine not recorded by the ledger`}</Meta>
        </div>
        <StateChip tone={view.tone}>{view.word}</StateChip>
      </header>
      <section className={styles.section} aria-label="Ledger record">
        <SectionTitle>Run record</SectionTitle>
        {notice ? <p data-testid="g03-notice">{notice}</p> : null}
        {snapshot.state === 'cached' ? (
          <p>
            {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
              snapshot.fetched_at,
            )}. Recheck before approving.`}
          </p>
        ) : null}
        <Meta>This is a ledger record. Approve a queued request on the left instead.</Meta>
      </section>
      <section className={styles.section} aria-label="Risk and history">
        <SectionTitle>History</SectionTitle>
        <GateLadder label="Run history" steps={runSteps(run, view)} />
        <KeyValue
          rows={[
            ['Started', formatUtcMinutes(run.started_at)],
            ['Ended', run.ended_at ? formatUtcMinutes(run.ended_at) : 'Not recorded'],
            ['Receipt', run.receipt_ref ?? 'None'],
          ]}
        />
      </section>
      <div className={styles.stopRow}>
        <Btn
          variant="danger"
          data-testid="g03-stop"
          disabled={busy || stopReason !== null}
          aria-describedby="g03-stop-reason"
          onClick={() => {
            void stop();
          }}
        >
          Stop request
        </Btn>
        <Meta>
          <span id="g03-stop-reason" data-testid="g03-stop-reason">
            {stopReason ??
              'Stop asks the Engine to cancel this command. The ledger confirms the result.'}
          </span>
        </Meta>
      </div>
      {stopStatus ? (
        <p role="status" data-testid="g03-stop-result" className={TONE_CLASS[stopStatus.tone]}>
          {stopStatus.text}
        </p>
      ) : null}
      {wide ? (
        <section className={styles.section} aria-label="Evidence" data-testid="g03-evidence">
          <SectionTitle>Evidence</SectionTitle>
          <Empty title="No request evidence">
            <p>Run records have no files, checks or verdict.</p>
          </Empty>
        </section>
      ) : null}
      <div className={styles.decisionActions}>
        <Btn
          className={styles.bigBtn}
          variant="chosen"
          data-testid="g03-approve"
          disabled
          aria-describedby="g03-approve-reason"
        >
          Approve
        </Btn>
      </div>
      <Meta>
        <span id="g03-approve-reason" data-testid="g03-approve-reason">
          Runs are read-only ledger records here. Approve a queued request instead.
        </span>
      </Meta>
    </Panel>
  );
}

type ApproveBridge = {
  approve: (target: {
    repo: string;
    number: number;
    headSha: string;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
};

function EvidenceSections({
  task,
  tasks,
  pull,
  sample,
}: {
  task: SavantTask;
  tasks: readonly SavantTask[];
  pull: Pull | undefined;
  /** The pull request is the marked sample, not one read from GitHub. */
  sample: boolean;
}) {
  const view = gateView(task.gateState);
  const after = tasks.filter((t) => t.depends_on.includes(task.task_id));
  const checks = pull?.checks ?? [];
  const files = pull?.files ?? [];
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  const verdict = (() => {
    const failing = checks.filter((c) => c.state === 'fail').length;
    const running = checks.filter((c) => c.state === 'running').length;
    if (view.word === 'Verified') return `${task.verifier} marked this gate verified.`;
    if (view.word === 'Blocked') return `${task.verifier} blocked this gate.`;
    if (!pull) return `${task.verifier} has not recorded a verdict in this sample.`;
    if (failing) return `${task.verifier} has ${failing} failing check on pull request #${pull.number}.`;
    if (running) return `${task.verifier} is waiting on ${running} running check before signoff.`;
    return `${task.verifier} has recorded no signoff on pull request #${pull.number}.`;
  })();

  return (
    <>
      <section className={`${styles.section} ${styles.changes}`} aria-label="Files changed">
        <SectionTitle>Files changed</SectionTitle>
        {pull ? (
          <>
            <Meta>{`#${pull.number} ${pull.title} · ${pull.branch} → ${pull.base}`}</Meta>
            <Meta>{`${files.length} files · +${additions} added · −${deletions} removed`}</Meta>
            {sample ? (
              <>
                <Meta>Example diff: a few made-up lines of each file.</Meta>
                <DiffView
                  key={pull.number}
                  label={`Files changed in #${pull.number}`}
                  files={files.map((file) => ({ ...file, lines: EXAMPLE_PATCHES[file.path]?.split('\n') ?? null }))}
                />
              </>
            ) : (
              <>
                <ul className={styles.files} aria-label={`Files changed in #${pull.number}`}>
                  {files.map((file) => (
                    <li key={file.path} className={styles.file}>
                      <span className={styles.filePath}>{file.path}</span>
                      <span className={styles.add}>+{file.additions}</span>
                      <span className={styles.del}>−{file.deletions}</span>
                    </li>
                  ))}
                </ul>
                <Meta>GitHub gives only file counts here. Open the pull request for the code.</Meta>
              </>
            )}
          </>
        ) : (
          <p>No files are attached to this sample request.</p>
        )}
      </section>

      <section className={styles.section} aria-label="Checks">
        <SectionTitle>Checks</SectionTitle>
        {checks.length ? (
          <ul className={styles.checks} aria-label="Checks">
            {checks.map((check) => (
              <li key={check.name} className={styles.check}>
                <span>{check.name}</span>
                <StateChip tone={CHECK_TONE[check.state]} boxed>
                  {check.state}
                </StateChip>
              </li>
            ))}
          </ul>
        ) : (
          <p>No check list in this sample.</p>
        )}
      </section>

      <section className={styles.section} aria-label="Verifier verdict">
        <SectionTitle>Verifier verdict</SectionTitle>
        <div>
          <StateChip tone={view.tone}>{`${task.verifier} · ${view.word}`}</StateChip>
        </div>
        <p>{verdict}</p>
      </section>

      <section className={styles.section} aria-label="What approving unlocks">
        <SectionTitle>What approving unlocks</SectionTitle>
        {after.length ? (
          <ul className={styles.unlocks}>
            {after.map((next) => (
              <li key={next.task_id}>
                {next.title} · {next.harness}
              </li>
            ))}
          </ul>
        ) : (
          <p>Nothing in this pipeline waits on this gate.</p>
        )}
      </section>
    </>
  );
}

function TaskDecision({
  task,
  tasks,
  pull,
  githubBridge,
  snapshot,
  nowMs,
  wide,
  onPick,
  sample,
}: {
  task: SavantTask;
  tasks: readonly SavantTask[];
  pull: Pull | undefined;
  sample: boolean;
  githubBridge: ApproveBridge | null;
  snapshot: { state: 'live' | 'cached'; fetched_at: string } | null;
  nowMs: number;
  wide: boolean;
  onPick: (id: string) => void;
}) {
  const view = gateView(task.gateState);
  const machine = machineOf(task.harness);
  const live = snapshot?.state === 'live';
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; tone: Tone } | null>(null);
  const reasonId = 'g03-approve-reason';

  const approve = async () => {
    if (!live) return;
    setBusy(true);
    setResult(null);
    if (githubBridge && pull) {
      try {
        const answer = await githubBridge.approve({
          repo: pull.repo,
          number: pull.number,
          headSha: pull.headSha,
        });
        if (answer.ok) {
          recordChoice(task.task_id, 'approved', `github:${pull.repo}#${pull.number}`);
          setResult({ text: `Sent to GitHub · approval of #${pull.number} accepted.`, tone: 'ok' });
        } else {
          setResult({ text: `GitHub refused. ${answer.reason}`, tone: 'fail' });
        }
      } catch {
        setResult({
          text: 'GitHub did not answer. Check the pull request before trying again.',
          tone: 'fail',
        });
      }
    } else if (githubBridge && !pull) {
      recordChoice(task.task_id, 'approved', 'local');
      setResult({
        text: 'No linked pull request or Engine command for this request. Choice recorded locally; nothing was sent.',
        tone: 'wait',
      });
    } else {
      recordChoice(task.task_id, 'approved', 'local');
      setResult({ text: 'Example choice recorded locally · Approve. Nothing was sent.', tone: 'ok' });
    }
    setBusy(false);
  };

  const hold = () => {
    recordChoice(task.task_id, 'held', 'local');
    setResult({
      text: githubBridge
        ? 'Held locally. Nothing was sent to GitHub or the Engine.'
        : 'Example choice recorded locally · Hold. Nothing was sent.',
      tone: 'idle',
    });
  };

  return (
    <Panel
      data-testid="g03-detail"
      aria-label="Request decision"
      className={[styles.pane, sample && pull ? styles.full : ''].join(' ')}
      bodyClassName={styles.decisionBody}
    >
      <header className={styles.cardHead}>
        <div>
          <h2 className={styles.cardTitle}>{task.title}</h2>
          <Meta>{`${task.harness} on ${machine} · ${task.priority} · ${task.elapsed} of ${task.budget} · ${task.task_id}`}</Meta>
        </div>
        <StateChip tone={view.tone}>{view.word}</StateChip>
      </header>

      <section className={styles.section} aria-label="What this is">
        <SectionTitle>What this is</SectionTitle>
        <p>
          A pipeline gate for <strong>{task.title}</strong>. Approving marks the gate approved so work
          that depends on it can start.
        </p>
      </section>

      {wide ? (
        <>
          <section
            className={`${styles.section} ${styles.sits}`}
            aria-label="Where this sits"
            data-testid="g03-where"
          >
            <SectionTitle>Where this sits</SectionTitle>
            <StripGraph tasks={sitsTasks(tasks)} selectedId={task.task_id} onPick={onPick} />
          </section>
          <section className={`${styles.section} ${styles.evidence}`} aria-label="Evidence" data-testid="g03-evidence">
            <SectionTitle>Evidence</SectionTitle>
            <div className={styles.evidenceGrid}>
              <EvidenceSections task={task} tasks={tasks} pull={pull} sample={sample} />
            </div>
          </section>
        </>
      ) : (
        <EvidenceSections task={task} tasks={tasks} pull={pull} sample={sample} />
      )}

      <p className={styles.warning} data-testid="g03-warning">
        <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs cannot be
        replayed. A stop may leave partial results.
      </p>

      {snapshot && !live ? (
        <Meta>
          <span id={reasonId} data-testid="g03-approve-reason">
            {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
              snapshot.fetched_at,
            )}. Recheck before approving.`}
          </span>
        </Meta>
      ) : null}

      <div className={styles.decisions}>
        {snapshot ? (
          <>
            <div className={styles.decisionActions}>
              <Btn
                className={styles.bigBtn}
                variant="chosen"
                data-testid="g03-approve"
                disabled={busy || !live}
                aria-describedby={live ? undefined : reasonId}
                onClick={() => {
                  void approve();
                }}
              >
                Approve
              </Btn>
              <Btn
                className={styles.bigBtn}
                data-testid="g03-hold"
                disabled={busy || !live}
                aria-describedby={live ? undefined : reasonId}
                onClick={hold}
              >
                Hold
              </Btn>
            </div>
            {result ? (
              <p className={TONE_CLASS[result.tone]} role="status" data-testid="g03-choice-result">
                {result.text}
              </p>
            ) : (
              <Meta>
                Approve sends a linked pull request approval to GitHub when the desktop bridge is present.
                Without it, the choice is recorded locally as an example and nothing is sent.
              </Meta>
            )}
          </>
        ) : (
          <Meta>Approve and Hold work in the desktop app, once it reads the run record.</Meta>
        )}
      </div>
    </Panel>
  );
}

function parseStep(line: string): { time: string; tag: string; text: string } {
  const match = /^(\d{2}:\d{2}:\d{2})\s+\[([^\]]+)\]\s*(.*)$/.exec(line);
  if (match) return { time: match[1]!, tag: match[2]!, text: match[3]! };
  return { time: '', tag: 'step', text: line };
}

function ProofLog({
  kind,
  engineerLines,
  verifierLines,
  follow,
  taskId,
  wide,
}: {
  kind: ProofTab;
  engineerLines: ReturnType<typeof parseStep>[];
  verifierLines: readonly { cmd: string; out: string; tone: Tone }[];
  follow: boolean;
  taskId: string | undefined;
  wide: boolean;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (follow && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [follow, kind, taskId]);

  return (
    <div
      ref={logRef}
      className={styles.termLog}
      data-testid={wide ? `proof-log-${kind}` : 'proof-log'}
      data-follow={follow}
      role="log"
      aria-label={kind === 'engineer' ? 'Engineer example output' : 'Verifier example output'}
    >
      <p className={styles.termBanner}>
        Example output · not a live terminal
        {kind === 'engineer' ? ' · sample step log' : ' · sample checks and verdict'}
      </p>
      {kind === 'engineer' ? (
        engineerLines.length ? (
          engineerLines.map((line, index) => (
            <div key={`${line.time}-${index}`}>
              <div className={styles.termLine}>
                {line.time ? <span className={styles.termTime}>{line.time}</span> : null}
                <span className={styles.termPrompt}>$</span>
                <span>{line.tag}</span>
              </div>
              <div className={styles.termOut}>
                <span aria-hidden="true">›</span> {line.text}
              </div>
            </div>
          ))
        ) : (
          <p className={styles.termOut}>No steps recorded in this sample.</p>
        )
      ) : (
        verifierLines.map((line, index) => (
          <div key={`${line.cmd}-${index}`}>
            <div className={styles.termLine}>
              <span className={styles.termPrompt}>$</span>
              <span>{line.cmd}</span>
            </div>
            <div className={[styles.termOut, OUT_CLASS[line.tone]].join(' ')}>
              <span aria-hidden="true">›</span> {line.out}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function ProofPane({
  task,
  pull,
  wide,
}: {
  task: SavantTask | null;
  pull: Pull | undefined;
  wide: boolean;
}) {
  const [tab, setTab] = useState<ProofTab>('engineer');
  const [follow, setFollow] = useState(true);

  const engineerLines = (task?.stepLog ?? []).map(parseStep);
  const verifierLines = pull
    ? [
        ...pull.checks.map((check) => ({
          cmd: `check ${check.name}`,
          out: check.state,
          tone: CHECK_TONE[check.state],
        })),
        {
          cmd: 'verdict',
          out: `${task?.verifier ?? 'Verifier'} · ${task?.gateState ?? 'No verdict'}`,
          tone: gateView(task?.gateState ?? '').tone,
        },
      ]
    : [
        {
          cmd: 'verdict',
          out: `${task?.verifier ?? 'Verifier'} · ${task?.gateState ?? 'No verdict'}`,
          tone: gateView(task?.gateState ?? '').tone,
        },
        { cmd: 'checks', out: 'No check list in this sample', tone: 'idle' as Tone },
      ];

  const log = (kind: ProofTab) => (
    <ProofLog
      key={kind}
      kind={kind}
      engineerLines={engineerLines}
      verifierLines={verifierLines}
      follow={follow}
      taskId={task?.task_id}
      wide={wide}
    />
  );

  return (
    <Panel
      data-testid="proof-pane"
      aria-label="Proof log"
      title="Proof"
      meta={`Example output · ${task ? task.title : 'sample log'}`}
      className={[styles.pane, styles.proof].join(' ')}
      bodyClassName={styles.proofBody}
      actions={
        <Btn
          data-testid="proof-follow"
          aria-pressed={follow}
          variant={follow ? 'chosen' : 'outline'}
          onClick={() => setFollow((value) => !value)}
        >
          Follow tail
        </Btn>
      }
    >
      {wide ? (
        <>
          <SectionTitle>Engineer</SectionTitle>
          {log('engineer')}
          <SectionTitle>Verifier</SectionTitle>
          {log('verifier')}
        </>
      ) : (
        <>
          <Segments<ProofTab>
            ariaLabel="Proof log tab"
            kind="tab"
            value={tab}
            onSelect={setTab}
            options={[
              { value: 'engineer', label: 'Engineer', testId: 'proof-tab-engineer' },
              { value: 'verifier', label: 'Verifier', testId: 'proof-tab-verifier' },
            ]}
          />
          {log(tab)}
        </>
      )}
    </Panel>
  );
}

export function EngineApprovalView() {
  const wide = useWide();
  const { ledgerReadStatus, ledgerResult, refreshLedger, now, maxAgeMs } = useLedger();
  const { allWorkspaceTasks, activeWorkspace } = useEngine();
  const github = useGitHub();
  const requests = useRequests();
  const [selected, setSelected] = useState<{ kind: 'task' | 'run' | 'request' | 'ask'; id: string } | null>(null);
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
  const engineCancel = desktopEngineBridge()?.cancel ?? null;
  const proofTask = effectiveTask ?? waiting[0] ?? null;
  const proofPull = proofTask ? linkedPullOf(proofTask, github.pulls) : undefined;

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
    setSelected({ kind: 'run', id: runId });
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

  const requesting = selected?.kind === 'request' || selected?.kind === 'ask';
  const taskPull = effectiveTask ? linkedPullOf(effectiveTask, github.pulls) : undefined;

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
            detail:
              'Queue, files, checks and proof logs are samples. Approve uses the linked GitHub pull request when the desktop bridge is present; otherwise the choice is recorded locally.',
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
      <TabBody
        data-testid="g03-approval"
        className={[styles.bodyLayout, selected?.kind === 'request' ? styles.requesting : ''].join(' ')}
      >
        <Panel aria-label="Queue" title="Queue" className={styles.pane}>
          <RequestQueue
            requests={requests}
            selectedId={selected?.kind === 'request' ? selected.id : null}
            onPick={(id) => setSelected({ kind: 'request', id })}
            onAsk={() => setSelected({ kind: 'ask', id: '' })}
          />

          <section className={styles.section} aria-label="Waiting for a decision">
            <SectionTitle>Waiting for a decision</SectionTitle>
            <RowList>
              {waiting.map((task) => {
                const isSelected = effectiveTask?.task_id === task.task_id;
                return (
                  <li key={task.task_id}>
                    <Row
                      title={task.title}
                      meta={`${task.harness} on ${machineOf(task.harness)} · checked by ${task.verifier}`}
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

          <section className={styles.timeline} aria-label="Run timeline">
            <SectionTitle>Run history</SectionTitle>
            <span
              className={styles.provenance}
              data-testid="g03-provenance"
              role="status"
              aria-live="polite"
            >
              {provenance}
            </span>
            {ledgerState ? (
              <Empty title="Run ledger" data-testid="g03-state">
                <p>{ledgerState}</p>
              </Empty>
            ) : (
              <RowList>
                {runs.map((run, index) => {
                  const view = runStateView(run);
                  const isSelected = effectiveRun?.run_id === run.run_id;
                  return (
                    <li key={run.run_id}>
                      <Row
                        ref={(el: HTMLButtonElement | null) => {
                          rowRefs.current[run.run_id] = el;
                        }}
                        title={run.run_id}
                        trailing={<StateChip tone={view.tone}>{view.word}</StateChip>}
                        meta={`${run.command_id} · ${view.note}`}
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
            )}
          </section>
        </Panel>

        {selected?.kind === 'ask' ? (
          <AskPane requests={requests} onCreated={(id) => setSelected({ kind: 'request', id })} />
        ) : selected?.kind === 'request' ? (
          <RequestPane key={selected.id} requests={requests} requestId={selected.id} />
        ) : null}
        {requesting ? null : (
          <>
          {effectiveTask ? (
            <TaskDecision
              key={effectiveTask.task_id}
              task={effectiveTask}
              tasks={allWorkspaceTasks}
              pull={taskPull}
              sample={github.source === 'sample'}
              githubBridge={github.bridge}
              snapshot={snapshot}
              nowMs={nowMs}
              wide={wide}
              onPick={(id) => setSelected({ kind: 'task', id })}
            />
          ) : effectiveRun && snapshot ? (
            <RunDecision
              key={effectiveRun.run_id}
              run={effectiveRun}
              snapshot={snapshot}
              nowMs={nowMs}
              engineCancel={engineCancel}
              wide={wide}
            />
          ) : (
            <Panel
              aria-label="Request decision"
              className={styles.pane}
              bodyClassName={styles.cardEmpty}
              data-testid="g03-detail"
            >
              <Empty title={status === 'denied' ? 'Denied' : 'No request'}>
                <p>{approvalState}</p>
              </Empty>
              {wide ? (
                <section className={styles.section} aria-label="Evidence" data-testid="g03-evidence">
                  <SectionTitle>Evidence</SectionTitle>
                  <Empty title="No request evidence">
                    <p>Run records have no files, checks or verdict.</p>
                  </Empty>
                </section>
              ) : null}
            </Panel>
          )}

          <ProofPane task={proofTask} pull={proofPull} wide={wide} />
          </>
        )}
      </TabBody>
    </>
  );
}
