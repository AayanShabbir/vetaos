import { KeyValue } from '../../../components/kit/kit';
import { Ladder, Panel, Spark, Tick, type LadderRow } from '../../../components/deck';
import { HOUR } from '../fit/fit';
import { REASON_WORDS, REST_WORD, restOf, sayAgo, sayTime } from '../fit/facts';
import { liftsFor, shareOf } from '../fit/lifts';
import { REGION_NAMES } from '../fit/regions';
import type { WeightUnit } from '../fit/typedLog';
import type { Fitness } from '../useFitness';
import { Shares } from './Shares';
import styles from './Work.module.css';

const inUnit = (grams: number | null, unit: WeightUnit) =>
  grams === null ? null : grams / (unit === 'lb' ? 453.59237 : 1000);

/** The work behind one region: sets, load by lift against the usual week, and how the best lift goes. */
export function MusclePanel({ fitness }: { fitness: Fitness }) {
  const { day, end, facts, region, source, unit } = fitness;
  const reading = day.regions[region];
  const { load_7d, load_28d_weekly, recovery, last_trained, reason } = reading;
  const rest = restOf(recovery);
  const rows: LadderRow[] = [
    { id: 'all', label: 'All lifts', value: load_7d, pair: load_28d_weekly },
    ...facts.lifts.slice(0, 3).map((lift) => ({
      id: lift.id,
      label: lift.name,
      value: load_7d === null ? null : lift.week,
      pair: load_28d_weekly === null ? null : lift.usual,
    })),
  ];
  const { best } = facts;
  return (
    <Panel
      title={REGION_NAMES[region]}
      source={source}
      className={styles.muscle}
      data-testid="fitness-muscle"
      aria-live="polite"
    >
      <div className={styles.top}>
        <p className={styles.big} data-rest={rest}>
          <strong>
            <Tick value={recovery === null ? null : Math.round(recovery * 100)} unit="%" label="Recovered" />
          </strong>
          <span>
            {rest === 'tired' ? <span aria-hidden="true">◆ </span> : null}
            {rest === 'unknown' ? 'no estimate' : REST_WORD[rest]}
          </span>
        </p>
        <KeyValue
          rows={[
            [
              'Last trained',
              last_trained ? `${sayAgo(end - Date.parse(last_trained))}` : 'never in this log',
            ],
            [
              'Sets, 7 days',
              source.state === 'unknown'
                ? 'not known'
                : `${facts.sets}${facts.setsUsual === null ? '' : `, usual ${Math.round(facts.setsUsual)}`}`,
            ],
            [
              'Nothing felt after',
              recovery === null ? 'not known' : facts.clearAt ? sayTime(Math.ceil(facts.clearAt / HOUR) * HOUR) : 'now',
            ],
          ]}
        />
      </div>
      {reason && source.state !== 'unknown' ? <p className={styles.note}>{REASON_WORDS[reason]}</p> : null}
      {reading.effort_missing ? (
        <p className={styles.note}>A set without an effort counts as the hardest, so recovery may be too low.</p>
      ) : null}
      <Ladder
        label="Load by lift, kg × reps"
        rows={rows}
        names={['last 7 days', 'usual week']}
      />
      {best ? (
        <Spark
          label={`${best.name}, heaviest set each week${best.bodyWeight ? ', body weight counted' : ''}`}
          values={best.weeks.map((grams) => inUnit(grams, unit))}
          unit={unit}
          format={(value) => String(Math.round(value * 10) / 10)}
          over="8 weeks"
          height={44}
        />
      ) : (
        <>
          <p className={styles.note}>No lift for this region in 28 days, so no trend.</p>
          <Shares
            label={`Lifts that load ${REGION_NAMES[region].toLowerCase()} most`}
            rows={liftsFor(region).slice(0, 5).map((lift) => ({ id: lift.id, name: lift.name, percent: shareOf(lift, region) }))}
          />
        </>
      )}
    </Panel>
  );
}
