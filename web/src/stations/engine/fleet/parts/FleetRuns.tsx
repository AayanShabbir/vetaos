import { Meta, Panel, StateChip } from '../../../../components/kit/kit';
import type { LedgerReadResult } from '../../../../ledger/ledgerContract';
import type { LedgerReadStatus } from '../../../../ledger/ledgerStore';
import styles from '../EngineFleetView.module.css';
import {
  exampleRunRows,
  formatUtcStamp,
  ledgerRunRows,
  ledgerServiceReading,
} from '../fleetOverview';

export function FleetRuns({
  ledgerStatus,
  ledgerResult,
}: {
  ledgerStatus: LedgerReadStatus;
  ledgerResult: LedgerReadResult | null;
}) {
  const reading = ledgerServiceReading(ledgerStatus, ledgerResult);
  const hasLedger = ledgerResult !== null && (ledgerResult.state === 'live' || ledgerResult.state === 'cached');
  const rows = hasLedger ? ledgerRunRows(ledgerResult) : exampleRunRows();
  const total = hasLedger && (ledgerResult.state === 'live' || ledgerResult.state === 'cached') ? ledgerResult.runs.length : 12;
  const meta = hasLedger
    ? `${reading.word} · ${total} runs${ledgerResult ? ` · ${formatUtcStamp(ledgerResult.fetched_at) ?? 'time not reported'}` : ''}`
    : `Example runs · ledger ${reading.word.toLowerCase()}`;

  return (
    <Panel className={styles.runsPanel} id="fleet-runs" title="Recent runs" meta={meta}>
      {rows.length ? (
        <ul className={styles.runList} aria-label="Recent runs">
          {rows.map((run) => (
            <li key={run.key}>
              <time>{run.time}</time>
              <span className={styles.runTitle} title={run.title}>
                {run.title}
              </span>
              <StateChip tone={run.tone}>{run.state}</StateChip>
              <time>{run.duration}</time>
            </li>
          ))}
        </ul>
      ) : (
        <Meta>The ledger read returned zero runs.</Meta>
      )}
      <Meta className={styles.runFoot}>
        {hasLedger
          ? `Newest ${rows.length} of ${total} runs in the ledger read.`
          : `${rows.length} of ${total} example runs · no ledger read yet.`}
      </Meta>
    </Panel>
  );
}
