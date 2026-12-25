import { NOT_KNOWN, Panel, whole } from '../../../components/deck';
import { findLift, liftName, shareOf } from '../fit/lifts';
import { hoursOf, REGION_NAMES } from '../fit/regions';
import { lastRow, loadOf } from '../fit/fit';
import { FRESH, REASON_WORDS, TIRED } from '../fit/facts';
import { sayWeight } from '../fit/typedLog';
import type { Fitness } from '../useFitness';
import styles from './Work.module.css';

export const FORMULA_ID = 'fitness-formula';

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** The load model in the words of rust/veta-fit/README.md, with the numbers of the chosen region in it. */
export function Formula({ fitness }: { fitness: Fitness }) {
  const { day, facts, ledger, log, region, source } = fitness;
  const { load_7d, load_28d_weekly, strain, recovery } = day.regions[region];
  const last = lastRow(
    ledger.rows,
    (row) => row.at <= fitness.end && Boolean(row.lift && shareOf(row.lift, region)),
  );
  const lift = last && findLift(last.set.exercise);
  const load = last ? loadOf(last, region) : null;
  const say = (value: number | null) => (value === null ? NOT_KNOWN : whole(value));
  const sets = new Map<string, { name: string; count: number; size: number; hours: number; age: number; felt: number }>();
  for (const item of facts.felt) {
    if (item.felt <= 0) continue;
    const key = `${item.row.set.exercise}${Math.floor(item.age / 12)}`;
    const line = sets.get(key) ?? { name: liftName(item.row.set.exercise), count: 0, size: 0, hours: item.hours, age: item.age, felt: 0 };
    line.count += 1;
    line.size += item.size;
    line.felt += item.felt;
    line.age = Math.min(line.age, item.age);
    sets.set(key, line);
  }
  const felt = [...sets.values()];
  return (
    <Panel
      id={FORMULA_ID}
      tabIndex={-1}
      title={`How it is worked out, ${REGION_NAMES[region].toLowerCase()}`}
      source={source}
      className={styles.formula}
      data-testid="fitness-formula"
    >
      <p className={styles.warning}>
        <strong>Every number is an estimate.</strong> The shares, the body-weight percents, the hours and the
        effort factor were chosen by hand. Nothing was measured and no study is behind them. They compare you
        with your own usual weeks, not with another person, and they are not medical advice.
      </p>
      <dl className={styles.steps}>
        <div>
          <dt>Load of a set</dt>
          <dd>weight × reps × share of the region</dd>
          <dd className={styles.worked}>
            {last && lift && typeof load === 'number' ? (
              <>
                {lift.name}: {lift.body ? `(${lift.body}% of ${sayWeight(log.body_weight_g ?? 0, 'kg')} + ${sayWeight(last.set.weight_g ?? 0, 'kg')})` : sayWeight(last.set.weight_g ?? 0, 'kg')}{' '}
                {lift.counts < 100 ? `× ${lift.counts}% on the slope ` : ''}
                × {last.set.reps} × {shareOf(lift, region)}% = <strong>{whole(load)}</strong>
              </>
            ) : (
              last
                ? `${liftName(last.set.exercise)}: not known. ${typeof load === 'string' ? REASON_WORDS[load] : ''}`
                : 'No set for this region yet.'
            )}
          </dd>
        </div>
        <div>
          <dt>Strain</dt>
          <dd>7-day load / usual week / 2, at most 100%, so a usual week is 50%. The usual week is the 28-day average.</dd>
          <dd className={styles.worked}>
            {say(load_7d)} / {say(load_28d_weekly)} / 2 = <strong>{strain === null ? NOT_KNOWN : percent(strain)}</strong>
          </dd>
        </div>
        <div>
          <dt>Recovery</dt>
          <dd>
            1 − what is still felt of each set, at least 0. A set fades over {hoursOf(region)} hours here, up to{' '}
            {Math.round(hoursOf(region) * 12) / 10} when it was very hard or no effort was typed; 48 to 96 over all muscles.
          </dd>
          <dd className={styles.worked}>
            {recovery === null ? (
              NOT_KNOWN
            ) : (
              <>
                100% − {percent(felt.reduce((sum, line) => sum + line.felt, 0))} = <strong>{percent(recovery)}</strong>
              </>
            )}
          </dd>
        </div>
      </dl>
      {felt.length && recovery !== null ? (
        <table className={styles.effect} aria-label="What is still felt">
          <thead>
            <tr>
              <th scope="col">Still felt</th>
              <th scope="col">Of a week</th>
              <th scope="col">Age / hours</th>
              <th scope="col">Left</th>
            </tr>
          </thead>
          <tbody>
            {felt.map((line) => (
              <tr key={`${line.name}${line.age}`}>
                <th scope="row">
                  {line.name} × {line.count}
                </th>
                <td>{percent(line.size)}</td>
                <td>
                  {Math.round(line.age)} / {Math.round(line.hours)} h
                </td>
                <td>{percent(line.felt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className={styles.note}>
        Tired is under {TIRED * 100}% recovered and fresh is {FRESH * 100}% or more. Those two limits belong to
        this screen, not to the model. The model is described in rust/veta-fit/README.md.
      </p>
    </Panel>
  );
}
