import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { decimals, Ladder, Panel, Tick } from '../../components/deck';
import { Btn } from '../../components/kit/kit';
import { useDomains } from '../../data/domainsStore';
import { DEMO_ACTIVITY } from '../../data/fitness';
import type { HoloStatus } from '../../data/harnesses';
import {
  computeFocusWeekHours,
  formatLifeClockDate,
  formatLifeClockTime,
  getTodaySchedule,
  lifeDayPlan,
  LIFE_WEEK_DAYS,
} from '../../data/life';
import {
  DEMO_MONEY_PAPER,
  demoMoneySeries,
  moneyPct,
  moneyQuote,
  moneyUsd,
} from '../../data/money';
import { schoolDueDate } from '../../data/school';
import { useStation } from '../../shell';
import { bodyVerdict, readLifeBody } from './lifeBody';
import { LifeOption, type LifeActions } from './LifeChrome';
import { LifeWeekTimeline } from './LifeWeekTimeline';
import {
  dayLineSource,
  dueRows,
  engineNeeds,
  formatSavedClock,
  lifeBrief,
  mixedSource,
  nextAction,
  SAMPLE,
  schoolSource,
  weekModel,
} from './lifeHomeModel';
import { selectLife } from './lifeSelection';
import { computeDueUrgency, nextReasons } from './lifeTodayHelpers';
import home from './LifeHome.module.css';
import styles from './LifeStation.module.css';

const one = decimals(1);

export function statusLabel(status: HoloStatus): string {
  if (status === 'working') return 'Running';
  if (status === 'attention') return 'Error';
  if (status === 'offline') return 'Offline';
  return 'Idle';
}

