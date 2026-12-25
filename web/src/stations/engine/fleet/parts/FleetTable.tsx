import type { ReactNode } from 'react';
import { pressAction, type NamedAction } from '../../../../actions/namedActions';
import { Panel } from '../../../../components/deck';
import { Btn, DataTable, Meta, Meter, Segments, StateChip, type Column } from '../../../../components/kit/kit';
import {
  HARNESS_MAPPED_COUNT,
  HARNESS_UNMAPPED_COUNT,
  type HarnessProvenance,
} from '../../../../data/engineProvenance';
import { useWide } from '../../shared/useWide';
import styles from '../EngineFleetView.module.css';
import {
  bestOf,
  loadOf,
  RANKS,
  rankUnits,
  rackUnit,
  sayMoney,
  sayPercent,
  sayTime,
  type RankBy,
  type RackUnit,
} from '../fleetRack';
import { RACK_DAYS, RACK_DAYS_LABEL } from '../fleetRackSample';
import { HarnessMark, sample, statusWord } from './harnessBits';
import { BurnBar, Figure, Queue, RunStrip, Unknown } from './rackCells';

const largest = (values: readonly (number | null)[]) => Math.max(...values.map((value) => value ?? 0));
const part = (value: number | null, top: number) => (value === null || top <= 0 ? null : value / top);

function LimitCell({ unit }: { unit: RackUnit }) {
  const { burn, sample: signIn, name } = unit;
  if (!burn) {
    return (
      <span className={styles.stack}>
        <Unknown>Not reported</Unknown>
        {signIn && !signIn.signedIn ? <StateChip tone="wait">Signed out</StateChip> : <Unknown>no limit read</Unknown>}
      </span>
    );
  }
  return (
    <span className={styles.stack}>
      <span className={styles.burnLine}>
        <BurnBar name={name} burn={burn} />
        <span>{sayPercent(burn.usedPart * 100)}</span>
      </span>
      <span className={styles.burnLine}>
        <Meta>
          {burn.used} / {burn.limit}
        </Meta>
        {burn.shortDays === null ? null : (
          <StateChip tone="wait" title={`At this pace it is used up ${burn.shortDays.toFixed(1)} days before it starts again`}>
            {burn.shortDays.toFixed(1)}d short
          </StateChip>
        )}
      </span>
    </span>
  );
}

function rackColumns({
  units,
  wide,
  place,
}: {
  units: readonly RackUnit[];
  wide: boolean;
  /** Draws the last cell: which of the two places a tool stands in. */
  place: ((unit: RackUnit) => ReactNode) | null;
}): Column<RackUnit>[] {
  const slowest = largest(units.map((unit) => unit.medianSeconds));
  const dearest = largest(units.map((unit) => unit.cost));
  const free = units.filter((unit) => !unit.hold);
  const columns: (Column<RackUnit> | false)[] = [
    {
      key: 'tool',
      label: 'Tool',
      render: (unit) => (
        <span className={styles.unit}>
          <span className={styles.rank}>{unit.hold ? '–' : free.indexOf(unit) + 1}</span>
          <HarnessMark harness={unit.harness} />
          <span className={styles.unitName}>{unit.name}</span>
          <span className={styles.unitState}>
            {statusWord(unit.harness)} · {unit.sample?.machine ?? 'no machine'}
          </span>
          {wide ? <span className={styles.unitState}>{unit.harness.shortRole}</span> : null}
          {wide ? <span className={styles.unitState}>{unit.model}</span> : null}
        </span>
      ),
    },
    {
      key: 'days',
      label: `Runs, ${RACK_DAYS_LABEL}`,
      render: (unit) => <RunStrip unit={unit} />,
    },
    {
      key: 'accepted',
      label: 'Accepted',
      render: (unit) =>
        unit.acceptedPct === null ? (
          <Unknown />
        ) : (
          <span className={styles.stack}>
            <strong>{sayPercent(unit.acceptedPct)}</strong>
            <Meta>of {unit.runs}</Meta>
          </span>
        ),
    },
    { key: 'limit', label: 'Limit burn', render: (unit) => <LimitCell unit={unit} /> },
    {
      key: 'median',
      label: 'Median',
      render: (unit) => (
        <Figure part={part(unit.medianSeconds, slowest)}>
          {unit.medianSeconds === null ? <Unknown /> : sayTime(unit.medianSeconds)}
        </Figure>
      ),
    },
    {
      key: 'cost',
      label: wide ? 'Cost per accepted' : 'Cost',
      render: (unit) => (
        <Figure part={part(unit.cost, dearest)}>{unit.cost === null ? <Unknown /> : sayMoney(unit.cost)}</Figure>
      ),
    },
    {
      key: 'error',
      label: 'Last error',
      render: (unit) => (
        <span className={styles.wrap}>
          {unit.sample ? (unit.sample.lastError ?? <Unknown>none</Unknown>) : <Unknown />}
        </span>
      ),
    },
    {
      key: 'queue',
      label: 'Queue',
      render: (unit) => (unit.queue === null ? <span className={styles.wrap}><Unknown /></span> : <Queue count={unit.queue} />),
    },
    wide && {
      key: 'task',
      label: 'Current task, last line, tools',
      render: ({ harness }) => (
        <span className={styles.stack}>
          <span>{harness.sampleTask === '—' ? <Unknown>no task</Unknown> : harness.sampleTask}</span>
          <Meta className={styles.wrap}>{harness.sampleTrace[harness.sampleTrace.length - 1]}</Meta>
          <Meta className={styles.wrap}>May use {harness.sampleTools}</Meta>
        </span>
      ),
    },
    wide && {
      key: 'load',
      label: 'Load, context, latency',
      render: ({ harness }) => {
        const { load, context } = loadOf(harness);
        return (
          <span className={styles.meters}>
            <Meta>Load</Meta>
            {load === null ? <Unknown /> : <Meter label={`${harness.name} load`} value={load} />}
            <span>{load === null ? null : `${load}%`}</span>
            <Meta>Context</Meta>
            {context === null ? <Unknown /> : <Meter label={`${harness.name} context`} value={context} />}
            <span>{context === null ? null : `${context}%`}</span>
            <Meta>Latency</Meta>
            <span className={styles.latency}>{harness.sampleLatency === '—' ? <Unknown /> : harness.sampleLatency}</span>
          </span>
        );
      },
    },
    place !== null && { key: 'place', label: 'A / B', render: place },
  ];
  return columns.filter((column) => column !== false);
}

