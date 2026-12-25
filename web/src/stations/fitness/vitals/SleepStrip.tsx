import { useMemo } from 'react';
import { Panel } from '../../../components/kit/kit';
import type { Signal, SourceState } from './contract';
import { WINDOW_DAYS, against, dayFrom, dayNumber, sayRange, slots } from './model';
import { DayPlot, type DayView } from './DayPlot';
import { dayText } from './SignalView';
import { SourceTag } from './marks';
import styles from './Vitals.module.css';

/** Nights on the same days as the large view above it. Outside the usual a bar is hollow. */
export function SleepStrip({
  signal,
  view,
  source,
  day,
  onDay,
}: {
  signal: Signal;
  view: DayView;
  source: SourceState;
  day: string | null;
  onDay: (day: string) => void;
}) {
  const { first, last, start, length } = view;
  const values = useMemo(() => slots(signal.series, start, length), [signal, start, length]);
  const { baseline } = signal;
  const known = signal.series.length > 0;
  const top = Math.max(9, baseline?.high ?? 0, ...values.map((v) => v ?? 0)) * 1.05;
  const y = (hours: number) => 100 - (hours / top) * 100;
  const shown = Math.max(first, dayNumber(day ?? signal.latest?.day ?? dayFrom(last)));
  const text = dayText(signal, dayFrom(shown));
  // A hollow bar needs a few pixels. With a year on the screen it is brighter instead.
  const thin = length > WINDOW_DAYS;

  return (
    <Panel
      className={styles.sleep}
      title="Nights"
      meta={baseline ? `usual ${sayRange('sleep_hours', baseline.low, baseline.high)}` : 'usual not known'}
      aria-label="Nights"
      actions={<SourceTag state={known ? source : 'unknown'} />}
    >
      <DayPlot
        label="Sleep, night"
        text={text}
        view={view}
        shown={shown}
        picked={day !== null}
        onDay={onDay}
        side={[0, 4, 8].map((h) => (
          <span key={h} style={{ top: `${y(h)}%` }}>
            {h} h
          </span>
        ))}
      >
        <svg viewBox={`0 0 ${length} 100`} preserveAspectRatio="none" aria-hidden="true">
          {baseline ? (
            <rect
              className={styles.band}
              x="0"
              width={length}
              y={y(baseline.high)}
              height={y(baseline.low) - y(baseline.high)}
            />
          ) : null}
          {values.map((hours, i) => {
            if (hours === null) return <path key={i} className={styles.noNight} d={`M${i + 0.5} 100V94`} />;
            const outside = ['above', 'below'].includes(against(hours, signal));
            return (
              <rect
                key={i}
                className={outside ? (thin ? styles.nightOutThin : styles.nightOut) : styles.night}
                x={thin ? i : i + 0.2}
                width={thin ? 1 : 0.6}
                y={y(hours)}
                height={100 - y(hours)}
              />
            );
          })}
        </svg>
        {known ? null : <span className={styles.sparkNone}>no data</span>}
      </DayPlot>
      <div className={styles.readout}>
        <p>{text}</p>
        {baseline ? (
          <span className={styles.legend} aria-hidden="true">
            <i data-key="night" /> usual <i data-key={thin ? 'bright' : 'out'} /> outside
          </span>
        ) : null}
      </div>
    </Panel>
  );
}
