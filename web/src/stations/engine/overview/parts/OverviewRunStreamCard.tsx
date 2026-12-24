import { Btn, DataTable, Empty, Meta, Panel } from '../../../../components/kit/kit';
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

  const emptyLine =
    snapshotState === 'denied'
      ? 'Access denied · ledger hidden'
      : snapshotState === 'loading'
        ? 'Checking ledger…'
        : snapshotState === 'idle'
          ? 'Unprobed · no ledger read has run.'
          : LEDGER_UNAVAILABLE_LABEL;

  return (
    <Panel
      id="overview-run-stream"
      data-testid="engine-ledger-panel"
      data-ledger-state={snapshotState}
      className={styles.ledger}
      aria-label="Execution ledger"
      title="Ledger"
      actions={
        <>
          <Meta className={styles.push}>{badgeText}</Meta>
          <Btn
            data-testid="ledger-refresh"
            onClick={() => {
              void refreshLedger();
            }}
          >
            Refresh
          </Btn>
        </>
      }
    >
      {snapshot ? (
        <>
          <Meta>
            <span data-testid="ledger-as-of">
              {`As of ${formatUtcStamp(snapshot.fetched_at)} · ${snapshot.source} · ${formatLedgerAge(
                snapshot.fetched_at,
              )}`}
            </span>
          </Meta>
          {runs.length === 0 ? (
            <Empty title="No runs shown">
              <span data-testid="ledger-state">No runs in ledger</span>
            </Empty>
          ) : (
            <div className={styles.clipSecond}>
              <DataTable
                label="Ledger runs"
                rows={runs}
                rowKey={(run) => run.run_id}
                rowProps={(run) => ({ 'data-testid': `ledger-run-${run.run_id}` })}
                columns={[
                  { key: 'at', label: 'Started', render: (run) => formatUtcStamp(run.started_at) },
                  { key: 'run', label: 'Run', render: (run) => run.run_id },
                  { key: 'cmd', label: 'Command', render: (run) => run.command_id },
                  { key: 'state', label: 'State', render: (run) => run.state },
                  { key: 'receipt', label: 'Receipt', render: (run) => run.receipt_ref ?? '—' },
                ]}
              />
            </div>
          )}
        </>
      ) : (
        <Empty title="No runs shown">
          <span data-testid="ledger-state">{emptyLine}</span>
        </Empty>
      )}
    </Panel>
  );
}
