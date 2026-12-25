import { useCallback, useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import type { Source } from '../../components/deck';
import { checkSet, DAY, Ledger, preview, type FitLog, type FitSet } from './fit/fit';
import { regionFacts } from './fit/facts';
import { findLift, liftName, shareOf } from './fit/lifts';
import { REGION_NAMES, type RegionId } from './fit/regions';
import { SAMPLE_AT, SAMPLE_LOG } from './fit/sampleLog';
import { useClock } from './useClock';
import {
  readTypedLog,
  bareWeight,
  readUnit,
  saveTypedLog,
  saveUnit,
  toGrams,
  type WeightUnit,
} from './fit/typedLog';

export type LogChoice = 'sample' | 'typed';
export type Lens = 'recovery' | 'strain';

/** The fields as they are typed. Empty means not known. */
export interface Draft {
  exercise: string;
  weight: string;
  reps: string;
  sets: string;
  effort: string;
  /** Local time from the field; empty means now. */
  done: string;
}

const FIRST_DRAFT: Draft = { exercise: 'bench_press', weight: '', reps: '8', sets: '3', effort: '', done: '' };
const MOST_SETS = 20;

export interface PlannedLift {
  exercise: string;
  weight_g: number | null;
  reps: number;
  sets: number;
  effort: number | null;
  /** False when the weight is the one of last time and was not typed. Such a line can be planned, not logged. */
  own: boolean;
}

const numberIn = (text: string) => (text.trim() === '' ? null : Number(text.replace(',', '.')));

/** The draft as sets, or what is wrong with it. `last`: the weight of last time stands in for an empty field. */
function readDraft(draft: Draft, unit: WeightUnit, last: number | null): PlannedLift | string {
  const weight = numberIn(draft.weight);
  const reps = numberIn(draft.reps);
  const sets = numberIn(draft.sets);
  const effort = numberIn(draft.effort);
  const lift = findLift(draft.exercise);
  if (!lift) return 'Choose a lift.';
  if (weight === null && last === null && !lift.body) return 'Type the weight.';
  if (weight !== null && !Number.isFinite(weight)) return 'The weight is not a number.';
  if (sets === null || !Number.isInteger(sets) || sets < 1 || sets > MOST_SETS) return `Sets must be 1 to ${MOST_SETS}.`;
  const planned = {
    exercise: lift.id,
    // For a body-weight lift an empty field means that nothing was added.
    weight_g: weight === null && last !== null ? last : toGrams(weight ?? 0, unit),
    reps: reps ?? Number.NaN,
    sets,
    effort,
    own: weight !== null || last === null,
  };
  const wrong = checkSet({ ...planned, time: SAMPLE_AT });
  return wrong ? `${wrong.charAt(0).toUpperCase()}${wrong.slice(1)}.` : planned;
}

/** A place in a list, as text. An empty text is not the first place. */
const isPlace = (text: string) => /^\d+$/.test(text);

const asSets = (lift: PlannedLift, time: string): FitSet[] =>
  Array.from({ length: lift.sets }, () => ({
    exercise: lift.exercise,
    weight_g: lift.weight_g,
    reps: lift.reps,
    effort: lift.effort,
    time,
  }));

const minute = (time: number) => new Date(Math.floor(time / 60_000) * 60_000).toISOString();

function typedSource(log: FitLog, problem: string | null, now: number): Source {
  if (!log.sets.length) {
    return { state: 'unknown', asOf: null, reason: problem ?? 'No sets typed in yet.' };
  }
  const last = Math.max(...log.sets.map((set) => Date.parse(set.time)));
  return {
    state: now - last > 7 * DAY ? 'stale' : 'live',
    asOf: new Date(last).toISOString(),
    ...(problem ? { reason: problem } : {}),
  };
}

/** A lift that does not touch the chosen region brings its own main region to the panels. */
const mainRegion = (exercise: string) => (now: RegionId) => {
  const lift = findLift(exercise);
  if (!lift || shareOf(lift, now) > 0) return now;
  return lift.shares.reduce((best, share) => (share[1] > best[1] ? share : best))[0];
};

/** Everything the three tabs of the screen share. `cleared`: a source refused, so no sample is shown. */
export function useFitness({ cleared, quiet, onFormula, onConnections }: {
  cleared: boolean;
  /** The outgoing copy during a station switch: it owns no named actions. */
  quiet: boolean;
  onFormula: () => void;
  onConnections: () => void;
}) {
  const [typed, setTyped] = useState(readTypedLog);
  const [picked, setPicked] = useState<LogChoice | null>(null);
  const [region, setRegion] = useState<RegionId>('quads');
  const [lens, setLens] = useState<Lens>('recovery');
  const [plan, setPlan] = useState<readonly PlannedLift[]>([]);
  const [draft, setFields] = useState(FIRST_DRAFT);
  const [unit, setUnit] = useState(readUnit);
  const [said, setSaid] = useState('');
  const [removed, setRemoved] = useState<readonly FitSet[]>([]);

  const clock = minute(useClock());
  const choice: LogChoice = cleared ? 'typed' : (picked ?? (typed.log.sets.length ? 'typed' : 'sample'));
  const sample = choice === 'sample';
  const at = sample ? SAMPLE_AT : clock;
  const log = sample ? SAMPLE_LOG : typed.log;
  const source = useMemo<Source>(
    () =>
      sample
        ? { state: 'sample', asOf: SAMPLE_AT }
        : typedSource(typed.log, typed.problem, Date.parse(clock)),
    [sample, typed, clock],
  );

  const end = Date.parse(at);
  const ledger = useMemo(() => new Ledger(log), [log]);
  const day = useMemo(() => ledger.day(at), [ledger, at]);
  const facts = useMemo(() => regionFacts(ledger, region, end), [ledger, region, end]);
  const planned = useMemo(() => preview(log, plan.flatMap((lift) => asSets(lift, at))), [log, plan, at]);
  const lastWeight = useMemo(
    () =>
      findLift(draft.exercise)?.body
        ? null
        : (log.sets.reduce<FitSet | null>(
            (last, set) =>
              set.exercise === draft.exercise && set.weight_g !== null && (!last || set.time >= last.time) ? set : last,
            null,
          )?.weight_g ?? null),
    [log, draft.exercise],
  );
  const ready = useMemo(() => readDraft(draft, unit, lastWeight), [draft, unit, lastWeight]);

  const setDraft = useCallback((next: Draft) => {
    setFields(next);
    // What was done before says nothing about the new fields, and it must not cover what is wrong with them.
    setSaid('');
  }, []);

  const save = useCallback((next: FitLog) => {
    setTyped({ log: next, problem: saveTypedLog(next) });
    setPicked(null);
  }, []);

  const actions = useMemo(() => {
    const sets = (count: number) => `${count} ${count === 1 ? 'set' : 'sets'}`;
    const wrongDraft = () => (typeof ready === 'string' ? ready : null);
    const add = (extra: readonly FitSet[], words: string) => {
      save({ ...typed.log, sets: [...typed.log.sets, ...extra] });
      setRemoved([]);
      setSaid(words);
    };
    const doneAt = draft.done ? Date.parse(draft.done) : Date.parse(clock);
    const all = {
      region: {
        name: 'fitness.region',
        label: (id) => `Show ${REGION_NAMES[id as RegionId] ?? id}`,
        blocked: (id) => (Object.hasOwn(REGION_NAMES, id) ? null : `there is no region "${id}"`),
        run: (id) => setRegion(id as RegionId),
      },
      lens: {
        name: 'fitness.lens',
        label: (id) => `Colour the body by ${id}`,
        blocked: (id) => (id === 'recovery' || id === 'strain' ? null : 'choose recovery or strain'),
        run: (id) => setLens(id as Lens),
      },
      log: {
        name: 'fitness.log',
        label: (id) => (id === 'sample' ? 'Show the sample log' : 'Show the sets you typed in'),
        blocked: (id) =>
          id === 'sample' && cleared
            ? 'no sample is shown while the source refuses or is empty'
            : id === 'sample' || id === 'typed'
              ? null
              : 'choose sample or typed',
        run: (id) => setPicked(id as LogChoice),
      },
      unit: {
        name: 'fitness.unit',
        label: (id) => `Type weights in ${id}`,
        blocked: (id) => (id === 'kg' || id === 'lb' ? null : 'choose kg or lb'),
        run: (id) => {
          setUnit(id as WeightUnit);
          // A weight that is already typed stays the same weight.
          const value = numberIn(draft.weight);
          if (id !== unit && value !== null && Number.isFinite(value)) {
            setFields({ ...draft, weight: bareWeight(toGrams(value, unit), id as WeightUnit) });
          }
          saveUnit(id as WeightUnit);
        },
      },
      plan: {
        name: 'fitness.plan',
        label: () => 'Add the lift to the plan and show what it hits',
        blocked: wrongDraft,
        run: () => {
          if (typeof ready === 'string') return;
          setPlan([...plan, ready]);
          setRegion(mainRegion(ready.exercise));
          setSaid(`Planned: ${liftName(ready.exercise)}, ${sets(ready.sets)}.`);
        },
      },
      logSet: {
        name: 'fitness.logSet',
        label: () => 'Log the lift as done, on this Mac',
        blocked: () =>
          wrongDraft() ??
          // A record needs a weight of the owner's own, not the one of last time.
          (typeof ready !== 'string' && !ready.own ? 'Type the weight that you lifted.' : null) ??
          (!(doneAt <= Date.parse(clock) + 60_000) ? 'The time must not be in the future.' : null),
        run: () => {
          if (typeof ready === 'string') return;
          setRegion(mainRegion(ready.exercise));
          add(asSets(ready, minute(doneAt)), `Logged: ${liftName(ready.exercise)}, ${sets(ready.sets)}.`);
        },
      },
      planRemove: {
        name: 'fitness.planRemove',
        label: (id) => `Take line ${Number(id) + 1} out of the plan`,
        blocked: (id) => (isPlace(id) && plan[Number(id)] ? null : 'that line is not in the plan'),
        run: (id) => {
          setPlan(plan.filter((_, i) => i !== Number(id)));
          setSaid('');
        },
      },
      planClear: {
        name: 'fitness.planClear',
        label: () => 'Empty the plan',
        blocked: () => (plan.length ? null : 'the plan is empty'),
        run: () => {
          setPlan([]);
          setSaid('');
        },
      },
      planLog: {
        name: 'fitness.planLog',
        label: () => 'Log the whole plan as done now',
        blocked: () => {
          const guess = plan.find((lift) => !lift.own);
          if (guess) return `${liftName(guess.exercise)} has the weight of last time. Take it out and add it with your own.`;
          return plan.length ? null : 'the plan is empty';
        },
        run: () => {
          const done = plan.flatMap((lift) => asSets(lift, clock));
          add(done, `Logged the plan: ${sets(done.length)}.`);
          setPlan([]);
        },
      },
      setRemove: {
        name: 'fitness.setRemove',
        label: () => 'Remove these sets from your log',
        blocked: (id) =>
          id.split(',').every((i) => isPlace(i) && typed.log.sets[Number(i)]) ? null : 'those sets are not in your log',
        run: (id) => {
          const out = new Set(id.split(',').map(Number));
          setRemoved(typed.log.sets.filter((_, i) => out.has(i)));
          setSaid(`Removed ${sets(out.size)}.`);
          save({ ...typed.log, sets: typed.log.sets.filter((_, i) => !out.has(i)) });
          // The list the owner is looking at stays, also when it is now empty.
          setPicked('typed');
        },
      },
      setRestore: {
        name: 'fitness.setRestore',
        label: () => 'Put the removed sets back',
        blocked: () => (removed.length ? null : 'nothing was removed'),
        run: () => add(removed, `Put back ${sets(removed.length)}.`),
      },
      formula: {
        name: 'fitness.formula',
        label: () => 'Show how the estimate is worked out',
        run: onFormula,
      },
      connections: {
        name: 'fitness.connections',
        label: () => 'Open Settings, Connections',
        run: onConnections,
      },
    } satisfies Record<string, NamedAction>;
    return all;
  }, [cleared, clock, draft, onConnections, onFormula, plan, ready, removed, save, typed.log, unit]);

  useEffect(() => (quiet ? undefined : registerActions(Object.values(actions))), [actions, quiet]);

  const setBodyWeight = (text: string) => {
    const value = numberIn(text);
    const grams = value === null ? null : toGrams(value, unit);
    if (grams !== null && !(grams >= 10_000 && grams <= 500_000)) return 'Body weight must be 10 to 500 kg.';
    setTyped({ log: { ...typed.log, body_weight_g: grams }, problem: saveTypedLog({ ...typed.log, body_weight_g: grams }) });
    return null;
  };

  return {
    actions,
    at,
    choice,
    cleared,
    day,
    draft,
    end,
    facts,
    lastWeight,
    ledger,
    lens,
    log,
    plan,
    planned,
    problem: typeof ready === 'string' ? ready : null,
    region,
    removed,
    said,
    setBodyWeight,
    setDraft,
    source,
    typed,
    typedState: typedSource(typed.log, typed.problem, Date.parse(clock)).state,
    unit,
  };
}

export type Fitness = ReturnType<typeof useFitness>;
