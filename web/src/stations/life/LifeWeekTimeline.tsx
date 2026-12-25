import { useState } from 'react';
import { useDomains } from '../../data/domainsStore';
import { LIFE_WEEK_DAYS, getTodaySchedule, type LifePlanItem } from '../../data/life';
import { schoolDueDate } from '../../data/school';
import { selectLife, useLifeSelection } from './lifeSelection';
import styles from './LifeStation.module.css';

export const TL_START = 7 * 60;
export const TL_END = 22 * 60;
const SPAN = TL_END - TL_START;
const HOURS = Array.from({ length: 16 }, (_, i) => 7 + i);

/** Percent of the 7:00-22:00 window for a minutes-of-day value. */
export const tlPct = (minutes: number) => ((minutes - TL_START) / SPAN) * 100;

/** '8:30–9:30a' / '11:30a–2:30p' -> minutes of day. A start with no suffix takes the end's, unless that would put it after the end. */
export function parseBlockTime(time: string): { start: number; end: number } | null {
  const [s = '', e = ''] = time.split('–');
  const m = (t: string, mer: string) => {
    const [h, min = '0'] = t.replace(/[ap]$/, '').split(':');
    const hh = Number(h) % 12;
    return (mer === 'p' ? hh + 12 : hh) * 60 + Number(min);
  };
  const endMer = e.slice(-1);
  if (!/[ap]/.test(endMer)) return null;
  const end = m(e, endMer);
  const startMer = /[ap]$/.test(s) ? s.slice(-1) : endMer;
  let start = m(s, startMer);
  if (start > end && !/[ap]$/.test(s)) start = m(s, startMer === 'p' ? 'a' : 'p');
  return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : null;
}

interface TlItem {
  id: string;
  title: string;
  time: string;
  place: string;
  start: number;
  end: number;
  rowId?: string;
  lane: number;
  lanes: number;
}

