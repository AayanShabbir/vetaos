import type { ReactNode } from 'react';
import { decimals, Ladder, Panel, type Source } from '../../components/deck';
import { Btn, KeyValue, StateChip } from '../../components/kit/kit';
import { useDomains } from '../../data/domainsStore';
import { DEMO_FITNESS_WEEK } from '../../data/fitness';
import {
  computeFocusWeekHours,
  getTodaySchedule,
  lifeDayPlan,
  LIFE_WEEK_DAYS,
  type LifePaneId,
} from '../../data/life';
import { DEMO_MONEY_PAPER, moneyQuote, moneyUsd } from '../../data/money';
import { SCHOOL_TIMETABLE, schoolDueDate, type SchoolDueItem } from '../../data/school';
import type { LifeActions } from './LifeChrome';
import { goalsSource, GoalPace, LifeGoalsSummary, useGoalGroups } from './LifeGoalsPane';
import { LifeAthenaBlock, LifeDraft, LifeGlanceNumber } from './LifeTodayPane';
import { weekRows } from './LifeWeekPane';
import { clockText, LifeWeekTimeline } from './LifeWeekTimeline';
import {
  dayLineSource,
  engineNeeds,
  listSource,
  mixedSource,
  SAMPLE,
  schoolSource,
} from './lifeHomeModel';
import { computeDueUrgency } from './lifeTodayHelpers';
import { useLifeSelection } from './lifeSelection';
import styles from './LifeStation.module.css';

const TAB_LABEL: Record<LifePaneId, string> = { today: 'Today', week: 'Week', goals: 'Goals' };

function Detail({
  kind,
  title,
  rows,
  children,
}: {
  kind: string;
  title: string;
  rows?: [string, ReactNode][];
  children?: ReactNode;
}) {
  return (
    <div className={styles.detail}>
      <span className={styles.muted}>{kind}</span>
      <p className={styles.itemTitle}>{title}</p>
      {rows?.length ? <KeyValue rows={rows} /> : null}
      {children}
    </div>
  );
}

const Gone = () => <p className={styles.muted}>This item is no longer in the list.</p>;

function ItemDetail({ id, now }: { id: string; now: Date }) {
  const { schoolDueItems } = useDomains();
  const groups = useGoalGroups(now);

  if (id.startsWith('goal-')) {
    const goal = groups
      .flatMap((group) => group.items.map((item) => ({ group, item })))
      .find((row) => id === `goal-${row.item.id}`);
    if (!goal) return <Gone />;
    return (
      <Detail
        kind={goal.group.label}
        title={goal.item.text}
        rows={[
          ['About', goal.item.meta || 'Nothing noted'],
          [
            'State',
            goal.item.done ? <StateChip tone="ok">Done</StateChip> : <StateChip>Open</StateChip>,
          ],
        ]}
      >
        <GoalPace group={goal.group} />
      </Detail>
    );
  }
  if (id.startsWith('summary-')) {
    const group = groups[Number(id.slice('summary-'.length))];
    if (!group) return <Gone />;
    return (
      <Detail kind="Goal" title={group.label}>
        <GoalPace group={group} />
      </Detail>
    );
  }
  if (id.startsWith('week-')) {
    const [, dayId, indexText] = id.split('-');
    const day = LIFE_WEEK_DAYS.find((item) => item.id === dayId);
    const row = day ? weekRows(day)[Number(indexText)] : undefined;
    if (!day || !row) return <Gone />;
    const blocks = SCHOOL_TIMETABLE.find((item) => item.day === day.label)?.blocks ?? [];
    return (
      <Detail
        kind={day.label}
        title={row.text}
        rows={[
          ...blocks.map((block): [string, ReactNode] => [
            block.time,
            `${block.course} · ${block.kind} · ${block.room}`,
          ]),
          ['Besides', day.focus],
        ]}
      />
    );
  }
  if (id.startsWith('plan-')) {
    const item = lifeDayPlan(now).find((row) => row.id === id);
    if (!item) return <Gone />;
    return (
      <Detail
        kind={item.note}
        title={item.title}
        rows={[
          ['From', clockText(item.start)],
          ['To', clockText(item.end)],
        ]}
      />
    );
  }
  if (id === 'glance-school') {
    const open = schoolDueItems.length ? schoolDueItems.filter((item) => !item.done).length : null;
    return (
      <Detail kind="School" title="Open items">
        <LifeGlanceNumber value={open} label="Open school items" />
      </Detail>
    );
  }
  if (id === 'glance-agents') {
    return (
      <Detail kind="Engine" title="Agents that need you">
        <LifeGlanceNumber value={engineNeeds().needs} label="Agents that need you" />
        <p className={styles.muted}>The Engine map counts with the same function.</p>
      </Detail>
    );
  }
  if (id === 'glance-focus') {
    const one = decimals(1);
    return (
      <Detail
        kind="This week"
        title={`${one(computeFocusWeekHours())} h of focus planned`}
        rows={LIFE_WEEK_DAYS.map((day): [string, ReactNode] => [
          day.label,
          `${one(day.school + day.code)} h`,
        ])}
      />
    );
  }
  if (id.startsWith('due-')) {
    const item = schoolDueItems.find((row) => id === `due-${row.id}`);
    if (!item) return <Gone />;
    const due = schoolDueDate(item, now);
    const urgency = computeDueUrgency(due, now);
    return (
      <Detail
        kind={item.course}
        title={item.text}
        rows={[
          ['Due', due ? `${urgency.month} ${urgency.day}` : 'No date'],
          [
            'State',
            urgency.tone === 'overdue' ? (
              <StateChip tone="wait">{urgency.badge}</StateChip>
            ) : due ? (
              urgency.badge
            ) : (
              'Not dated'
            ),
          ],
          ['About', item.meta || 'Nothing noted'],
        ]}
      />
    );
  }
  if (id === 'activity') {
    return (
      <Detail kind="Activity" title="Move, this week">
        <Ladder
          label="Move by day"
          unit="kcal"
          rows={DEMO_FITNESS_WEEK.map((day) => ({
            id: day.label,
            label: day.label,
            value: day.kcal,
          }))}
        />
      </Detail>
    );
  }
  if (id.startsWith('stock-')) {
    const symbol = id.slice('stock-'.length);
    const holding = DEMO_MONEY_PAPER.holdings[symbol];
    if (!holding) return <Gone />;
    return (
      <Detail
        kind="Paper account"
        title={symbol}
        rows={[
          ['Shares', holding.shares],
          ['Value', moneyUsd(holding.shares * moneyQuote(symbol).price)],
        ]}
      />
    );
  }
  return <Gone />;
}