export interface FleetTableProps {
  harnesses: HarnessProvenance[];
  selectedHarnessId: string;
  onSelectHarness: (id: string) => void;
  by?: RankBy;
  /** Named action behind the "Rank by" switch. */
  rankAction?: NamedAction;
  rivalId?: string | null;
  compareAction?: NamedAction;
}

/** The hero: one rack unit for each tool, the best one that can take work on top. */
export function FleetTable({
  harnesses,
  selectedHarnessId,
  onSelectHarness,
  by = 'accepted',
  rankAction,
  rivalId = null,
  compareAction,
}: FleetTableProps) {
  const wide = useWide();
  const listed = rankUnits(harnesses.filter((h) => h.cluster !== 'unavailable').map(rackUnit), by);
  const unavailable = harnesses.filter((h) => h.cluster === 'unavailable');
  const best = bestOf(listed, by);
  const next = listed[1] && !listed[1].hold ? listed[1] : null;
  const held = listed.filter((unit) => unit.hold);
  const why = RANKS.find((rank) => rank.value === by)!.why;
  const chosenName = listed.find((unit) => unit.id === selectedHarnessId)?.name;

  const place = compareAction
    ? (unit: RackUnit) =>
        unit.id === selectedHarnessId ? (
          <span className={styles.placeA}>A</span>
        ) : (
          // The row itself chooses place A, so a press on this button must stop here.
          <span onClick={(event) => event.stopPropagation()}>
            <Btn
              className={styles.placeB}
              action={compareAction}
              arg={unit.id}
              aria-pressed={unit.id === rivalId}
              aria-label={`Compare ${chosenName ?? 'the chosen tool'} with ${unit.name}`}
            >
              {unit.id === rivalId ? 'B' : 'vs'}
            </Btn>
          </span>
        )
    : null;

  return (
    <Panel
      hero
      id="fleet-roster"
      className={styles.rackPanel}
      aria-label="Fleet harnesses"
      title="Which tool should do this?"
      source={sample()}
    >
      <div className={styles.answer} data-testid="fleet-answer" data-best={best?.id}>
        {best ? (
          <>
            <p className={styles.answerName}>
              <span className="sr-only">Best pick: </span>
              {best.name}
            </p>
            <p className={styles.answerWhy}>
              <strong>
                Best pick by {why}.{next ? ` Next best: ${next.name}.` : ''}
              </strong>
              <span>
                {[
                  best.acceptedPct === null ? 'no runs yet' : `${sayPercent(best.acceptedPct)} of ${best.runs} runs accepted`,
                  best.medianSeconds === null ? null : `${sayTime(best.medianSeconds)} median`,
                  best.limitLeftPct === null ? 'limit not reported' : `${sayPercent(best.limitLeftPct)} of the limit left`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </p>
          </>
        ) : (
          <p className={styles.answerWhy}>
            <strong>No tool can take work now.</strong>
            <span>Each one is signed out, waits for you, or was not measured.</span>
          </p>
        )}
        {rankAction ? (
          <Segments
            ariaLabel="Rank the tools by"
            options={RANKS.map(({ value, label }) => ({ value, label, testId: `fleet-rank-${value}` }))}
            value={by}
            onSelect={(value) => pressAction(rankAction.name, value)}
          />
        ) : null}
      </div>

      <div id="fleet-table-wrap" className={styles.rack}>
        <DataTable
          label={`Tools, ranked by ${why}. The last ${RACK_DAYS} days, limit, time, cost, last error and queue`}
          columns={rackColumns({ units: listed, wide, place })}
          rows={listed}
          rowKey={(unit) => unit.id}
          selectedKey={selectedHarnessId}
          onSelect={onSelectHarness}
          rowProps={(unit) => ({
            'data-fleet-harness': unit.id,
            'data-harness': unit.id,
            'data-place': unit.id === selectedHarnessId ? 'a' : unit.id === rivalId ? 'b' : 'none',
            'data-hold': unit.hold ? (unit === held[0] ? 'first' : 'yes') : 'no',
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

      <footer className={styles.legend}>
        <span data-mark="taken">accepted run</span>
        <span data-mark="back">returned run</span>
        <span data-mark="running">running now</span>
        <span data-mark="pace">even pace</span>
        <span>cost per accepted change</span>
        <span className={styles.counts}>
          {`${HARNESS_MAPPED_COUNT} mapped · ${HARNESS_UNMAPPED_COUNT} unmapped`}
        </span>
      </footer>
    </Panel>
  );
}
