import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { Btn, Meta, Segments } from '../../../components/kit/kit';
import { Panel, whole } from '../../../components/deck';
import { hitBy, REASON_WORDS, restOf } from '../fit/facts';
import { findLift, LIFT_GROUPS, LIFTS, liftName, liftsFor, shareOf } from '../fit/lifts';
import { REGION_NAMES, type RegionId } from '../fit/regions';
import { bareWeight, sayWeight, type WeightUnit } from '../fit/typedLog';
import type { Draft, Fitness, PlannedLift } from '../useFitness';
import { Shares } from './Shares';
import styles from './Work.module.css';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

const percent = (value: number | null) => (value === null ? 'not known' : `${Math.round(value * 100)}%`);

/** "3 × 8 × 80 kg, effort 8", or "8, 8, 7 × 80 kg". A body-weight lift says what was added to the body. */
export function sayLift(
  lift: Pick<PlannedLift, 'exercise' | 'weight_g' | 'effort'>,
  reps: readonly number[],
  unit: WeightUnit,
): string {
  const grams = lift.weight_g;
  const body = Boolean(findLift(lift.exercise)?.body);
  const weight =
    grams === null
      ? 'weight not known'
      : body
        ? grams === 0
          ? 'body weight'
          : `body ${grams > 0 ? '+' : ''}${sayWeight(grams, unit)}`
        : sayWeight(grams, unit);
  const same = reps.every((n) => n === reps[0]);
  return `${same ? `${reps.length} × ${reps[0]}` : reps.join(', ')} × ${weight}${lift.effort === null ? '' : `, effort ${lift.effort}`}`;
}

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function LiftChoice({ value, region, onChange }: {
  value: string;
  region: RegionId;
  onChange: (id: string) => void;
}) {
  const near = useMemo(() => liftsFor(region), [region]);
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} data-testid="fitness-lift">
      <optgroup label={`Most for ${REGION_NAMES[region].toLowerCase()}`}>
        {near.map((lift) => (
          // A select cannot hold the same value twice, so these carry a mark that is taken off again.
          <option key={lift.id} value={`${lift.id}:`}>
            {lift.name}, {shareOf(lift, region)}%
          </option>
        ))}
      </optgroup>
      {LIFT_GROUPS.map((group) => (
        <optgroup key={group} label={group}>
          {LIFTS.filter((lift) => lift.group === group).map((lift) => (
            <option key={lift.id} value={lift.id}>
              {lift.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function BodyWeight({ fitness }: { fitness: Fitness }) {
  const { typed, unit, setBodyWeight } = fitness;
  const [problem, setProblem] = useState<string | null>(null);
  const grams = typed.log.body_weight_g;
  return (
    <>
      <Field label={`Your body weight, ${unit}`}>
        <input
          key={`${unit}${grams}`}
          type="text"
          inputMode="decimal"
          defaultValue={grams === null ? '' : bareWeight(grams, unit)}
          placeholder="not known"
          aria-invalid={problem ? true : undefined}
          onBlur={(event) => setProblem(setBodyWeight(event.target.value))}
        />
      </Field>
      {problem ? <p className={styles.wrong}>◆ {problem}</p> : null}
    </>
  );
}

/** What the plan does to each region it hits: the tired ones first, then by load. */
function Effect({ fitness }: { fitness: Fitness }) {
  const { actions, day, planned, region: selected } = fitness;
  if (!planned) return null;
  const load = (id: RegionId) => planned.regions[id].added;
  const tired = (id: RegionId) => restOf(day.regions[id].recovery) === 'tired';
  const hit = hitBy(planned).sort(
    (a, b) => Number(tired(b)) - Number(tired(a)) || (load(b) ?? 0) - (load(a) ?? 0),
  );
  if (!hit.length) return <p className={styles.note}>The weights in the plan come to 0 kg, so nothing changes.</p>;
  const reasons = [...new Set(hit.flatMap((id) => planned.regions[id].reason ?? []))];
  return (
    <>
      {reasons.map((reason) => (
        <p key={reason} className={styles.note}>
          {REASON_WORDS[reason]}
        </p>
      ))}
      <table className={styles.effect} aria-label="What the plan hits">
        <thead>
          <tr>
            <th scope="col">Region</th>
            <th scope="col">Load</th>
            <th scope="col">Recovered</th>
            <th scope="col">Strain</th>
          </tr>
        </thead>
        <tbody>
          {hit.map((id) => {
            const change = planned.regions[id];
            const { added } = change;
            return (
              <tr key={id} data-tired={tired(id) || undefined} data-on={id === selected || undefined}>
                <th scope="row">
                  <ActionButton action={actions.region} arg={id} className={styles.plain}>
                    {tired(id) ? <span aria-hidden="true">◆ </span> : null}
                    {REGION_NAMES[id]}
                    {tired(id) ? <span className={styles.warn}> tired</span> : null}
                  </ActionButton>
                </th>
                <td>{added === null ? 'not known' : `+${whole(added)}`}</td>
                <td>
                  {percent(change.recovery_before)}
                  {change.recovery_before === null ? null : <span> → {percent(change.recovery_after)}</span>}
                </td>
                <td>
                  {change.strain_after === null ? 'not known' : `${Math.round(change.strain_after * 100)}%`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** One set of fields for both jobs: see what a lift would do, or write down that it was done. */
export function Bench({ fitness }: { fitness: Fitness }) {
  const { actions, day, draft, lastWeight, plan, problem, region, said, removedWords, setDraft, source, choice, typed, unit } = fitness;
  const set = (part: Partial<Draft>) => setDraft({ ...draft, ...part });
  const lift = findLift(draft.exercise);
  // Escape in a field leaves the field, not the screen.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !(event.target as HTMLElement).matches('input, select')) return;
    event.stopPropagation();
    (event.target as HTMLElement).blur();
  };
  const number = (key: 'weight' | 'reps' | 'sets' | 'effort', placeholder?: string) => (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={draft[key]}
      placeholder={placeholder}
      onChange={(event) => set({ [key]: event.target.value })}
      data-testid={`fitness-${key}`}
    />
  );
  return (
    <Panel
      title="Plan or log"
      source={source}
      className={styles.bench}
      onKeyDown={onKeyDown}
      data-testid="fitness-bench"
      actions={
        <span className={styles.inLine}>
          <Segments ariaLabel="Unit of weight" options={UNITS} value={unit} onSelect={(next) => actions.unit.run(next)} />
        </span>
      }
    >
      <form className={styles.form} onSubmit={(event) => event.preventDefault()}>
        <Field label="Lift">
          <LiftChoice
            value={draft.exercise}
            region={region}
            onChange={(id) => set({ exercise: id.replace(':', '') })}
          />
        </Field>
        <Field label={lift?.body ? 'Added' : 'Weight'}>{number('weight', lift?.body ? '0' : lastWeight === null ? '' : bareWeight(lastWeight, unit))}</Field>
        <Field label="Reps">{number('reps')}</Field>
        <Field label="Sets">{number('sets')}</Field>
        <Field label="Effort">{number('effort', '1–10')}</Field>
        <div className={styles.buttons}>
          <Btn variant="chosen" action={actions.plan} data-testid="fitness-plan">
            Add to plan
          </Btn>
          <Btn action={actions.logSet} data-testid="fitness-log-set">
            Log as done
          </Btn>
          <label className={styles.when}>
            <span>done at</span>
            <input
              type="datetime-local"
              value={draft.done}
              onChange={(event) => set({ done: event.target.value })}
              aria-label="Done at, empty means now"
            />
          </label>
        </div>
      </form>
      <p className={styles.said} role="status">
        {said || problem}
        {said && said === removedWords ? (
          <ActionButton action={actions.setRestore} className={styles.undo}>
            Undo
          </ActionButton>
        ) : null}
      </p>
      {plan.length ? (
        <>
          <ul className={styles.plan} aria-label="Planned lifts">
            {plan.map((line, index) => (
              <li key={index}>
                <span>{liftName(line.exercise)}</span>
                <Meta>
                  {sayLift(line, Array<number>(line.sets).fill(line.reps), unit)}
                  {line.own ? '' : ', as last time'}
                </Meta>
                <Btn
                  icon
                  variant="quiet"
                  action={actions.planRemove}
                  arg={String(index)}
                  aria-label={`Take ${liftName(line.exercise)} out of the plan`}
                >
                  ×
                </Btn>
              </li>
            ))}
          </ul>
          <div className={styles.buttons}>
            <Btn action={actions.planLog}>Log the plan as done</Btn>
            <Btn variant="quiet" action={actions.planClear}>
              Empty the plan
            </Btn>
          </div>
          {plan.every((line) => line.own) ? null : (
            <p className={styles.wrong}>◆ {actions.planLog.blocked()}</p>
          )}
          <Effect fitness={fitness} />
        </>
      ) : (
        <>
          <Shares
            label={`What ${lift?.name.toLowerCase()} hits`}
            rows={(lift?.shares ?? []).map(([id, percent]) => ({
              id,
              name: REGION_NAMES[id],
              percent,
              tired: restOf(day.regions[id].recovery) === 'tired',
            }))}
          />
          <p className={styles.note}>
            Add it to the plan to see it on the body.
            {lastWeight === null ? '' : ' An empty weight means the one of last time.'}
          </p>
        </>
      )}
      <div className={styles.kept}>
        {choice === 'typed' || typed.log.sets.length ? <BodyWeight fitness={fitness} /> : null}
        <p className={styles.note}>
          Sets are kept in local storage of this browser for now.
          {choice === 'sample' ? ' The first one opens your own log.' : ''}
        </p>
      </div>
    </Panel>
  );
}
