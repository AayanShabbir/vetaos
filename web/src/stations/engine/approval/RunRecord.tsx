import { useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Verdict } from '../../../components/deck/Frame';
import { Btn, GateLadder, KeyValue, Meta, type Tone } from '../../../components/kit/kit';
import type { LedgerRun } from '../../../ledger/ledgerContract';
import { HoldButton } from './HoldButton';
import { barOf, lengthOf, MOST, scaleOf } from './runTime';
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

/** The runs of the ledger on one line of time. A run without an end runs off the edge, with an arrow. */
function RunTrace({ runs, chosen }: { runs: readonly LedgerRun[]; chosen: LedgerRun }) {
  const first = Math.max(0, Math.min(runs.indexOf(chosen) - MOST / 2, runs.length - MOST));
  const shown = runs.slice(first, first + MOST);
  const scale = scaleOf(shown);
  if (!scale) return null;
  return (
    <div className={styles.trace}>
      <div className={styles.axis} aria-hidden="true">
        <span />
        <div>
          <span>{`${formatClockMinutes(new Date(scale.from).toISOString())} UTC`}</span>
          <span style={{ marginRight: `${100 - scale.at(scale.last)}%` }}>{formatClockMinutes(new Date(scale.last).toISOString())}</span>
        </div>
        <span />
      </div>
      <ol className={styles.lanes} aria-label="Runs by time">
        {shown.map((run) => {
          const { start, end, open } = barOf(run, scale);
          return (
            <li key={run.run_id} data-here={run === chosen || undefined} data-tone={runTone(run)}>
              <span className={styles.run}>
                {run.run_id}
                <Meta>{`from ${formatClockMinutes(run.started_at)}`}</Meta>
              </span>
              <div className={styles.lane}>
                <i data-open={open || undefined} style={{ left: `${start}%`, right: `${100 - end}%` }} aria-hidden="true" />
                {/* The length stands on the side of the bar that has room. */}
                <span style={start > 50 ? { right: `${100 - start}%` } : { left: `${end}%` }}>{lengthOf(run)}</span>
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
      setStopStatus({ text: 'Nobody knows if the stop arrived. Check the run ledger before trying again.', tone: 'wait' });
    }
    setBusy(false);
  };
  const [asked, setAsked] = useState(false);
  const stopRun: NamedAction = {
    name: 'approval.stopRun',
    label: (id) => `Ask to cancel ${run.command_id}, only ${id || run.run_id}. It still needs your hold`,
    blocked: (id) => {
      if (id && id !== run.run_id) return `Open ${id} first`;
      return stopReason ?? (busy ? 'A stop request is on its way.' : null);
    },
    // The desktop app does not ask before this one, so the hold is its only confirm.
    run: () => setAsked(true),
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
      </Panel>
      <div className={view.side}>
        <Panel title="Stop" source={source} className={view.fit}>
          <HoldButton
            // Red is for a stop that can be pressed.
            variant={stopReason ? 'outline' : 'danger'}
            className={view.bigBtn}
            data-testid="g03-stop"
            disabled={busy || stopReason !== null}
            aria-describedby="g03-stop-reason"
            action={stopRun}
            arg={run.run_id}
            onHeld={() => {
              setAsked(false);
              void stop();
            }}
          >
            Stop this run
          </HoldButton>
          <Meta>
            <span id="g03-stop-reason" data-testid="g03-stop-reason">
              {stopReason ??
                `${asked ? 'Keep it pressed until the bar is full.' : 'Hold for 0.8 s.'} It asks the Engine to cancel ${run.command_id}: this run only, no other. The ledger confirms the result.`}
            </span>
          </Meta>
          {stopStatus ? (
            <p role="status" data-testid="g03-stop-result" data-tone={stopStatus.tone} className={view.result}>
              {stopStatus.text}
            </p>
          ) : null}
          <Btn className={view.bigBtn} data-testid="g03-approve" disabled aria-describedby="g03-approve-reason">
            Approve
          </Btn>
          <Meta>
            <span id="g03-approve-reason" data-testid="g03-approve-reason">
              Runs are read-only ledger records here. Approve a queued request instead.
            </span>
          </Meta>
        </Panel>
        <Panel title="Record" source={source} className={view.fit}>
          <KeyValue
            rows={[
              ['Run', run.run_id],
              ['Command', run.command_id],
              ['Length', lengthOf(run)],
            ]}
          />
          <h3>History</h3>
          <GateLadder label="Run history" steps={runSteps(run, state)} />
          <Meta>
            <span data-testid="g03-evidence">
              Not in the ledger: harness, machine, files, checks and verdict.
            </span>
          </Meta>
        </Panel>
      </div>
    </>
  );
}
