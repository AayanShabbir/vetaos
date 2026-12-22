import { useRef, useState, type KeyboardEvent } from 'react';
import {
  LEDGER_UNAVAILABLE_LABEL,
  type LedgerRun,
} from '../../../ledger/ledgerContract';
import { useLedger } from '../../../ledger/ledgerStore';
import '../../../tokens/v4r4-dark.css';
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
  glyph: string;
  note: string;
  tone: 'live' | 'warn' | 'danger' | 'stale' | 'neutral';
}

function runStateView(run: LedgerRun): RunStateView {
  if (run.state === 'running') {
    return {
      word: 'Working',
      glyph: '●',
      note: 'In progress. Entry counts are not reported by the ledger.',
      tone: 'live',
    };
  }
  if (run.state === 'stopping') {
    return {
      word: 'Stopping',
      glyph: '●',
      note: 'Stop in progress. Waiting for the Engine to confirm.',
      tone: 'live',
    };
  }
  if (run.state === 'queued') {
    return { word: 'Queued', glyph: '○', note: 'Waiting to start.', tone: 'neutral' };
  }
  if (run.state === 'succeeded') {
    return run.receipt_ref
      ? { word: 'Receipt', glyph: '✓', note: `Receipt ${run.receipt_ref}`, tone: 'live' }
      : {
          word: 'Unconfirmed',
          glyph: '◐',
          note: 'No ledger receipt. Success is not confirmed.',
          tone: 'stale',
        };
  }
  if (run.state === 'failed') {
    return { word: 'Error', glyph: '▲', note: 'Run failed.', tone: 'danger' };
  }
  if (run.state === 'cancelled') {
    return run.ended_at
      ? {
          word: 'Stopped',
          glyph: '■',
          note: `Confirmed by Engine ledger at ${formatUtcMinutes(run.ended_at)}.`,
          tone: 'neutral',
        }
      : {
          word: 'Cancelled',
          glyph: '■',
          note: 'No end time recorded by the ledger.',
          tone: 'neutral',
        };
  }
  return {
    word: 'Unknown outcome',
    glyph: '?',
    note: 'The ledger does not report whether this run started.',
    tone: 'warn',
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

export function EngineApprovalView() {
  const { ledgerReadStatus, ledgerResult, refreshLedger, now, maxAgeMs } = useLedger();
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
  const selectedRun = runs.find((run) => run.run_id === selectedId) ?? runs[0] ?? null;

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

  return (
    <div className={styles.root} data-testid="g03-approval">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Engine · read-only ledger view</p>
          <h1 className={styles.title}>Run and approval</h1>
        </div>
        <span className={styles.chip} data-testid="g03-provenance" role="status" aria-live="polite">
          {provenance}
        </span>
      </header>

      <p className={styles.route}>Route Engine › Run and approval</p>

      <div className={styles.layout}>
        <section className={styles.timeline} aria-label="Run timeline">
          <header className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Run timeline</h2>
            <button
              type="button"
              className={styles.plainBtn}
              data-testid="g03-check-ledger"
              disabled={status === 'checking'}
              onClick={() => {
                void refreshLedger();
              }}
            >
              Check run ledger
            </button>
          </header>

          {status === 'denied' ? (
            <p className={styles.stateNote} data-testid="g03-state">
              Access denied · cache cleared. Nothing is shown from memory.
            </p>
          ) : status === 'unavailable' ? (
            <p className={styles.stateNote} data-testid="g03-state">
              {LEDGER_UNAVAILABLE_LABEL}
            </p>
          ) : status === 'checking' ? (
            <p className={styles.stateNote} data-testid="g03-state">
              Checking ledger…
            </p>
          ) : status === 'idle' ? (
            <p className={styles.stateNote} data-testid="g03-state">
              Unprobed · no ledger read has run.
            </p>
          ) : runs.length === 0 ? (
            <p className={styles.stateNote} data-testid="g03-state">
              No runs in ledger · First run · nothing has run yet.
            </p>
          ) : (
            <ul className={styles.rows}>
              {runs.map((run, index) => {
                const view = runStateView(run);
                const selected = selectedRun?.run_id === run.run_id;
                return (
                  <li key={run.run_id}>
                    <button
                      ref={(el) => {
                        rowRefs.current[run.run_id] = el;
                      }}
                      type="button"
                      className={`${styles.row} ${selected ? styles.rowSelected : ''}`}
                      data-testid={`g03-run-${run.run_id}`}
                      aria-current={selected ? 'true' : undefined}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setSelectedId(run.run_id)}
                      onKeyDown={(event) => onRowKeyDown(event, index)}
                    >
                      <span className={styles.rowTop}>
                        <span className={styles.runId}>{run.run_id}</span>
                        <span className={`${styles.stateWord} ${styles[view.tone]}`}>
                          <span aria-hidden="true">{view.glyph}</span> {view.word}
                        </span>
                      </span>
                      <span className={styles.rowMeta}>{run.command_id}</span>
                      <span className={styles.rowMeta}>{view.note}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selectedRun && selectedState && snapshot ? (
          <aside className={styles.detail} aria-label="Run detail" data-testid="g03-detail">
            <header className={styles.panelHead}>
              <h2 className={styles.panelTitle}>Review run</h2>
              <span className={`${styles.stateWord} ${styles[selectedState.tone]}`}>
                <span aria-hidden="true">{selectedState.glyph}</span> {selectedState.word}
              </span>
            </header>

            <dl className={styles.kv}>
              <div>
                <dt>Run</dt>
                <dd>{selectedRun.run_id}</dd>
              </div>
              <div>
                <dt>Command</dt>
                <dd>{selectedRun.command_id}</dd>
              </div>
              <div>
                <dt>Started</dt>
                <dd>{formatUtcMinutes(selectedRun.started_at)}</dd>
              </div>
              <div>
                <dt>Ended</dt>
                <dd>
                  {selectedRun.ended_at
                    ? formatUtcMinutes(selectedRun.ended_at)
                    : 'Not recorded'}
                </dd>
              </div>
              <div>
                <dt>Receipt</dt>
                <dd>{selectedRun.receipt_ref ?? 'None'}</dd>
              </div>
            </dl>

            {snapshot.state === 'cached' ? (
              <p className={styles.note}>
                {`Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
                  snapshot.fetched_at,
                )}. Recheck before approving.`}
              </p>
            ) : null}

            {notice ? (
              <p className={styles.notice} data-testid="g03-notice">
                {notice}
              </p>
            ) : null}

            <p className={styles.warning} data-testid="g03-warning">
              <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs cannot
              be replayed. A stop may leave partial results.
            </p>

            <p className={styles.note} data-testid="g03-binding">
              Content binding unavailable · no approval target is connected.
            </p>

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="g03-approve"
                disabled
                aria-describedby="g03-approve-reason"
              >
                Approve run
              </button>
              <span className={styles.reason} id="g03-approve-reason" data-testid="g03-approve-reason">
                Disabled · no approval transport connected.
              </span>

              <button
                type="button"
                className={styles.plainBtn}
                data-testid="g03-decline"
                disabled
                aria-describedby="g03-decline-reason"
              >
                Decline · keep draft
              </button>
              <span className={styles.reason} id="g03-decline-reason" data-testid="g03-decline-reason">
                Disabled · no approval draft to keep.
              </span>

              <button
                type="button"
                className={styles.plainBtn}
                data-testid="g03-stop"
                disabled
                aria-describedby="g03-stop-reason"
              >
                Stop request
              </button>
              <span className={styles.reason} id="g03-stop-reason" data-testid="g03-stop-reason">
                Stop unavailable · no stop transport connected.
              </span>
            </div>

            <p className={styles.note}>Read only · nothing submits.</p>
          </aside>
        ) : (
          <aside className={styles.detail} aria-label="Run detail">
            <h2 className={styles.panelTitle}>Approval</h2>
            <p className={styles.note}>
              {status === 'denied'
                ? 'Denied. No cached run or approval target is shown.'
                : status === 'unavailable'
                  ? 'Approval unavailable · Engine ledger could not be read.'
                  : status === 'checking'
                    ? 'Checking the ledger before showing any run.'
                    : status === 'idle'
                      ? 'Unprobed. Check the run ledger to read runs.'
                      : 'No run selected. First run has no approval target yet.'}
            </p>
          </aside>
        )}
      </div>

      <G12PhoneApprovalExample ledgerDenied={status === 'denied'} />
    </div>
  );
}
