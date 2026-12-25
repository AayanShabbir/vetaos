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

/** The newest sets in the log. Lifts for the chosen region are marked. Only typed sets can go. */
export function SetLog({ fitness }: { fitness: Fitness }) {
  const { actions, choice, log, region, removed, said, source, unit } = fitness;
  const { days, older } = useMemo(() => {
    const byDay: { day: string; groups: ReturnType<typeof groupSets> }[] = [];
    const groups = groupSets(log.sets);
    for (const group of groups.slice(0, MOST)) {
      const day = sayDay(Date.parse(group.set.time));
      const last = byDay.at(-1);
      if (last?.day === day) last.groups.push(group);
      else byDay.push({ day, groups: [group] });
    }
    return { days: byDay, older: Math.max(0, groups.length - MOST) };
  }, [log]);
  return (
    <Panel title="Sets" source={source} className={styles.log} data-testid="fitness-sets">
      {removed.length ? (
        <p className={styles.said} role="status">
          {said || `Removed ${removed.length} ${removed.length === 1 ? 'set' : 'sets'}.`}
          <ActionButton action={actions.setRestore} className={styles.undo}>
            Undo
          </ActionButton>
        </p>
      ) : null}
      {days.length ? (
        <div className={styles.days}>
          {days.map(({ day, groups }) => (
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
          ))}
          {older ? <p className={styles.note}>{older} older lines count in the numbers and are not listed.</p> : null}
        </div>
      ) : (
        <p className={styles.note}>Type one in under Summary, Plan or log.</p>
      )}
    </Panel>
  );
}
