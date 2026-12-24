import { DataTable, Meter, Panel, StateChip, type Column } from '../../../../components/kit/kit';
import {
  HARNESS_MAPPED_COUNT,
  HARNESS_UNMAPPED_COUNT,
  type HarnessProvenance,
} from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { sampleFor } from '../fleetOverview';
import { HarnessMark, statusTone, statusWord } from './harnessBits';

const COLUMNS: readonly Column<HarnessProvenance>[] = [
  {
    key: 'harness',
    label: 'Harness',
    render: (h) => (
      <span className={styles.who}>
        <HarnessMark harness={h} />
        {canonicalHarnessName(h.name)}
      </span>
    ),
  },
  {
    key: 'machine',
    label: 'Machine',
    render: (h) => sampleFor(h)?.machine ?? '—',
  },
  {
    key: 'login',
    label: 'Login',
    render: (h) => {
      const sample = sampleFor(h);
      if (!sample) return '—';
      return sample.signedIn ? 'Signed in' : 'Signed out';
    },
  },
  {
    key: 'limit',
    label: 'Limit use',
    render: (h) => {
      const sample = sampleFor(h);
      if (!sample) return '—';
      if (sample.used === null) return <span className={styles.limitNone}>Not reported</span>;
      return (
        <span className={styles.limit}>
          <Meter label={`${h.name} plan limit used`} value={(sample.used / sample.limit) * 100} />
          <span>
            {sample.used} / {sample.limit}
          </span>
        </span>
      );
    },
  },
  {
    key: 'task',
    label: 'Current task',
    render: (h) => (
      <span className={styles.task} title={h.sampleTask || undefined}>
        {h.sampleTask || '—'}
      </span>
    ),
  },
  {
    key: 'state',
    label: 'State',
    render: (h) => <StateChip tone={statusTone(h)}>{statusWord(h)}</StateChip>,
  },
];

export interface FleetTableProps {
  harnesses: HarnessProvenance[];
  selectedHarnessId: string;
  onSelectHarness: (id: string) => void;
}

export function FleetTable({ harnesses, selectedHarnessId, onSelectHarness }: FleetTableProps) {
  const listed = harnesses.filter((h) => h.cluster !== 'unavailable');
  const unavailable = harnesses.filter((h) => h.cluster === 'unavailable');
  const signedIn = listed.filter((h) => sampleFor(h)?.signedIn).length;

  return (
    <Panel
      id="fleet-roster"
      className={styles.tablePanel}
      aria-label="Fleet harnesses"
      title="Harnesses"
      meta={`${HARNESS_MAPPED_COUNT} mapped · ${HARNESS_UNMAPPED_COUNT} unmapped · ${signedIn} signed in`}
    >
      <div id="fleet-table-wrap" className={styles.tableWrap}>
        <DataTable
          label="Harness, machine, login, limit use and current task"
          columns={COLUMNS}
          rows={listed}
          rowKey={(h) => h.id}
          selectedKey={selectedHarnessId}
          onSelect={onSelectHarness}
          rowProps={(h) => ({
            'data-fleet-harness': h.id,
            'data-harness': h.id,
          })}
        />
      </div>
      {unavailable.length ? (
        <ul className={styles.unavailable} aria-label="Unavailable harnesses">
          {unavailable.map((h) => (
            <li key={h.id} data-harness={h.id} aria-disabled="true">
              {h.name}
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
