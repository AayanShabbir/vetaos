import { useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, Meter, Panel, Segments, StateChip, type Column, type SegmentOption } from '../../../../components/kit/kit';
import { getGateMeta } from '../../../../data/engine';
import { type FleetFilter, type FleetSimState, type FleetViewMode } from '../../../../data/engineMapStore';
import {
  HARNESS_MAPPED_COUNT,
  HARNESS_PROVENANCE,
  HARNESS_UNMAPPED_COUNT,
  type HarnessProvenance,
} from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { FleetCardsGrid } from './FleetCardsGrid';
import { gateTone, HarnessMark, statusTone, statusWord } from './harnessBits';

const FILTERS = (
  [
    ['all', 'All', HARNESS_PROVENANCE.length],
    ['mapped', 'Mapped', HARNESS_MAPPED_COUNT],
    ['local', 'Local', HARNESS_UNMAPPED_COUNT],
    ['brand', 'Brand', HARNESS_PROVENANCE.filter((h) => h.brandSvg).length],
  ] as const
).map(([value, label, count]) => ({
  value,
  label: `${label} · ${count}`,
  testId: `fleet-filter-${value}`,
  attrs: { 'data-fleet-filter': value } as const,
}));

type SortKey =
  | 'name'
  | 'shortRole'
  | 'holoLabel'
  | 'gateState'
  | 'sampleTask'
  | 'sampleContextPct'
  | 'sampleLatency';

const COLUMNS: readonly (Column<HarnessProvenance> & { key: SortKey })[] = [
  {
    key: 'name',
    label: 'Harness',
    render: (h) => (
      <span className={styles.who}>
        <HarnessMark harness={h} />
        {canonicalHarnessName(h.name)}
      </span>
    ),
  },
  { key: 'shortRole', label: 'Role', render: (h) => h.shortRole },
  {
    key: 'holoLabel',
    label: 'Status',
    render: (h) => <StateChip tone={statusTone(h)}>{statusWord(h)}</StateChip>,
  },
  {
    key: 'gateState',
    label: 'Gate',
    render: (h) => {
      const gate = getGateMeta(h.gateState);
      return <StateChip tone={gateTone(gate.cls)}>{gate.label}</StateChip>;
    },
  },
  { key: 'sampleTask', label: 'Active task', render: (h) => <span className={styles.task}>{h.sampleTask || '—'}</span> },
  {
    key: 'sampleContextPct',
    label: 'Context',
    render: (h) => (
      <span className={styles.ctx}>
        {h.sampleContextPct ? <Meter label={`${h.name} context`} value={Number.parseInt(h.sampleContextPct, 10) || 0} /> : null}
        {h.sampleContextPct || '—'}
      </span>
    ),
  },
  { key: 'sampleLatency', label: 'Latency', render: (h) => h.sampleLatency || '—' },
];

export interface FleetTableProps {
  harnesses: HarnessProvenance[];
  selectedHarnessId: string;
  fleetFilter: FleetFilter;
  onFilterChange: (filter: FleetFilter) => void;
  onSelectHarness: (id: string) => void;
  /** Control view only: the Table / Cards switch. */
  cards?: {
    view: FleetViewMode;
    onViewChange: (view: FleetViewMode) => void;
    simState: FleetSimState;
    onSimStateChange: (state: FleetSimState) => void;
  };
}

export function FleetTable({
  harnesses,
  selectedHarnessId,
  fleetFilter,
  onFilterChange,
  onSelectHarness,
  cards,
}: FleetTableProps) {
  const [sort, setSort] = useState<{ key: SortKey | null; direction: 1 | -1 }>({ key: null, direction: 1 });
  const wrap = useRef<HTMLDivElement>(null);
  const isCards = cards?.view === 'cards';

  const rows = useMemo(() => {
    const listed = harnesses.filter((h) => h.cluster !== 'unavailable');
    const { key, direction } = sort;
    if (!key) return listed;
    return listed.sort((a, b) => {
      const left = String(a[key] || '');
      const right = String(b[key] || '');
      if (key === 'sampleContextPct' || key === 'sampleLatency') {
        return ((Number.parseFloat(left) || 0) - (Number.parseFloat(right) || 0)) * direction;
      }
      return left.localeCompare(right) * direction;
    });
  }, [harnesses, sort]);

  // Unavailable records stay visible but are not options: no focus, click or selection.
  const unavailable = harnesses.filter((h) => h.cluster === 'unavailable');

  // shortcut: the kit table has no sortable headers, so the sort state is put on its th here.
  useEffect(() => {
    wrap.current?.querySelectorAll('th').forEach((th, index) => {
      if (COLUMNS[index]?.key === sort.key) {
        th.setAttribute('aria-sort', sort.direction === 1 ? 'ascending' : 'descending');
      } else th.removeAttribute('aria-sort');
    });
  }, [sort]);

  return (
    <Panel
      id="fleet-roster"
      className={styles.table}
      aria-label="Fleet harness roster"
      title={<span className="panel-title">{`Roster · ${harnesses.length}`}</span>}
      meta={`${HARNESS_MAPPED_COUNT} mapped · ${HARNESS_UNMAPPED_COUNT} unmapped`}
      actions={
        <div className={styles.tools}>
          <div id="fleet-filter-group">
            <Segments
              ariaLabel="Filter fleet harnesses"
              options={FILTERS}
              value={fleetFilter}
              onSelect={onFilterChange}
            />
          </div>
          {cards ? (
            <Segments
              ariaLabel="Fleet layout view"
              options={(['table', 'cards'] as const).map((value) => ({
                value,
                label: value === 'table' ? 'Table' : 'Cards',
                id: `btn-fleet-view-${value}`,
                testId: `fleet-view-${value}`,
                attrs: { 'data-fleet-view': value },
              }))}
              value={cards.view}
              onSelect={cards.onViewChange}
            />
          ) : null}
        </div>
      }
    >
      {isCards ? null : (
        <div className={styles.sort}>
          <Segments
            label="Sort"
            ariaLabel="Sort harnesses"
            options={COLUMNS.map(({ key, label }): SegmentOption<SortKey> => ({
              value: key,
              label: sort.key === key ? `${label} ${sort.direction === 1 ? '↑' : '↓'}` : label,
              attrs: { 'data-fleet-sort': key },
            }))}
            value={sort.key ?? new Set<SortKey>()}
            onSelect={(key: SortKey) =>
              setSort((prev) => ({ key, direction: prev.key === key && prev.direction === 1 ? -1 : 1 }))
            }
          />
        </div>
      )}
      <div id="fleet-table-wrap" ref={wrap} className={styles.tableWrap} hidden={isCards}>
        <DataTable
          label="Harness capability and active task table"
          columns={COLUMNS}
          rows={rows}
          rowKey={(h) => h.id}
          selectedKey={selectedHarnessId}
          onSelect={onSelectHarness}
          rowProps={(h) => ({
            'data-fleet-harness': h.id,
            'data-harness': h.id,
            'data-role': h.roleClass,
          })}
        />
      </div>
      {cards ? (
        <FleetCardsGrid
          harnesses={rows}
          selectedHarnessId={selectedHarnessId}
          hidden={!isCards}
          simState={cards.simState}
          onSimStateChange={cards.onSimStateChange}
          onSelectHarness={onSelectHarness}
        />
      ) : null}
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
