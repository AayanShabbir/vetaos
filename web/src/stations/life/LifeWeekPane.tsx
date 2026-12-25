import type { CSSProperties } from 'react';
import { decimals, Panel } from '../../components/deck';
import { StateChip } from '../../components/kit/kit';
import {
  formatLifeWeekRange,
  LIFE_AREAS,
  LIFE_WEEK_DAYS,
  splitScheduleStart,
  type LifeAreaId,
} from '../../data/life';
import { useDomains } from '../../data/domainsStore';
import { SCHOOL_TIMETABLE } from '../../data/school';
import { LifeOption, onLifeListKey, type LifeActions } from './LifeChrome';
import { LifeInspector } from './LifeInspector';
import {
  dayLineSource,
  dueRows,
  SAMPLE,
  weekHeadline,
  weekModel,
  type WeekCell,
  type WeekModel,
} from './lifeHomeModel';
import styles from './LifeStation.module.css';

const one = decimals(1);
/** The due list stands beside the week, so it has room for this many. The rest is counted. */
const DUE_SHOWN = 4;
/** Hours at the top of a cell. */
const TOP = 5;

export function weekRows(day: (typeof LIFE_WEEK_DAYS)[number]) {
  const schedule = SCHOOL_TIMETABLE.find((item) => item.day === day.label);
  return [
    ...(schedule?.blocks ?? []).map((block) => ({
      text: block.kind === 'Lecture' ? block.course : `${block.course} · ${block.kind}`,
      meta: splitScheduleStart(block.time),
    })),
    ...day.focus.split(' · ').map((text) => ({ text, meta: '' })),
  ];
}

function cellWords(cell: WeekCell): string {
  if (cell.when === 'ahead') return `planned ${one(cell.plan)} h, not come yet`;
  if (cell.real === null) return `planned ${one(cell.plan)} h, real not recorded`;
  return `planned ${one(cell.plan)} h, real ${one(cell.real)} h${cell.when === 'today' ? ' so far' : ''}`;
}

/** A hollow bar is the plan, the solid one inside it is what happened. */
function Cell({ cell }: { cell: WeekCell }) {
  const percent = (hours: number) => `${Math.min(100, (hours / TOP) * 100)}%`;
  return (
    <span className={styles.cell} data-when={cell.when} data-known={cell.real !== null}>
      <span className={styles.bars} aria-hidden="true">
        <span className={styles.plan} style={{ height: percent(cell.plan) }} />
        {cell.real === null ? null : (
          <span className={styles.real} style={{ height: percent(cell.real) }} />
        )}
      </span>
      <span className={styles.cellText} aria-hidden="true">
        {cell.when === 'ahead' ? null : (
          <strong>{cell.real === null ? 'unread' : one(cell.real)}</strong>
        )}
        <span>{one(cell.plan)}</span>
      </span>
      <span className="sr-only">{cellWords(cell)}</span>
    </span>
  );
}

function AreaTotal({ week, id }: { week: WeekModel; id: LifeAreaId }) {
  const area = week.areas.find((item) => item.id === id)!;
  const gap = area.real - area.plan;
  const worst = Math.min(...week.areas.map((item) => item.real - item.plan));
  if (week.today === 0) return <span className={styles.muted}>Not started</span>;
  if (area.missing === week.today) return <StateChip>Not read yet</StateChip>;
  return (
    <>
      <span>
        <strong>{one(area.real)}</strong>
        <span className={styles.muted}>{` of ${one(area.plan)} h`}</span>
      </span>
      {gap < -0.05 ? (
        <StateChip tone={gap === worst ? 'wait' : 'idle'}>{`${one(-gap)} h behind`}</StateChip>
      ) : (
        <StateChip tone="ok">{gap > 0.05 ? `${one(gap)} h ahead` : 'On plan'}</StateChip>
      )}
      {area.missing ? <span className={styles.muted}>{`${area.missing} not read`}</span> : null}
    </>
  );
}

