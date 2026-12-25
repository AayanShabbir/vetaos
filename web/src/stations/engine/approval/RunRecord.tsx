import { useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Verdict } from '../../../components/deck/Frame';
import { Btn, GateLadder, KeyValue, Meta, type Tone } from '../../../components/kit/kit';
import type { LedgerRun } from '../../../ledger/ledgerContract';
import { runNotice, runStateView, runSteps, runTone } from './runState';
import { useNamedActions } from './useNamedActions';
import { formatAge, formatClockMinutes, formatUtcMinutes } from './when';
import styles from './RunRecord.module.css';
import view from './EngineApprovalView.module.css';

export type EngineCancel = (commandId: string) => Promise<unknown>;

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

const MOST = 24;

/** The runs of the ledger on one line of time. A run without an end runs off the edge, with an arrow. */
function RunTrace({ runs, chosen }: { runs: readonly LedgerRun[]; chosen: LedgerRun }) {
  const at = Math.max(0, Math.min(runs.indexOf(chosen) - MOST / 2, runs.length - MOST));
  const shown = runs.slice(at, at + MOST);
  const starts = shown.map((run) => Date.parse(run.started_at));
  const ends = shown.map((run) => (run.ended_at ? Date.parse(run.ended_at) : NaN));
  const from = Math.min(...starts);
  const last = Math.max(...starts, ...ends.filter(Number.isFinite));
  // A little room after the last known moment, where the open runs go on.
  const to = last + Math.max(1000, (last - from) * 0.12);
  const place = (ms: number) => ((ms - from) / (to - from)) * 100;
  return (
    <div className={styles.trace}>
      <div className={styles.axis} aria-hidden="true">
        <span />
        <div>
          <span>{`${formatClockMinutes(new Date(from).toISOString())} UTC`}</span>
          <span>{formatClockMinutes(new Date(last).toISOString())}</span>
        </div>
        <span />
      </div>
      <ol className={styles.lanes} aria-label="Runs by time">
        {shown.map((run, index) => {
          const end = ends[index]!;
          const open = !Number.isFinite(end);
          return (
            <li key={run.run_id} data-here={run === chosen || undefined} data-tone={runTone(run)}>
              <span className={styles.run}>{run.run_id}</span>
              <div className={styles.lane} aria-hidden="true">
                <i
                  data-open={open || undefined}
                  style={{ left: `${place(starts[index]!)}%`, right: open ? 0 : `${100 - place(end)}%` }}
                />
              </div>
              <Verdict signal={{ tone: runTone(run), word: runStateView(run).word }} />
            </li>
          );
        })}
      </ol>
      {shown.length < runs.length ? <Meta>{`${shown.length} of ${runs.length} runs drawn.`}</Meta> : null}
    </div>
  );
}

/** One record of the ledger: what is known about the run, and the way to stop it. */
export function RunRecord({
  run,
  runs,
  snapshot,
  source,
  nowMs,
  engineCancel,
}: {
  run: LedgerRun;
  runs: readonly LedgerRun[];
  snapshot: { state: 'live' | 'cached'; fetched_at: string };
  source: Source;
  nowMs: number;
  engineCancel: EngineCancel | null;
}) {
  const state = runStateView(run);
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
      setStopStatus(stopResultText(await engineCancel(run.command_id)));
    } catch {
      setStopStatus({ text: 'Stop failed. Check the run ledger before trying again.', tone: 'fail' });
    }
    setBusy(false);
  };
  const stopRun: NamedAction = {
    name: 'approval.stopRun',
    label: (id) => `Ask the Engine to stop ${id || run.run_id}`,
    blocked: (id) => {
      if (id && id !== run.run_id) return `Open ${id} first`;
      return stopReason ?? (busy ? 'A stop request is on its way.' : null);
    },
    run: () => void stop(),
  };
  useNamedActions([stopRun]);

  return (
    <>
      <Panel hero title="Run record" source={source} data-testid="g03-detail" className={view.hero}>
        <header className={view.answer} data-tone={runTone(run)}>
          <div>
            <span className={view.question}>What happened with this run?</span>
            <h2 className={view.verdict}>{state.word}</h2>
            <p data-testid="g03-notice">{runNotice(run)}</p>
          </div>
        </header>
        {snapshot.state === 'cached' ? (
          <p className={view.stale}>
            {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
              snapshot.fetched_at,
            )}. Recheck before approving.`}
          </p>
        ) : null}
        <RunTrace runs={runs} chosen={run} />
        <section className={styles.facts} aria-label="Risk and history">
          <h3>History</h3>
          <GateLadder label="Run history" steps={runSteps(run, state)} />
        </section>
      </Panel>
      <div className={view.side}>
        <Panel title="Record" source={source} className={view.fit}>
          <KeyValue
            rows={[
              ['Run', run.run_id],
              ['Command', run.command_id],
              ['Started', formatUtcMinutes(run.started_at)],
              ['Ended', run.ended_at ? formatUtcMinutes(run.ended_at) : 'Not recorded'],
              ['Receipt', run.receipt_ref ?? 'None'],
            ]}
          />
          <Meta>Harness and machine not recorded by the ledger.</Meta>
        </Panel>
        <Panel title="Stop" source={source} className={view.fit}>
          <Btn
            variant="danger"
            className={view.bigBtn}
            data-testid="g03-stop"
            disabled={busy || stopReason !== null}
            aria-describedby="g03-stop-reason"
            action={stopRun}
            arg={run.run_id}
          >
            Stop request
          </Btn>
          <Meta>
            <span id="g03-stop-reason" data-testid="g03-stop-reason">
              {stopReason ?? 'Stop asks the Engine to cancel this command. The ledger confirms the result.'}
            </span>
          </Meta>
          {stopStatus ? (
            <p role="status" data-testid="g03-stop-result" data-tone={stopStatus.tone} className={view.result}>
              {stopStatus.text}
            </p>
          ) : null}
        </Panel>
        <Panel title="Approve" source={source} className={view.fit}>
          <Btn className={view.bigBtn} data-testid="g03-approve" disabled aria-describedby="g03-approve-reason">
            Approve
          </Btn>
          <Meta>
            <span id="g03-approve-reason" data-testid="g03-approve-reason">
              Runs are read-only ledger records here. Approve a queued request instead.
            </span>
          </Meta>
        </Panel>
        <Panel
          title="Evidence"
          data-testid="g03-evidence"
          className={view.fit}
          source={{ state: 'unknown', asOf: null, reason: 'Run records have no files, checks or verdict.' }}
        />
      </div>
    </>
  );
}