/** Side-by-side lanes: each overlapping cluster gets as many lanes as it needs. */
export function assignLanes(items: Omit<TlItem, 'lane' | 'lanes'>[]): TlItem[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: TlItem[] = [];
  let cluster: TlItem[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    cluster.forEach((it) => (it.lanes = laneEnds.length));
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const raw of sorted) {
    if (raw.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= raw.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = raw.end;
    clusterEnd = Math.max(clusterEnd, raw.end);
    cluster.push({ ...raw, lane, lanes: 1 });
  }
  flush();
  return out;
}

const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
/** Minutes of the day as '1:30p', the way the timetable writes it. */
export const clockText = (minutes: number) =>
  `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, '0')}${minutes < 720 ? 'a' : 'p'}`;
const clock = (d: Date) => `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * Today by the hour: the timetable, and the plan when one is given. Due items have no time of day, so they
 * stand above the line. `bare` leaves out the heading where the panel around it already says what day it is.
 */
export function LifeWeekTimeline({
  now,
  plan = [],
  bare = false,
}: {
  now: Date;
  plan?: readonly LifePlanItem[];
  bare?: boolean;
}) {
  const { schoolDueItems } = useDomains();
  const { selectedId } = useLifeSelection();
  const [local, setLocal] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const { day, isToday } = getTodaySchedule(now);
  const weekDay = LIFE_WEEK_DAYS.find(
    (d) => d.id === now.toLocaleDateString('en-US', { weekday: 'short' }),
  );
  // What lies outside the window has no place on the line. It is counted under it, never drawn upside down.
  const raw: Omit<TlItem, 'lane' | 'lanes'>[] = [];
  let outside = 0;
  if (isToday && weekDay) {
    day.blocks.forEach((block, index) => {
      const t = parseBlockTime(block.time);
      if (!t) return;
      const start = Math.max(t.start, TL_START);
      const end = Math.min(t.end, TL_END);
      if (end <= start) {
        outside += 1;
        return;
      }
      raw.push({
        id: `class-${index}`,
        title: block.kind === 'Lecture' ? block.course : `${block.course} ${block.kind}`,
        time: block.time,
        place: block.room,
        start,
        end,
        rowId: `week-${weekDay.id}-${index}`,
      });
    });
  }
  for (const item of plan) {
    const start = Math.max(item.start, TL_START);
    const end = Math.min(item.end, TL_END);
    if (end <= start) {
      outside += 1;
      continue;
    }
    raw.push({
      id: item.id,
      title: item.title,
      time: `${clockText(item.start)}–${clockText(item.end)}`,
      place: item.note,
      start,
      end,
      rowId: item.id,
    });
  }
  const items = assignLanes(raw);
  const dueToday = schoolDueItems.filter(
    (item) => !item.done && schoolDueDate(item, now)?.toDateString() === now.toDateString(),
  );
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowVisible = nowMin >= TL_START && nowMin <= TL_END;
  const shown = hover ?? focus;
  const detail = items.find((i) => i.id === shown);
  const isSelected = (i: TlItem) => (i.rowId ? selectedId === i.rowId : local === i.id);

  const when = (item: TlItem) =>
    item.end <= nowMin ? 'past' : item.start <= nowMin ? 'now' : 'ahead';

  return (
    <section
      className={`${styles.timeline} life-week-timeline`}
      data-testid="life-week-timeline"
      aria-label="Today by the hour"
    >
      {bare ? null : (
        <header className={styles.timelineHead}>
          <h2>Today</h2>
          <span className={styles.muted}>
            {now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
          </span>
        </header>
      )}
      {dueToday.length > 0 ? (
        <div className={styles.timelineDue} data-testid="life-timeline-due">
          <span aria-hidden="true">◇</span>
          <span>Due today</span>
          {dueToday.slice(0, 3).map((item) => (
            <span
              key={item.id}
              className={styles.timelineDueItem}
              title={`${item.course} · ${item.text}`}
            >{`${item.course} · ${item.text}`}</span>
          ))}
          {dueToday.length > 3 ? <span>{`+${dueToday.length - 3} more`}</span> : null}
        </div>
      ) : null}
      {outside ? (
        <div className={styles.muted} data-testid="life-timeline-outside">
          {`${outside} ${outside === 1 ? 'item is' : 'items are'} before 7a or after 10p`}
        </div>
      ) : null}
      {items.length === 0 && dueToday.length === 0 && outside === 0 ? (
        <div className={styles.muted}>Nothing scheduled today</div>
      ) : null}
      <div className={styles.timelineGrid} data-testid="life-timeline-grid">
        <div className={styles.timelineTrack} data-testid="life-timeline-track">
          {HOURS.map((h) => (
            <div
              key={h}
              className={styles.timelineHour}
              data-hour={h}
              data-covered={(nowVisible && Math.abs(h * 60 - nowMin) < 30) || undefined}
              style={{ top: `${tlPct(h * 60)}%` }}
            >
              <span>{hourLabel(h)}</span>
            </div>
          ))}
          {items.map((item) => {
            const range = `${item.time} · ${item.place}`;
            return (
              <button
                key={item.id}
                type="button"
                className={styles.timelineBlock}
                data-testid={`life-timeline-block-${item.id}`}
                data-start={item.start}
                data-end={item.end}
                data-when={when(item)}
                aria-pressed={isSelected(item)}
                aria-label={`${item.title}, ${item.time}, ${item.place}${when(item) === 'now' ? ', now' : ''}`}
                title={`${item.title}, ${range}`}
                aria-describedby={detail?.id === item.id ? 'life-timeline-detail' : undefined}
                style={{
                  top: `${tlPct(item.start)}%`,
                  height: `${tlPct(item.end) - tlPct(item.start)}%`,
                  left: `calc(var(--tl-label) + (100% - var(--tl-label)) * ${item.lane / item.lanes})`,
                  width: `calc((100% - var(--tl-label)) / ${item.lanes})`,
                }}
                onMouseEnter={() => setHover(item.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setFocus(item.id)}
                onBlur={() => setFocus(null)}
                onClick={() => (item.rowId ? selectLife(item.rowId) : setLocal(item.id))}
              >
                <span className={styles.timelineLines}>
                  <span className={styles.timelineTitle}>{item.title}</span>
                  {/* The dot stays with the place when the words wrap. */}
                  <span className={styles.timelineMeta}>{`${item.time} ·\u00a0${item.place}`}</span>
                </span>
              </button>
            );
          })}
          {detail ? (
            <div
              id="life-timeline-detail"
              role="tooltip"
              className={styles.timelineDetail}
              data-testid="life-timeline-detail"
              style={
                tlPct(detail.start) < 50
                  ? { top: `${tlPct(detail.end)}%` }
                  : { bottom: `${100 - tlPct(detail.start)}%` }
              }
            >
              <strong>{detail.title}</strong>
              <span>{detail.time}</span>
              <span>{detail.place}</span>
            </div>
          ) : null}
          {nowVisible ? (
            <div
              className={styles.timelineNow}
              data-testid="life-timeline-now"
              style={{ top: `${tlPct(nowMin)}%` }}
              aria-hidden="true"
            >
              <span>{clock(now)}</span>
            </div>
          ) : null}
        </div>
      </div>
      {nowVisible ? (
        <span
          className="sr-only"
          data-testid="life-timeline-now-label"
        >{`Now, ${clock(now)}`}</span>
      ) : null}
    </section>
  );
}