/** The badge says where the shown item comes from, not where the panel usually reads. */
function inspectorSource(
  id: string,
  pane: LifePaneId,
  due: readonly SchoolDueItem[],
  groups: ReturnType<typeof useGoalGroups>,
): Source {
  if (id.startsWith('life-tab-')) {
    if (pane === 'goals') return goalsSource(groups);
    return pane === 'week' ? dayLineSource(due) : mixedSource(SAMPLE, schoolSource(due));
  }
  if (id === 'glance-school') return schoolSource(due);
  if (id.startsWith('due-')) return schoolSource(due.filter((item) => id === `due-${item.id}`));
  if (id.startsWith('summary-'))
    return groups[Number(id.slice('summary-'.length))]?.source ?? SAMPLE;
  if (id.startsWith('goal-')) {
    for (const group of groups) {
      const item = group.items.find((row) => id === `goal-${row.id}`);
      if (item)
        return group.short === 'School'
          ? schoolSource([item as SchoolDueItem])
          : listSource([item]);
    }
  }
  return SAMPLE;
}

/** Tab chosen: the tab's own summary. Item chosen: its details and a way back. On Today the draft stays under both. */
export function LifeInspector({
  now,
  pane,
  actions,
  className,
}: {
  now: Date;
  pane: LifePaneId;
  actions: LifeActions;
  className?: string;
}) {
  const { selectedId } = useLifeSelection();
  const { isToday, footLabel } = getTodaySchedule(now);
  const onTab = selectedId.startsWith('life-tab-');
  const title = !onTab
    ? 'Detail'
    : pane === 'today'
      ? 'Veta'
      : pane === 'week'
        ? 'Today by the hour'
        : 'Pace';
  const { schoolDueItems } = useDomains();
  const groups = useGoalGroups(now);
  const source = inspectorSource(selectedId, pane, schoolDueItems, groups);
  return (
    <Panel
      id="life-inspector"
      tabIndex={0}
      role="complementary"
      aria-label="Life inspector"
      title={title}
      source={source}
      className={[styles.inspector, className].filter(Boolean).join(' ')}
    >
      {onTab ? null : (
        <>
          <Btn
            action={actions.back}
            arg={pane}
            variant="quiet"
            className={`${styles.lifeBack} life-back`}
          >
            {`← ${TAB_LABEL[pane]}`}
          </Btn>
          <ItemDetail id={selectedId} now={now} />
        </>
      )}
      {onTab && pane === 'today' ? <LifeAthenaBlock now={now} /> : null}
      {onTab && pane === 'week' ? (
        <>
          {isToday ? null : (
            <p className={styles.muted}>{`No classes today. Next: ${footLabel}.`}</p>
          )}
          <LifeWeekTimeline now={now} plan={lifeDayPlan(now)} />
        </>
      ) : null}
      {onTab && pane === 'goals' ? <LifeGoalsSummary now={now} /> : null}
      {pane === 'today' ? <LifeDraft actions={actions} /> : null}
    </Panel>
  );
}
