import type { CSSProperties } from 'react';
import { Chart, HarnessOrb } from '../../components';
import chamferStyles from '../../components/chamfer.module.css';
import { useDomains } from '../../data/domainsStore';
import { DEMO_ACTIVITY, DEMO_FITNESS_HISTORY } from '../../data/fitness';
import { HARNESS_SPECS, type HoloStatus } from '../../data/harnesses';
import { computeFocusWeekHours, formatLifeClockDate, formatLifeClockTime, getTodaySchedule } from '../../data/life';
import { DEMO_MONEY_PAPER, demoMoneySeries, moneyPct, moneyQuote, moneyUsd } from '../../data/money';
import { schoolDueDate } from '../../data/school';
import { useStation } from '../../shell';
import { innerChamfer } from '../../tokens/radius';
import { LifeOption } from './LifeChrome';
import { LifeHome } from './LifeHome';
import { selectLife } from './lifeSelection';
import {
  computeDueUrgency,
  countHarnessStatuses,
  coursePillTone,
  parseLeadingCourseCode,
} from './lifeTodayHelpers';
import styles from './LifeStation.module.css';

const TAG_CUT = { '--cut': `${innerChamfer(6, 8)}px` } as CSSProperties;
const ASK_CUT = { '--cut': `${innerChamfer(8, 8)}px` } as CSSProperties;

function formatScheduleTime(time: string): string {
  return time.replace(/(\d:\d{2})([ap])?–(\d:\d{2})([ap])/i, (_, start: string, startPeriod: string | undefined, end: string, endPeriod: string) =>
    `${start} ${startPeriod ?? endPeriod}m–${end} ${endPeriod}m`);
}

export function statusLabel(status: HoloStatus): string {
  if (status === 'working') return 'Running';
  if (status === 'attention') return 'Error';
  if (status === 'offline') return 'Offline';
  return 'Idle';
}