function LifeNow({ now, actions }: { now: Date; actions: LifeActions }) {
  const { schoolDueItems } = useDomains();
  const next = nextAction(schoolDueItems, now);
  const open = schoolDueItems.filter((item) => !item.done).length;
  const none = schoolDueItems.length === 0;
  const glances = [
    { id: 'glance-focus', value: one(computeFocusWeekHours()), unit: ' h', label: 'Planned focus' },
    {
      id: 'glance-school',
      value: none ? '—' : String(open),
      unit: '',
      label: none ? 'No list' : 'School open',
    },
    { id: 'glance-agents', value: String(engineNeeds().needs), unit: '', label: 'Need you' },
  ];
  return (
    <Panel
      title="Now"
      source={mixedSource(SAMPLE, schoolSource(schoolDueItems))}
      className={home.now}
    >
      <div className={home.next}>
        <h3 data-testid="life-next-title" title={next.title}>
          {next.title}
        </h3>
        <p data-testid="life-next-why">{next.why}</p>
      </div>
      <Btn
        action={actions.openSchool}
        variant="chosen"
        className={home.start}
        data-testid="life-open-school-board"
        title="Opens School. Selecting work never submits it."
      >
        Open School board
      </Btn>
      <dl className={home.reasons} data-testid="life-next-reasons">
        {nextReasons(weekModel(LIFE_WEEK_DAYS, now), now).map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <div className={`${home.glances} life-glance`} role="listbox" aria-label="Counts">
        {glances.map(({ id, value, unit, label }) => (
          <LifeOption key={id} id={id} label={label} className={`${home.glance} life-glance-stat`}>
            <span className={`${home.glanceValue} life-glance-value`}>
              {value}
              {unit ? <span className={home.of}>{unit}</span> : null}
            </span>
            <span className="life-glance-label">{label}</span>
          </LifeOption>
        ))}
      </div>
    </Panel>
  );
}

function LifeDue({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const { rows, late, today } = dueRows(schoolDueItems, now);
  const count = late ? `${late} late` : today ? `${today} today` : '';
  return (
    <Panel
      title={count ? `Due · ${count}` : 'Due'}
      source={schoolSource(schoolDueItems)}
      className={home.due}
    >
      {rows.length === 0 ? (
        <p className={styles.muted}>
          {schoolDueItems.length === 0 ? 'Add an item in School.' : 'No school items open.'}
        </p>
      ) : (
        <div className={home.fit}>
          <div
            className={`${home.dueList} life-due`}
            style={{ '--count': rows.length } as CSSProperties}
            role="listbox"
            aria-label="School work, sorted by due date"
          >
            {rows.map(({ item, days }) => {
              const urgency = computeDueUrgency(schoolDueDate(item, now), now);
              const waits = days !== null && days <= 0;
              const badge =
                days === null
                  ? 'No date'
                  : days < 0
                    ? `${-days} d late`
                    : days < 2
                      ? urgency.badge
                      : `in ${days} d`;
              return (
                <LifeOption
                  key={item.id}
                  id={`due-${item.id}`}
                  label={item.text}
                  urgency={urgency.tone}
                  className={`${home.dueRow} life-due-row`}
                >
                  <span className={`${home.dueDate} life-due-date`}>
                    {days === null ? '—' : `${urgency.month} ${urgency.day}`}
                  </span>
                  <span className={`${home.dueText} life-row-text`} title={item.text}>
                    {item.text}
                  </span>
                  <span className={`${home.dueCourse} life-course-tag`}>{item.course}</span>
                  <span className={home.dueBadge} data-waits={waits || undefined}>
                    {waits ? <span aria-hidden="true">{days < 0 ? '◆ ' : '◇ '}</span> : null}
                    {badge}
                  </span>
                </LifeOption>
              );
            })}
          </div>
        </div>
      )}
    </Panel>
  );
}

function LifeDay({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const { isToday, footLabel } = getTodaySchedule(now);
  return (
    <Panel title="Today" source={dayLineSource(schoolDueItems)} className={home.day}>
      <div className={`${home.clock} life-clock`}>
        <span className={`${home.clockTime} life-clock-time`}>{formatLifeClockTime(now)}</span>
        <span className={`${home.clockDate} life-clock-date`}>{formatLifeClockDate(now)}</span>
      </div>
      {isToday ? null : <p className={styles.muted}>{`No classes today. Next: ${footLabel}.`}</p>}
      <LifeWeekTimeline now={now} plan={lifeDayPlan(now)} bare />
    </Panel>
  );
}

/** The panels around the body: the next action, what is due, and the line of the day. */
export function LifeTodayList({ now, actions }: { now: Date; actions: LifeActions }) {
  return (
    <>
      <LifeNow now={now} actions={actions} />
      <LifeDue now={now} />
      <LifeDay now={now} />
    </>
  );
}

/** The day of one position, with the last close as the dashed line. It is hidden from readers: the row says the change. */
function DayLine({ values, from }: { values: readonly number[]; from: number }) {
  const low = Math.min(from, ...values);
  const high = Math.max(from, ...values);
  const y = (value: number) => (38 - ((value - low) / (high - low || 1)) * 36).toFixed(1);
  const x = (index: number) => ((index / Math.max(1, values.length - 1)) * 100).toFixed(1);
  return (
    <svg
      className={home.dayLine}
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path data-close d={`M0 ${y(from)}H100`} />
      <path d={`M${values.map((value, index) => `${x(index)} ${y(value)}`).join('L')}`} />
    </svg>
  );
}

/** Only where there is room for it: activity and the paper account. Both have a station of their own. */
export function LifeTodayStrip() {
  const holdings = Object.entries(DEMO_MONEY_PAPER.holdings);
  const paper = holdings.reduce(
    (sum, [symbol, holding]) => {
      const quote = moneyQuote(symbol);
      return {
        value: sum.value + holding.shares * quote.price,
        day: sum.day + holding.shares * quote.change,
      };
    },
    { value: 0, day: 0 },
  );
  return (
    <>
      <Panel title="Activity" source={SAMPLE} className="life-activity">
        <Ladder
          label="Activity"
          unit="%"
          max={100}
          rows={DEMO_ACTIVITY.map((item) => ({
            id: item.label,
            label: item.label,
            value: Math.round((item.value / item.goal) * 100),
          }))}
        />
        <Btn
          data-life-id="activity"
          data-life-label="Activity"
          onClick={() => selectLife('activity')}
        >
          Show the week
        </Btn>
      </Panel>
      <Panel title="Paper account" source={SAMPLE} className="life-stocks">
        <div role="listbox" aria-label="Paper positions" className={home.stocks}>
          {holdings.slice(0, 3).map(([symbol, holding]) => {
            const quote = moneyQuote(symbol);
            const series = demoMoneySeries(quote, '1D');
            const latest = series.values[series.values.length - 1] ?? quote.price;
            const change = (latest / series.prevClose - 1) * 100;
            return (
              <LifeOption
                key={symbol}
                id={`stock-${symbol}`}
                label={symbol}
                className={`${home.stock} life-stock-row`}
              >
                <strong>{symbol}</strong>
                <DayLine values={series.values} from={series.prevClose} />
                <span className={home.low}>{`${holding.shares} sh`}</span>
                <span>{moneyUsd(holding.shares * latest)}</span>
                <span className="life-stock-change">
                  <span aria-hidden="true">{change >= 0 ? '▲ ' : '▼ '}</span>
                  {moneyPct(change)}
                </span>
              </LifeOption>
            );
          })}
        </div>
        <p className={styles.muted}>
          {`Total ${moneyUsd(paper.value)} · Day ${paper.day >= 0 ? '+' : '−'}${moneyUsd(Math.abs(paper.day))} · no order path`}
        </p>
      </Panel>
    </>
  );
}

/** Veta's brief: three lines, each counted from the same data as its panel. */
export function LifeAthenaBlock({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const minute = Math.floor(now.getTime() / 60_000);
  const body = useMemo(() => bodyVerdict(readLifeBody(minute * 60_000)), [minute]);
  const lines = lifeBrief(
    schoolDueItems,
    body,
    weekModel(LIFE_WEEK_DAYS, now),
    now,
  );
  return (
    <ol className={`${home.brief} life-athena`} data-testid="life-brief">
      {lines.map((line, index) => (
        <li key={index}>
          <span aria-hidden="true">{index + 1}</span>
          <p>{line}</p>
        </li>
      ))}
    </ol>
  );
}

/** The one draft Veta and Life share. It never submits. */
export function LifeDraft({ actions }: { actions: LifeActions }) {
  const { draft, draftSavedAt, draftCaret, draftLength, setDraft } = useStation();
  const place = draftSavedAt
    ? `Session position: cursor ${draftCaret} of ${draftLength} · edited ${formatSavedClock(draftSavedAt)} · not saved across reloads`
    : 'Session position: empty · not saved across reloads';
  return (
    <div className={home.draft}>
      <div className={home.vetaActions}>
        <Btn action={actions.askVeta} className="life-ask">
          Ask Veta
        </Btn>
        <Btn action={actions.command} variant="quiet">
          Command ⌘K
        </Btn>
      </div>
      <input
        id="life-shared-draft"
        className={home.draftInput}
        type="text"
        aria-label="Shared draft"
        aria-describedby="life-draft-place"
        placeholder="Type a command or ask Veta"
        autoComplete="off"
        value={draft}
        onChange={(event) =>
          setDraft(event.target.value, event.target.selectionStart ?? event.target.value.length)
        }
      />
      <p id="life-draft-place" className={home.draftPlace}>
        {place}
        <span className={home.draftNote}>Draft never submits.</span>
      </p>
    </div>
  );
}

/** The count of open items for a glance, as the inspector shows it. */
export function LifeGlanceNumber({ value, label }: { value: number | null; label: string }) {
  return (
    <span className={home.big}>
      <Tick value={value} label={label} />
    </span>
  );
}
