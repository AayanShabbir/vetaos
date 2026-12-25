import { useMemo } from 'react';
import { Btn, Segments } from '../../../components/kit/kit';
import type { Signal, Source } from './contract';
import {
  NAMES,
  STATE_WORD,
  TREND_DAYS,
  USUAL_DAYS,
  WINDOW_DAYS,
  YEAR_DAYS,
  against,
  dayFrom,
  dayNumber,
  dotPath,
  gaps,
  linePath,
  longDay,
  say,
  sayChange,
  sayRange,
  scaleFor,
  shortDay,
  slotX,
  slots,
  ticks,
  trendLine,
} from './model';
import { DayPlot, type DayView } from './DayPlot';
import { Reading, StateMark, type Tone } from './marks';
import { Frame } from './Frame';
import styles from './Vitals.module.css';

/** What one day says, in words. The usual range is of today, so for an old day it says "now". */
export function dayText(signal: Signal, day: string): string {
  const found = signal.series.find((p) => p.day === day);
  if (!found) return `${longDay(day)}: no data`;
  const state = against(found.value, signal);
  const old = signal.latest && dayNumber(signal.latest.day) - dayNumber(day) > USUAL_DAYS ? ' now' : '';
  const where =
    state === 'unknown' ? 'usual not known' : `${state === 'usual' ? '' : `${STATE_WORD[state]} `}usual${old}`;
  return `${longDay(day)}: ${say(signal.id, found.value)}, ${where}`;
}

export function SignalView({
  signal,
  view,
  source,
  tone,
  day,
  onDay,
  long,
  onLong,
  onPage,
}: {
  signal: Signal;
  view: DayView;
  source: Source;
  tone: Tone;
  day: string | null;
  onDay: (day: string) => void;
  long: boolean;
  onLong: (long: boolean) => void;
  /** Minus one is a whole view earlier, plus one a whole view later. */
  onPage: (step: -1 | 1) => void;
}) {
  const { id, latest, baseline, state, trend, why } = signal;
  const { first, last, start, length } = view;
  const plot = useMemo(() => {
    const values = slots(signal.series, start, length);
    const scale = scaleFor(signal, values);
    return {
      values,
      scale,
      path: linePath(values, scale.y),
      dots: dotPath(values, scale.y),
      holes: gaps(values),
      marks: ticks(scale.low, scale.high),
      trend: trendLine(signal),
    };
  }, [signal, start, length]);
  const { y } = plot.scale;
  const shown = Math.max(first, dayNumber(day ?? latest?.day ?? dayFrom(last)));
  const text = dayText(signal, dayFrom(shown));
  const index = shown - start;
  const known = signal.series.length > 0;
  const trendShows = plot.trend && plot.trend.to >= start && plot.trend.from < start + length;
  const total = last - first + 1;
  const atStart = start <= first;
  const atEnd = start + length > last;

  return (
    <Frame
      className={styles.view}
      title={NAMES[id]}
      aria-label={`${NAMES[id]}, large view`}
      meta={
        <span className={styles.legend} aria-hidden="true">
          {baseline ? (
            <>
              <i data-key="band" /> usual <i data-key="middle" /> middle
            </>
          ) : null}
          {trendShows ? (
            <>
              <i data-key="trend" /> trend
            </>
          ) : null}
        </span>
      }
      source={source}
      missing={known ? null : 'No readings of it in this file'}
    >
      <dl className={styles.facts}>
        <div>
          <dt>Last value{latest ? `, ${shortDay(latest.day)}` : ''}</dt>
          <dd>
            <Reading key={id} className={styles.bigValue} value={latest ? say(id, latest.value) : null} />
            <StateMark state={state} tone={tone} />
          </dd>
        </div>
        <div>
          <dt>Your usual</dt>
          <dd>{baseline ? sayRange(id, baseline.low, baseline.high) : 'Not known'}</dd>
          <dd className={styles.second}>
            {baseline ? `middle ${say(id, baseline.median)}, ${baseline.days} days` : 'none in the file'}
          </dd>
        </div>
        <div>
          <dt>{TREND_DAYS}-day trend</dt>
          <dd>{trend === null ? 'Not known' : sayChange(id, trend)}</dd>
          <dd className={styles.second}>{trend === null ? 'none in the file' : `over ${TREND_DAYS} days`}</dd>
        </div>
      </dl>
      <p className={styles.why}>{why}</p>
      <DayPlot
        label={`${NAMES[id]}, day`}
        text={text}
        view={view}
        shown={shown}
        picked={day !== null}
        onDay={onDay}
        side={
          known
            ? plot.marks.map((v) => (
                <span key={v} style={{ top: `${y(v)}%` }}>
                  {v.toLocaleString('en-US')}
                </span>
              ))
            : null
        }
      >
        <svg viewBox={`0 0 ${length} 100`} preserveAspectRatio="none" aria-hidden="true">
          {known ? plot.marks.map((v) => <path key={v} className={styles.grid} d={`M0 ${y(v)}H${length}`} />) : null}
          {baseline ? (
            <>
              <rect
                className={styles.band}
                x="0"
                width={length}
                y={y(baseline.high)}
                height={y(baseline.low) - y(baseline.high)}
              />
              <path className={styles.middle} d={`M0 ${y(baseline.median)}H${length}`} />
            </>
          ) : null}
          <path className={styles.line} d={plot.path} />
          <path className={styles.dots} d={plot.dots} />
          {plot.trend && trendShows ? (
            <path
              className={styles.trend}
              d={`M${plot.trend.from - start} ${y(plot.trend.low)}L${plot.trend.to - start + 1} ${y(plot.trend.high)}`}
            />
          ) : null}
        </svg>
        {plot.holes.map((hole) => (
          <span
            key={hole.from}
            className={styles.hole}
            aria-hidden="true"
            style={{ left: `${(hole.from / length) * 100}%`, width: `${(hole.length / length) * 100}%` }}
          >
            {hole.length / length > 0.07 ? <span>no data</span> : null}
          </span>
        ))}
        {plot.values[index] != null ? (
          <span
            className={styles.cursorDot}
            aria-hidden="true"
            style={{ left: `${slotX(index, length)}%`, top: `${y(plot.values[index])}%` }}
          />
        ) : null}
      </DayPlot>
      <div className={styles.readout}>
        <p>{text}</p>
        {total > WINDOW_DAYS ? (
          <div className={styles.viewKeys}>
            <Btn icon aria-label="Earlier days" aria-disabled={atStart} onClick={() => atStart || onPage(-1)}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m10 3-5 5 5 5" />
              </svg>
            </Btn>
            <Segments
              ariaLabel="Days on the screen"
              value={long ? 'long' : 'short'}
              onSelect={(next) => onLong(next === 'long')}
              options={[
                { value: 'short', label: `${WINDOW_DAYS} days` },
                { value: 'long', label: total >= YEAR_DAYS ? '1 year' : 'All' },
              ]}
            />
            <Btn icon aria-label="Later days" aria-disabled={atEnd} onClick={() => atEnd || onPage(1)}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m6 3 5 5-5 5" />
              </svg>
            </Btn>
          </div>
        ) : null}
      </div>
    </Frame>
  );
}