function sparklinePoints(values: number[]): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((value, index) => {
      const x = 2 + (index / (values.length - 1)) * 52;
      const y = 22 - ((value - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function GlanceIcon({ id }: { id: string }) {
  if (id === 'glance-focus') {
    return (
      <svg className={styles.lifeGlanceIcon} viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4.5 2.5h7M4.5 13.5h7M5 2.5c0 2.6 3 4 3 5.5s-3 2.9-3 5.5M11 2.5c0 2.6-3 4-3 5.5s3 2.9 3 5.5" />
      </svg>
    );
  }
  if (id === 'glance-school') {
    return (
      <svg className={styles.lifeGlanceIcon} viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 3A1.5 1.5 0 0 1 5 1.5h7.5v12H5A1.5 1.5 0 0 0 3.5 15z" />
        <path d="M3.5 12.5A1.5 1.5 0 0 1 5 11h7.5M8.5 1.5v4l1.25-1 1.25 1v-4" />
      </svg>
    );
  }
  return (
    <svg className={styles.lifeGlanceIcon} viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="4.5" width="7" height="7" rx="1" />
      <path d="M6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14" />
    </svg>
  );
}

function PriorityIcon({ course }: { course: string | null }) {
  const prefix = /^([A-Za-z]+)/.exec(course ?? '')?.[1]?.toUpperCase() ?? '';
  if (prefix === 'CHEM' || prefix === 'BIO') {
    return (
      <svg className={styles.lifePriorityIcon} data-tone="teal" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" role="presentation">
        <path d="M6 2h4M6.8 2v3.8L3.4 12a1.2 1.2 0 0 0 1.05 1.8h7.1A1.2 1.2 0 0 0 12.6 12L9.2 5.8V2" />
        <path d="M5 10h6" />
      </svg>
    );
  }
  if (course) {
    return (
      <svg className={styles.lifePriorityIcon} data-tone="blue" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" role="presentation">
        <path d="M1.5 6.5 8 3.2l6.5 3.3L8 9.8 1.5 6.5z" />
        <path d="M4.2 8v3.2c0 .9 1.7 1.8 3.8 1.8s3.8-.9 3.8-1.8V8M14 7v3.8" />
      </svg>
    );
  }
  return (
    <svg className={styles.lifePriorityIcon} data-tone="fitness" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" role="presentation">
      <path d="M5 8h6M3.5 5.5v5M12.5 5.5v5M2 6.5v3M14 6.5v3" />
    </svg>
  );
}

export function LifeTodayList({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const { day, isToday, footLabel } = getTodaySchedule(now);
  const next = day.blocks[0];
  const openSchoolItems = schoolDueItems.filter((item) => !item.done);
  const focus = computeFocusWeekHours().toFixed(1);
  const agents = HARNESS_SPECS.filter((h) => h.holoStatus === 'working').length;
  const glances = [
    { id: 'glance-focus', num: focus, unit: ' h', label: 'Focus this week' },
    { id: 'glance-school', num: String(openSchoolItems.length), unit: '', label: 'School items open' },
    { id: 'glance-agents', num: String(agents), unit: '', label: 'Agents running' },
  ];

  return (
    <div className={`${styles.lifeScroll} life-grid`} data-life-pane="today" tabIndex={0} aria-label="Life today items">
      <LifeHome now={now} />
      <div className={`${styles.lifeHero} life-hero`}>
        <div className="life-clock">
          <div className={`${styles.lifeClockTime} life-clock-time`}>{formatLifeClockTime(now)}</div>
          <div className={`${styles.lifeClockDate} life-clock-date`}>{formatLifeClockDate(now)}</div>
        </div>
      <div className={`${styles.lifeGlanceList} life-glance`}>
        {glances.map(({ id, num, unit, label }) => (
          <LifeOption key={id} id={id} label={label} className={`${chamferStyles.chamfer} ${chamferStyles.chMd} ${styles.lifeGlanceStat} life-glance-stat`}>
            <span className={`${styles.lifeGlanceValue} life-glance-value`}>
              {num}
              {unit ? <span className={styles.lifeGlanceUnit}>{unit}</span> : null}
            </span>
            <GlanceIcon id={id} />
            <span className={`${styles.lifeGlanceLabel} life-glance-label`}>{label}</span>
          </LifeOption>
        ))}
      </div>
      </div>
      <div className={`${styles.lifeLabel} ${styles.lifeLabelWithDot} life-widget-title`}>
        <span className={styles.lifeScheduleDot} aria-hidden="true" />
        <span>Schedule</span>
      </div>
      <LifeOption id="class-next" label={next?.course ?? '—'} className={`life-class ${chamferStyles.chamfer} ${chamferStyles.chMd} ${styles.lifeClassCard} ${styles.lifeScheduleRow}`}>
        <span className={styles.lifeClassRow}>
          <span className={styles.lifeRowMeta}>{next ? formatScheduleTime(next.time) : '—'}</span>
          <span className={`${styles.lifeCoursePill} life-course`} data-course-tone={coursePillTone(next?.course)}>{next?.course ?? '—'}</span>
          <span className={`${styles.lifeScheduleKind} life-class-kind`}>{next?.kind ?? '—'}</span>
          {next?.room ? <span className={styles.lifeRowMeta}>{`· ${next.room}`}</span> : null}
        </span>
        <span className={`${styles.lifeWidgetFoot} life-widget-foot`}>{footLabel}</span>
      </LifeOption>
      {day.blocks.slice(1, 3).map((block, index) => (
        <LifeOption
          key={`${block.course}-${block.time}`}
          id={`class-block-${index + 1}`}
          label={block.course}
          className={`life-wide-detail life-detail-row ${chamferStyles.chamfer} ${chamferStyles.chMd} ${styles.lifeScheduleRow}`}
        >
          <span className={styles.lifeRowMeta}>{formatScheduleTime(block.time)}</span>
          <span className={styles.lifeCoursePill} data-course-tone={coursePillTone(block.course)}>{block.course}</span>
          <span className={`${styles.lifeRowText} life-row-text`}>{`${block.kind} · ${block.room}`}</span>
        </LifeOption>
      ))}
      <div className={`${styles.lifeLabel} life-widget-title`}>Due soon</div>
      <div className={`${styles.lifeDueList} life-due`}>
        {openSchoolItems.length === 0 ? (
          <div className="life-muted">No school items open.</div>
        ) : (
          openSchoolItems.slice(0, 4).map((item) => {
            const due = schoolDueDate(item, now);
            const urgency = computeDueUrgency(due, now);
            return (
              <LifeOption
                key={item.id}
                id={`due-${item.id}`}
                label={item.text}
                urgency={urgency.tone}
                className={`life-due-row ${chamferStyles.chamfer} ${chamferStyles.chLg} ${styles.lifeDueCard}`}
              >
                <span className={`${styles.lifeDueDate} life-due-date`} data-urgency={urgency.tone}>
                  <span className={styles.lifeDueMonth}>{urgency.month}</span>
                  <span className={styles.lifeDueDay}>{` ${urgency.day}`}</span>
                </span>
                <span className={styles.lifeDueBody} data-urgency={urgency.tone}>
                  <span className={styles.lifeDueLine1}>
                    <span className={styles.lifeDueBadge} data-urgency={urgency.tone}>{urgency.badge}</span>
                    <span className={`${styles.lifeRowText} life-row-text`}>{item.text}</span>
                  </span>
                  <span className={`${chamferStyles.chamfer} ${styles.lifeCourseTag} life-course-tag`} style={TAG_CUT} data-course-tone={coursePillTone(item.course)}>
                    {item.course}
                  </span>
                </span>
              </LifeOption>
            );
          })
        )}
      </div>
      <div className={`${styles.lifeLabel} life-widget-title`}>Today calendar</div>
      <div className="life-calendar">
        {!isToday ? <div className="life-muted">{`No classes today. ${footLabel}`}</div> : null}
        {day.blocks.length === 0 ? <div className="life-muted">{`No classes today. ${footLabel}`}</div> : null}
        {day.blocks.slice(0, isToday ? 3 : 2).map((block, index) => (
          <LifeOption
            key={`${block.course}-${block.time}`}
            id={index === 0 ? 'class-next' : `cal-${block.course}-${block.time}`}
            label={block.course}
            className="life-calendar-row"
          >
            <span className={`${styles.lifeRowMeta} life-muted`}>{formatScheduleTime(block.time)}</span>
            <span className={styles.lifeCoursePill} data-course-tone={coursePillTone(block.course)}>{block.course}</span>
            <span className={`${styles.lifeRowText} life-row-text`}>{`· ${block.kind}`}</span>
            <span className={`${styles.lifeRowMeta} life-muted`}>{block.room}</span>
          </LifeOption>
        ))}
      </div>
      <div className={`${styles.lifeLabel} life-widget-title`}>Recent</div>
      <div className="life-recent">
        {DEMO_FITNESS_HISTORY.slice(0, 4).map((item) => (
          <LifeOption key={item.title} id={`recent-${item.title}`} label={item.title} className={`life-recent-row ${styles.lifeTwoLine}`}>
            <span className={`${styles.lifeRowText} life-row-text`}>{item.title}</span>
            <span className={`${styles.lifeRowMeta} life-muted`}>{item.meta}</span>
          </LifeOption>
        ))}
      </div>
    </div>
  );
}

export function LifeTodayStrip() {
  const holdings = Object.entries(DEMO_MONEY_PAPER.holdings);
  const paper = holdings.reduce(
    (sum, [symbol, holding]) => {
      const quote = moneyQuote(symbol);
      sum.value += holding.shares * quote.price;
      sum.day += holding.shares * quote.change;
      return sum;
    },
    { value: 0, day: 0 },
  );

  return (
    <>
      <button type="button" className={`${styles.lifeStripCell} life-activity life-widget`} data-life-id="activity" data-life-label="Activity" onClick={() => selectLife('activity')}>
        <span className="life-widget-title">Activity</span>
        <div className={`${styles.lifeRings} life-rings`}>
          <Chart spec={{ kind: 'rings', rings: [...DEMO_ACTIVITY] }} hideSummary classNames={{ rings: 'life-chart-rings chart-rings', ringValues: 'life-chart-ring-values chart-ring-values' }} />
        </div>
      </button>
      <div className={`${styles.lifeStripCell} life-stocks life-widget`}>
        <span className="life-widget-title">Stocks · Paper account</span>
        {holdings.slice(0, 3).map(([symbol, holding]) => {
          const quote = moneyQuote(symbol);
          const series = demoMoneySeries(quote, '1D');
          const latest = series.values[series.values.length - 1] ?? quote.price;
          const change = (latest / series.prevClose - 1) * 100;
          const isUp = change >= 0;
          // The module's class colors the row; the plain one is what tests and styles outside it look for.
          const direction = isUp ? `${styles.isUp} is-up` : `${styles.isDown} is-down`;
          return (
            <LifeOption key={symbol} id={`stock-${symbol}`} label={symbol} className={`${styles.lifeStockRow} life-stock-row`}>
              <strong>{symbol}</strong>
              <span className={`${styles.lifeRowMeta} life-muted`}>
                <span className={styles.lifeStockShares}>{`${holding.shares} sh · `}</span>
                {moneyUsd(holding.shares * latest)}
              </span>
              <svg viewBox="0 0 56 24" width="44" height="20" aria-hidden="true">
                <polyline points={sparklinePoints(series.values)} className={`${styles.lifeStockSparkPath} ${direction} life-stock-spark-path`} />
              </svg>
              <span className={`${styles.lifeStockChange} ${direction} life-stock-change`}>{moneyPct(change)}</span>
            </LifeOption>
          );
        })}
        <div className="life-detail-row">{`Total ${moneyUsd(paper.value)} · Day ${paper.day >= 0 ? '+' : '−'}${moneyUsd(Math.abs(paper.day))}`}</div>
      </div>
    </>
  );
}

export function LifeAthenaBlock() {
  const { schoolDueItems, lifeTasks } = useDomains();
  const { openAthena } = useStation();
  const openSchoolItems = schoolDueItems.filter((item) => !item.done);
  const openLifeTasks = lifeTasks.filter((item) => !item.done);

  return (
    <div className={`${styles.lifeBlock} ${styles.lifeVetaHero} life-athena life-widget`} data-life-id="athena" data-life-label="Veta" onClick={() => selectLife('athena')} role="button" tabIndex={0}>
      <span className={`${styles.lifeVetaEyebrow} life-widget-title`}>Veta</span>
      <div className="life-athena-title">Your day at a glance</div>
      <p className="life-muted">{`${openSchoolItems.length} school items are open. Review your priorities and plan a focus block.`}</p>
      <div className="life-priorities">
        {openLifeTasks.slice(0, 3).map((item) => {
          const { course, rest } = parseLeadingCourseCode(item.text);
          return (
            <div key={item.id} className={`${styles.lifePriorityRow} life-detail-row`}>
              <PriorityIcon course={course} />
              <span className={styles.lifePriorityText}>
                <span className={`${chamferStyles.chamfer} ${chamferStyles.chSm} ${styles.lifePriorityPill}`} data-course-tone={coursePillTone(course)} aria-hidden={!course || undefined}>
                  {course}
                </span>
                <span>{rest}</span>
              </span>
            </div>
          );
        })}
      </div>
      <button type="button" className={`${chamferStyles.chamfer} ${styles.lifeAsk} life-ask`} style={ASK_CUT} onClick={(event) => { event.stopPropagation(); openAthena(); }}>
        <svg className={styles.lifeAskIcon} viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" role="presentation">
          <path d="M8 2.2 9.1 5.4 12.3 6.5 9.1 7.6 8 10.8 6.9 7.6 3.7 6.5 6.9 5.4z" />
          <path d="M12.5 10.5 13 12l1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z" />
        </svg>
        <span>Ask Veta</span>
      </button>
    </div>
  );
}

export function LifeAgentsBlock() {
  const tally = countHarnessStatuses(HARNESS_SPECS);
  return (
    <section className={`${styles.lifeBlock} ${chamferStyles.chamfer} ${chamferStyles.chLg} ${styles.lifeAgentsRoster} life-agents life-widget`} aria-labelledby="life-agents-title">
      <div className={styles.lifeAgentsHead}>
        <h3 id="life-agents-title" className={`${styles.lifeAgentsTitle} life-widget-title`}>Running agents</h3>
        <div className={`${chamferStyles.chamfer} ${chamferStyles.chSm} ${styles.lifeAgentsCapsule}`}>
          <span className={styles.lifeAgentsTally}>
            <span aria-hidden="true">{tally.summary}</span>
            <span className={styles.lifeSrOnly}>{tally.ariaLabel}</span>
          </span>
        </div>
      </div>
      <div className={`${styles.lifeAgentGrid} life-agent-grid`}>
        {HARNESS_SPECS.map((harness) => {
          const statusKey = harness.holoStatus === 'working' ? 'running' : harness.holoStatus === 'attention' ? 'error' : harness.holoStatus;
          return (
            <button key={harness.id} type="button" className={`${chamferStyles.chamfer} ${chamferStyles.chMd} ${styles.lifeAgent} life-agent`} data-status={statusKey} data-life-id={`agent-${harness.id}`} data-life-label={harness.name} onClick={() => selectLife(`agent-${harness.id}`)}>
              <HarnessOrb harness={harness} status={harness.holoStatus === 'attention' ? 'error' : harness.holoStatus} size={20} />
              <span className={`${styles.lifeAgentName} life-agent-name`}>{harness.name}</span>
              <span className={styles.lifeAgentStatusWrap}>
                <span className={styles.lifeAgentDot} data-status={statusKey} aria-hidden="true" />
                <span className="life-agent-status">{statusLabel(harness.holoStatus)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Today's inspector summary: the Veta block, then Running agents. */
export function LifeTodayInspector() {
  return (
    <>
      <LifeAthenaBlock />
      <LifeAgentsBlock />
    </>
  );
}
