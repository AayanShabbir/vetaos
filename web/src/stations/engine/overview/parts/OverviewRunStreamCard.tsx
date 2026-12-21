import { LEDGER_UNAVAILABLE_LABEL } from '../../../../ledger/ledgerContract';
import { useLedger } from '../../../../ledger/ledgerStore';
import styles from '../EngineOverviewView.module.css';

function formatUtcStamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

function formatLedgerAge(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

export function OverviewRunStreamCard() {
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const loading = ledgerReadStatus === 'loading';
  const snapshot =
    !loading &&
    ledgerResult !== null &&
    (ledgerResult.state === 'live' || ledgerResult.state === 'cached')
      ? ledgerResult
      : null;
  const isSnapshot = snapshot !== null;
  const snapshotState = snapshot
    ? snapshot.state
    : loading
      ? 'loading'
      : ledgerReadStatus === 'denied'
        ? 'denied'
        : ledgerReadStatus === 'idle'
          ? 'idle'
          : 'unavailable';
  const runs = snapshot ? snapshot.runs : [];

  let badgeText = 'Unavailable';
  if (isSnapshot) badgeText = snapshotState === 'cached' ? 'Cached' : 'Live';
  else if (snapshotState === 'denied') badgeText = 'Denied';
  else if (snapshotState === 'loading') badgeText = 'Checking';
  else if (snapshotState === 'idle') badgeText = 'Unprobed';

  return (
    <section
      id="overview-run-stream"
      data-testid="engine-ledger-panel"
      data-ledger-state={snapshotState}
      className={`v4-bento-card v4-liquid-glass hv-glass-island ${styles.bentoCard} ${styles.runStreamCard}`}
      aria-label="Execution ledger"
    >
      <header className={styles.cardHead}>
        <h2 className={`panel-title ${styles.panelTitle}`}>Ledger</h2>
        <span className={`v4-badge is-neutral ${styles.badge} ${styles.badgeNeutral}`}>
          {badgeText}
        </span>
        <button
          type="button"
          data-testid="ledger-refresh"
          className={`v4-badge is-neutral ${styles.badge} ${styles.badgeNeutral}`}
          onClick={() => {
            void refreshLedger();
          }}
        >
          Refresh
        </button>
      </header>
      {snapshot ? (
        <>
          <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-as-of">
            {`As of ${formatUtcStamp(snapshot.fetched_at)} · ${snapshot.source} · ${formatLedgerAge(
              snapshot.fetched_at,
            )}`}
          </p>
          {runs.length === 0 ? (
            <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-state">
              No runs in ledger
            </p>
          ) : (
            <ul className={`bento-stream-list ${styles.bentoStreamList}`}>
              {runs.map((run) => (
                <li
                  key={run.run_id}
                  data-testid={`ledger-run-${run.run_id}`}
                  className={`dense-row overview-row ${styles.overviewRow} ${styles.streamRow}`}
                >
                  <span className={`dense-mono ${styles.denseMono}`}>
                    {formatUtcStamp(run.started_at)}
                  </span>
                  <span>{run.run_id}</span>
                  <span className={`queue-title ${styles.queueTitle}`}>{run.command_id}</span>
                  <span className={`dense-meta ${styles.denseMeta}`}>{run.state}</span>
                  <span className={`dense-meta ${styles.denseMeta}`}>{run.receipt_ref ?? '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : snapshotState === 'denied' ? (
        <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-state">
          Access denied · ledger hidden
        </p>
      ) : snapshotState === 'loading' ? (
        <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-state">
          Checking ledger…
        </p>
      ) : snapshotState === 'idle' ? (
        <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-state">
          Unprobed · no ledger read has run.
        </p>
      ) : (
        <p className={`dense-meta ${styles.denseMeta}`} data-testid="ledger-state">
          {LEDGER_UNAVAILABLE_LABEL}
        </p>
      )}
    </section>
  );
}
