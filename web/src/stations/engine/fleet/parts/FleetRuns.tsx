import { Panel, type Source } from '../../../../components/deck';
import { Meta, StateChip } from '../../../../components/kit/kit';
import type { LedgerReadResult } from '../../../../ledger/ledgerContract';
import type { LedgerReadStatus } from '../../../../ledger/ledgerStore';
import styles from '../EngineFleetView.module.css';
import { exampleRunRows, formatUtcStamp, ledgerRunRows, ledgerServiceReading } from '../fleetOverview';
import { sample } from './harnessBits';

const EXAMPLE_TOTAL = 12;

export function FleetRuns({
  ledgerStatus,
  ledgerResult,
}: {
  ledgerStatus: LedgerReadStatus;
  ledgerResult: LedgerReadResult | null;
}) {
  const reading = ledgerServiceReading(ledgerStatus, ledgerResult);
  const ledger = ledgerResult && (ledgerResult.state === 'live' || ledgerResult.state === 'cached') ? ledgerResult : null;
  const rows = ledger ? ledgerRunRows(ledger) : exampleRunRows();
  const total = ledger ? ledger.runs.length : EXAMPLE_TOTAL;
  const longest = Math.max(...rows.map((run) => run.seconds ?? 0));
  const source: Source = ledger
    ? { state: ledger.state === 'live' ? 'live' : 'stale', asOf: ledger.fetched_at }
    : sample(`Example runs · ledger ${reading.word.toLowerCase()}`);

  return (
    <Panel id="fleet-runs" title="Recent runs" source={source}>
      {ledger ? (
        <Meta>{`${reading.word} · ${total} runs · ${formatUtcStamp(ledger.fetched_at) ?? 'time not reported'}`}</Meta>
      ) : null}
      {rows.length ? (
        <ul className={styles.runList} aria-label="Recent runs">
          {rows.map((run) => (
            <li key={run.key}>
              <time>{run.time}</time>
              <span className={styles.runTitle}>{run.title}</span>
              <StateChip tone={run.tone}>{run.state}</StateChip>
              <time>{run.duration}</time>
              <span className={styles.runLine} data-known={run.seconds !== null} aria-hidden="true">
                {run.seconds === null || !longest ? null : (
                  <i style={{ transform: `scaleX(${run.seconds / longest})` }} />
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Meta>The ledger read returned zero runs.</Meta>
      )}
      <Meta className={styles.foot}>
        {ledger
          ? `Newest ${rows.length} of ${total} runs. The ledger does not say which tool made a run.`
          : `${rows.length} of ${total} example runs · no ledger read yet.`}
        {rows.length ? ' Line: run time, longest is full.' : null}
      </Meta>
    </Panel>
  );
}
