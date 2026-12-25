import type { NamedAction } from '../../../../actions/namedActions';
import { Panel } from '../../../../components/deck';
import { Btn, Meta, StateChip } from '../../../../components/kit/kit';
import styles from './FleetCompare.module.css';
import { RACK_DAYS, rackDay } from '../fleetRackSample';
import { leadOf, MEASURES, verdictOf, type Lead, type Measure, type RackUnit } from '../fleetRack';
import { sample } from './harnessBits';
import { RunStrip, Unknown } from './rackCells';

const LEAD_WORD: Record<Exclude<Lead, 'a' | 'b'>, string> = { even: 'even', unknown: 'cannot be compared' };

function Side({ unit, place }: { unit: RackUnit; place: 'A' | 'B' }) {
  return (
    <div className={styles.side} data-place={place}>
      <span className={styles.tag}>{place}</span>
      <span className={styles.name}>{unit.name}</span>
      <span className={styles.role}>
        {unit.hold ? <StateChip tone="wait">{unit.hold}</StateChip> : <Meta>{unit.harness.shortRole}</Meta>}
      </span>
    </div>
  );
}

function Rung({ item, a, b, top }: { item: Measure; a: RackUnit; b: RackUnit; top: number }) {
  const lead = leadOf(item, a, b);
  const [x, y] = [item.read(a), item.read(b)];
  const bar = (value: number | null) => ({ transform: `scaleX(${value === null || top <= 0 ? 0 : value / top})` });
  return (
    <li className={styles.rung} data-measure={item.id} data-lead={lead}>
      <span className={styles.value} data-side="a">
        {x === null ? <Unknown /> : item.say(x)}
        {lead === 'a' ? <span aria-hidden="true">◂</span> : null}
      </span>
      <span className={styles.label}>
        {item.label}
        <span className="sr-only">
          {lead === 'a' ? `, ${a.name} is better` : lead === 'b' ? `, ${b.name} is better` : `, ${LEAD_WORD[lead]}`}
        </span>
      </span>
      <span className={styles.value} data-side="b">
        {y === null ? <Unknown /> : item.say(y)}
        {lead === 'b' ? <span aria-hidden="true">▸</span> : null}
      </span>
      <span className={styles.tracks} aria-hidden="true">
        <span className={styles.track} data-side="a" data-known={x !== null}>
          <i style={bar(x)} />
        </span>
        <span className={styles.track} data-side="b" data-known={y !== null}>
          <i style={bar(y)} />
        </span>
      </span>
    </li>
  );
}

/** Any two tools on the same five measures. A longer bar is a larger number; the arrow says who is better. */
export function FleetCompare({
  a,
  b,
  units,
  swapAction,
}: {
  a: RackUnit;
  b: RackUnit;
  /** The whole rack, so that a bar keeps its length when the other tool changes. */
  units: readonly RackUnit[];
  swapAction: NamedAction;
}) {
  return (
    <Panel id="fleet-compare" className={styles.compare} title={`${a.name} against ${b.name}`} source={sample()}>
      <div className={styles.heads}>
        <Side unit={a} place="A" />
        <Side unit={b} place="B" />
      </div>
      <div className={styles.verdict}>
        <p data-testid="fleet-verdict">{verdictOf(a, b)}</p>
        <Btn action={swapAction} aria-label={`Swap ${a.name} and ${b.name}`}>
          Swap
        </Btn>
      </div>
      <div className={styles.mirror}>
        <span>A</span>
        <RunStrip unit={a} />
        <Meta className={styles.days}>
          <span>{rackDay(0)}</span>
          <span>runs by day</span>
          <span>{rackDay(RACK_DAYS - 1)}</span>
        </Meta>
        <span>B</span>
        <RunStrip unit={b} flip />
      </div>
      <ul className={styles.rungs} aria-label={`${a.name} and ${b.name}, measure by measure`}>
        {MEASURES.map((item) => (
          <Rung
            key={item.id}
            item={item}
            a={a}
            b={b}
            top={item.id === 'accepted' || item.id === 'limit' ? 100 : Math.max(...units.map((unit) => item.read(unit) ?? 0))}
          />
        ))}
      </ul>
      <Meta className={styles.how}>Press a row for A, vs for B. ◂ ▸ better</Meta>
    </Panel>
  );
}
