import type { CSSProperties } from 'react';
import { decimals, Heatgrid, Panel, type HeatDay } from '../../components/deck';
import { StateChip } from '../../components/kit/kit';
import { useDomains } from '../../data/domainsStore';
import { formatLifeWeekRange, HEATMAP_DAYS, LIFE_LONG_GOALS } from '../../data/life';
import { LifeOption, onLifeListKey, type LifeActions } from './LifeChrome';
import { LifeInspector } from './LifeInspector';
import { dayPace, duePace, longPace, SAMPLE, schoolSource, type Pace } from './lifeHomeModel';
import { selectLife, useLifeSelection } from './lifeSelection';
import styles from './LifeStation.module.css';

const one = decimals(1);
const tidy = (value: number) => (Number.isInteger(value) ? String(value) : one(value));

export function useGoalGroups(now: Date) {
  const domains = useDomains();
  const done = (items: readonly { done: boolean }[]) => items.filter((item) => item.done).length;
  const daily = (items: readonly { done: boolean }[]) => dayPace(done(items), items.length, now);
  const { schoolDueItems, lifeTasks, routineAnchors, primalChecklist } = domains;
  return [
    {
      label: 'School priorities',
      short: 'School',
      items: schoolDueItems,
      onToggle: domains.toggleSchoolDueItem,
      pace: duePace(schoolDueItems, now),
      source: schoolSource(schoolDueItems),
    },
    {
      label: 'Life priorities',
      short: 'Life',
      items: lifeTasks,
      onToggle: domains.toggleLifeTask,
      pace: daily(lifeTasks),
      source: SAMPLE,
    },
    {
      label: 'Routine anchors',
      short: 'Routine',
      items: routineAnchors,
      onToggle: domains.toggleRoutineAnchor,
      pace: daily(routineAnchors),
      source: SAMPLE,
    },
    {
      label: 'Nutrition checklist',
      short: 'Nutrition',
      items: primalChecklist,
      onToggle: domains.togglePrimalItem,
      pace: daily(primalChecklist),
      source: SAMPLE,
    },
  ].map((group) => ({ ...group, value: group.pace.value, target: group.pace.target }));
}

type GoalGroup = ReturnType<typeof useGoalGroups>[number];

const paceWord = (pace: Pace) =>
  pace.target === 0
    ? 'Empty'
    : pace.behind
      ? `${pace.behind} behind`
      : pace.value >= pace.target
        ? 'Done'
        : 'On pace';
const percent = (part: number, whole: number) =>
  whole > 0 ? Math.min(100, (part / whole) * 100) : 0;

/** A ladder: one rung for each step, the climbed ones solid, and a mark where it should be now. */
function PaceLadder({
  label,
  unit,
  pace,
  group,
  chosen,
  onChoose,
}: {
  label: string;
  unit: string;
  pace: Pace;
  group?: boolean;
  chosen?: boolean;
  onChoose?: () => void;
}) {
  const rungs = pace.target > 0 && pace.target <= 12 ? pace.target : 10;
  const at = percent(pace.value, pace.target);
  const mark = percent(pace.pace, pace.target);
  const body = (
    <>
      <span
        className={styles.poles}
        aria-hidden="true"
        style={{ '--mark': `${mark}%` } as CSSProperties}
      >
        {Array.from({ length: rungs }, (_, index) => {
          const top = ((index + 1) / rungs) * 100;
          return (
            <span
              key={index}
              className={styles.rung}
              data-climbed={top <= at + 0.01 || undefined}
              data-missed={(top > at + 0.01 && top <= mark + 0.01) || undefined}
            />
          );
        })}
        <span className={styles.paceMark}>
          <span>{tidy(Math.round(pace.pace * 10) / 10)}</span>
        </span>
      </span>
      <span className={`${styles.ladderName} ${group ? 'life-goal-chart-label' : ''}`}>
        {label}
      </span>
      <span className={styles.ladderValue}>
        <strong>{pace.value}</strong> of {pace.target}
        {unit ? <span className="sr-only">{` ${unit}`}</span> : null}
      </span>
      <span className={styles.ladderPart}>{`${Math.round(at)}%`}</span>
      <StateChip tone={pace.behind ? 'wait' : pace.target === 0 ? 'idle' : 'ok'}>
        {paceWord(pace)}
      </StateChip>
      <span className="sr-only">{`Pace ${tidy(Math.round(pace.pace * 10) / 10)}, ${pace.basis}`}</span>
    </>
  );
  const className = `${styles.ladder} ${group ? 'life-goal-chart' : ''}`;
  if (!onChoose) return <div className={className}>{body}</div>;
  return (
    <button type="button" className={className} aria-pressed={chosen} onClick={onChoose}>
      {body}
    </button>
  );
}