function PlanStrip({ week, now }: { week: WeekModel; now: Date }) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - week.today);
  const dateOf = (index: number) =>
    new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index).getDate();
  return (
    <table
      className={styles.planned}
      style={{ '--today': week.today } as CSSProperties}
      data-testid="life-week-strip"
    >
      <caption className="sr-only">Planned and real hours, by area and day</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Area</span>
          </th>
          {LIFE_WEEK_DAYS.map((day, index) => (
            <th key={day.id} scope="col" data-today={index === week.today || undefined}>
              {day.label} <span className={styles.dayNumber}>{dateOf(index)}</span>
              {index === week.today ? <span className={styles.todayWord}>today</span> : null}
            </th>
          ))}
          <th scope="col">Finished days</th>
        </tr>
      </thead>
      <tbody>
        {LIFE_AREAS.map((area) => (
          <tr key={area.id}>
            <th scope="row">{area.label}</th>
            {week.cells[area.id].map((cell, index) => (
              <td key={index} data-today={index === week.today || undefined}>
                <Cell cell={cell} />
              </td>
            ))}
            <td className={styles.areaTotal}>
              <AreaTotal week={week} id={area.id} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What each day holds, in the same seven columns as the strip above it. */
export function LifeWeekList({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const week = weekModel(LIFE_WEEK_DAYS, now);
  const due = dueRows(schoolDueItems, now).rows.filter(
    (row) => row.days !== null && row.days >= -week.today && row.days < 7 - week.today,
  );
  return (
    <>
      <Panel hero title="Plan against real" source={SAMPLE} className={styles.weekHero}>
        <header className={styles.paneHead}>
          <div className={styles.paneName}>
            <h1 className={`${styles.paneTitle} life-section-title`}>This week</h1>
            <span className={`${styles.muted} life-section-date`}>{formatLifeWeekRange(now)}</span>
          </div>
          <p className={styles.paneVerdict} data-testid="life-week-verdict">
            {weekHeadline(week)}
          </p>
          <span className={styles.keyLine} aria-hidden="true">
            <span data-mark="plan">planned</span>
            <span data-mark="real">real</span>
            <span data-mark="now">today, so far</span>
          </span>
        </header>
        <PlanStrip week={week} now={now} />
      </Panel>
      <Panel title="Agenda" source={dayLineSource(schoolDueItems)} className={styles.agenda}>
        <div className={`${styles.days} life-agenda`}>
          <span className={styles.muted}>Classes, plans</span>
          {LIFE_WEEK_DAYS.map((day, index) => (
            <section
              key={day.id}
              className={`${styles.dayColumn} life-day`}
              data-today={index === week.today || undefined}
              role="listbox"
              aria-label={day.label}
            >
              <span className={styles.dayName} role="presentation">
                {day.label}
              </span>
              {weekRows(day).map((row, rowIndex) => (
                <LifeOption
                  key={`${day.id}-${rowIndex}`}
                  id={`week-${day.id}-${rowIndex}`}
                  label={row.text}
                  className={`${styles.dayEvent} life-day-event`}
                >
                  <span className={styles.eventTime}>{row.meta || 'plan'}</span>
                  <span className="life-row-text">{row.text}</span>
                </LifeOption>
              ))}
            </section>
          ))}
          <div className={styles.weekDue}>
            <span className={styles.dayName}>Due this week</span>
            {due.length === 0 ? (
              <span className={styles.muted}>Nothing is dated in this week.</span>
            ) : null}
            {due.slice(0, DUE_SHOWN).map(({ item, days }) => (
              <span key={item.id}>
                <span className={styles.eventTime} data-waits={days! <= 0 || undefined}>
                  {days! < 0 ? `◆ ${-days!} d late` : days === 0 ? '◇ today' : `in ${days} d`}
                </span>
                <span className={styles.goalText} title={item.text}>
                  {item.text}
                </span>
              </span>
            ))}
            {due.length > DUE_SHOWN ? (
              <span className={styles.muted}>{`${due.length - DUE_SHOWN} more in Today`}</span>
            ) : null}
          </div>
        </div>
      </Panel>
    </>
  );
}

export function LifeWeek({ now, actions }: { now: Date; actions: LifeActions }) {
  return (
    <section
      id="life-list"
      className={`${styles.week} life-week`}
      data-life-pane="week"
      aria-label="Week"
    >
      <div className={styles.contents} onKeyDown={onLifeListKey}>
        <LifeWeekList now={now} />
      </div>
      <LifeInspector now={now} pane="week" actions={actions} />
    </section>
  );
}
