import { Panel, type Source } from '../../../../components/deck';
import { useNow } from '../../../../components/deck/hooks';
import { Btn, DataTable, Empty, Meta } from '../../../../components/kit/kit';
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

function formatLedgerAge(iso: string, now: number): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

/** Counts on by itself, on the clock of the badge above it, so the two always agree. */
function LedgerAge({ iso }: { iso: string }) {
  return <>{formatLedgerAge(iso, useNow())}</>;
}

/** Why there are no runs, in the words of the other panels. */
const UNREAD: Record<string, string> = {
  denied: 'The engine ledger denied access',
  loading: 'Checking the engine ledger',
  idle: 'Unprobed · no ledger read has run',
};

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

  const source: Source = snapshot
    ? { state: snapshot.state === 'cached' ? 'stale' : 'live', asOf: snapshot.fetched_at }
    : { state: 'unknown', asOf: null, reason: UNREAD[snapshotState] ?? LEDGER_UNAVAILABLE_LABEL };

  return (
    <Panel
      id="overview-run-stream"
      title="Ledger"
      source={source}
      actions={
        <Btn
          className={styles.inLine}
          data-testid="ledger-refresh"
          onClick={() => {
            void refreshLedger();
          }}
        >
          Refresh
        </Btn>
      }
    >
      <div className={styles.ledger} data-testid="engine-ledger-panel" data-ledger-state={snapshotState}>
        <header>
          <Meta>{badgeText}</Meta>
        </header>
        {snapshot ? (
          <>
            <Meta>
              <span data-testid="ledger-as-of">
                {`As of ${formatUtcStamp(snapshot.fetched_at)} · ${snapshot.source} · `}
                <LedgerAge iso={snapshot.fetched_at} />
              </span>
            </Meta>
            {runs.length === 0 ? (
              <Empty title="No runs shown">
                <span data-testid="ledger-state">No runs in ledger</span>
              </Empty>
            ) : (
              <div className={styles.clipThird}>
                <DataTable
                  label="Ledger runs"
                  rows={runs}
                  rowKey={(run) => run.run_id}
                  rowProps={(run) => ({ 'data-testid': `ledger-run-${run.run_id}` })}
                  columns={[
                    { key: 'at', label: 'Started', render: (run) => formatUtcStamp(run.started_at) },
                    { key: 'state', label: 'State', render: (run) => run.state },
                    { key: 'run', label: 'Run', render: (run) => run.run_id },
                    { key: 'cmd', label: 'Command', render: (run) => run.command_id },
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
      </div>
    </Panel>
  );
}