function GoalLadders({ groups, now }: { groups: GoalGroup[]; now: Date }) {
  const { selectedId } = useLifeSelection();
  const paces = [...groups.map((group) => group.pace), ...LIFE_LONG_GOALS.map(longPace)];
  const onPace = paces.filter((pace) => !pace.behind).length;
  const behind = [
    ...groups.map((group) => ({ label: group.short, pace: group.pace })),
    ...LIFE_LONG_GOALS.map((goal) => ({ label: goal.label, pace: longPace(goal) })),
  ]
    .filter((goal) => goal.pace.behind)
    .sort((a, b) => b.pace.behind / b.pace.target - a.pace.behind / a.pace.target)[0];
  return (
    <Panel hero title="Ladders" source={SAMPLE} className={styles.goalHero}>
      <header className={styles.paneHead}>
        <div>
          <h1 className={`${styles.paneTitle} life-section-title`}>Goals</h1>
          <span className={`${styles.muted} life-section-date`}>{formatLifeWeekRange(now)}</span>
        </div>
        <p className={styles.paneVerdict} data-testid="life-goals-verdict">
          {`${onPace} of ${paces.length} on pace.`}
          {behind ? ` Furthest behind: ${behind.label}.` : ''}
        </p>
        <span className={styles.keyLine} aria-hidden="true">
          <span data-mark="climbed">done</span>
          <span data-mark="missed">behind</span>
          <span data-mark="pace">pace now</span>
        </span>
      </header>
      <div className={styles.ladders}>
        <div className={styles.ladderSet} role="group" aria-label="Lists">
          {groups.map((group, index) => (
            <PaceLadder
              key={group.label}
              group
              label={group.label}
              unit=""
              pace={group.pace}
              chosen={
                selectedId === `summary-${index}` ||
                group.items.some((item) => selectedId === `goal-${item.id}`)
              }
              onChoose={() => selectLife(`summary-${index}`)}
            />
          ))}
        </div>
        <div className={styles.ladderSet} role="group" aria-label="Long goals">
          {LIFE_LONG_GOALS.map((goal) => (
            <PaceLadder key={goal.id} label={goal.label} unit={goal.unit} pace={longPace(goal)} />
          ))}
        </div>
      </div>
    </Panel>
  );
}

/** Every list behind the ladders. A press ticks the item, and its ladder moves at once. */
export function LifeGoalsList({ now }: { now: Date }) {
  const groups = useGoalGroups(now);
  return (
    <>
      <GoalLadders groups={groups} now={now} />
      <div className={styles.goalLists}>
        {groups.map((group) => (
          <Panel key={group.label} title={group.short} source={group.source} className="life-goal">
            {group.items.length === 0 ? (
              <p className={styles.muted}>No priorities yet. Add an item in its station.</p>
            ) : (
              <div role="listbox" aria-label={group.label} className={styles.goalList}>
                {group.items.map((item) => (
                  <LifeOption
                    key={item.id}
                    id={`goal-${item.id}`}
                    label={item.text}
                    className={`${styles.goalItem} life-goal-item`}
                    pressed={item.done}
                    onToggle={() => group.onToggle(item.id)}
                  >
                    <span
                      className={`${styles.check} life-goal-check${item.done ? ' is-done' : ''}`}
                      aria-hidden="true"
                    >
                      {item.done ? '■' : '□'}
                    </span>
                    <span className="life-row-text">{item.text}</span>
                    <span className={styles.goalMeta}>{item.meta}</span>
                  </LifeOption>
                ))}
              </div>
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}

/** One list against its pace, in words and numbers. */
export function GoalPace({ group }: { group: GoalGroup }) {
  const { pace } = group;
  return (
    <div className={styles.paceFacts}>
      <span>
        <strong>{`${pace.value} / ${pace.target}`}</strong> done
      </span>
      <span>{`Pace ${tidy(Math.round(pace.pace * 10) / 10)}, ${pace.basis}`}</span>
      <StateChip tone={pace.behind ? 'wait' : 'ok'}>{paceWord(pace)}</StateChip>
    </div>
  );
}

/** The last 35 days end today, whatever today is. */
function pastDays(now: Date): HeatDay[] {
  return HEATMAP_DAYS.map((day, index) => {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (HEATMAP_DAYS.length - 1 - index),
    );
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
      value: day.lvl,
    };
  });
}

export function LifeGoalsSummary({ now }: { now: Date }) {
  const groups = useGoalGroups(now);
  return (
    <>
      <div className={`${styles.summary} life-goal-summary`}>
        {groups.map((group, index) => (
          <button
            key={group.label}
            type="button"
            className={`${styles.summaryItem} life-summary-item`}
            data-life-id={`summary-${index}`}
            data-life-label={group.label}
            onClick={() => selectLife(`summary-${index}`)}
          >
            <span>{group.label}</span>
            <strong>{`${group.value} / ${group.target}`}</strong>
            <span className={styles.muted}>{group.pace.basis}</span>
          </button>
        ))}
        {LIFE_LONG_GOALS.map((goal) => {
          const pace = longPace(goal);
          return (
            <div key={goal.id} className={styles.summaryItem}>
              <span>{goal.label}</span>
              <strong>{`${pace.value} / ${pace.target}`}</strong>
              <span className={styles.muted}>{pace.basis}</span>
            </div>
          );
        })}
      </div>
      <Heatgrid
        kind="calendar"
        label="Areas on plan, 35 days"
        days={pastDays(now)}
        max={4}
        unit="of 4"
      />
    </>
  );
}

export function LifeGoals({ now, actions }: { now: Date; actions: LifeActions }) {
  return (
    <section
      id="life-list"
      className={`${styles.goals} life-goals`}
      data-life-pane="goals"
      aria-label="Goals"
    >
      <div className={styles.contents} onKeyDown={onLifeListKey}>
        <LifeGoalsList now={now} />
      </div>
      <LifeInspector now={now} pane="goals" actions={actions} />
    </section>
  );
}
