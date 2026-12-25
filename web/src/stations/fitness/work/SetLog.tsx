import { useMemo } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { Btn, Meta } from '../../../components/kit/kit';
import { Panel } from '../../../components/deck';
import { groupSets, sayDay } from '../fit/facts';
import { findLift, liftName, shareOf } from '../fit/lifts';
import type { Fitness } from '../useFitness';
import { sayLift } from './Bench';
import styles from './Work.module.css';

const MOST = 60;

/** Every set in the log, newest first. Lifts for the chosen region are marked. Only typed sets can go. */
export function SetLog({ fitness }: { fitness: Fitness }) {
  const { actions, choice, log, region, removed, said, source, unit } = fitness;
  const days = useMemo(() => {
    const byDay: { day: string; groups: ReturnType<typeof groupSets> }[] = [];
    for (const group of groupSets(log.sets).slice(0, MOST)) {
      const day = sayDay(Date.parse(group.set.time));
      const last = byDay.at(-1);
      if (last?.day === day) last.groups.push(group);
      else byDay.push({ day, groups: [group] });
    }
    return byDay;
  }, [log]);
  return (
    <Panel title="Sets" source={source} className={styles.log} data-testid="fitness-sets">
      {removed.length ? (
        <p className={styles.said} role="status">
          {said}
          <ActionButton action={actions.setRestore} className={styles.undo}>
            Undo
          </ActionButton>
        </p>
      ) : null}
      {days.length ? (
        days.map(({ day, groups }) => (
          <section key={day} className={styles.day} aria-label={day}>
            <h3>{day}</h3>
            <ul>
              {groups.map((group) => {
                const lift = findLift(group.set.exercise);
                const share = lift ? shareOf(lift, region) : 0;
                return (
                  <li key={group.at[0]} data-here={share > 0 || undefined}>
                    <span>{liftName(group.set.exercise)}</span>
                    <Meta>{sayLift(group.set, group.reps, unit)}</Meta>
                    {choice === 'typed' ? (
                      <Btn
                        icon
                        variant="quiet"
                        action={actions.setRemove}
                        arg={group.at.join(',')}
                        aria-label={`Remove ${liftName(group.set.exercise)}, ${day}`}
                      >
                        ×
                      </Btn>
                    ) : (
                      <span className={styles.share}>{share ? `${share}%` : ''}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        <p className={styles.note}>No sets yet. Type one in under Summary, Plan or log.</p>
      )}
    </Panel>
  );
}
