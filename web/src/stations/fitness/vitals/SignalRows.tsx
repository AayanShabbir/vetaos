import { memo, useMemo, useRef, type KeyboardEvent } from 'react';
import { Panel } from '../../../components/kit/kit';
import type { Signal, SignalId, SourceState } from './contract';
import { NAMES, STATE_WORD, WINDOW_DAYS, dayNumber, dotPath, linePath, say, scaleFor, shortDay, shortReason, slots } from './model';
import { Reading, SourceTag, StateMark, type Tone } from './marks';
import styles from './Vitals.module.css';

export function SignalRows({
  signals,
  end,
  source,
  toneOf,
  chosen,
  onChoose,
}: {
  signals: readonly Signal[];
  end: string;
  source: SourceState;
  toneOf: (signal: Signal) => Tone;
  chosen: SignalId;
  onChoose: (id: SignalId) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const now = signals.findIndex((s) => s.id === chosen);
    const last = signals.length - 1;
    const next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const signal = signals[Math.min(last, Math.max(0, next))]!;
    onChoose(signal.id);
    list.current?.querySelector<HTMLButtonElement>(`[data-signal="${signal.id}"]`)?.focus();
  };
  return (
    <Panel
      className={styles.rowsPanel}
      title="Signals"
      meta={`Last ${WINDOW_DAYS} days, band is your usual`}
      aria-label="Signals"
      actions={<SourceTag state={source} />}
    >
      <ul ref={list} className={styles.rows} onKeyDown={onKeyDown}>
        {signals.map((signal) => (
          <li key={signal.id}>
            <SignalRow
              signal={signal}
              end={end}
              tone={toneOf(signal)}
              chosen={signal.id === chosen}
              onChoose={onChoose}
            />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const SignalRow = memo(function SignalRow({
  signal,
  end,
  tone,
  chosen,
  onChoose,
}: {
  signal: Signal;
  end: string;
  tone: Tone;
  chosen: boolean;
  onChoose: (id: SignalId) => void;
}) {
  const { id, latest, state } = signal;
  const reason = shortReason(signal);
  return (
    <button
      type="button"
      className={styles.row}
      data-signal={id}
      aria-label={`${NAMES[id]}: ${latest ? `${say(id, latest.value)} on ${shortDay(latest.day)}` : 'no value'}, ${STATE_WORD[state]}, ${reason}`}
      aria-current={chosen ? 'true' : undefined}
      tabIndex={chosen ? 0 : -1}
      onClick={() => onChoose(id)}
    >
      <span className={styles.rowName}>{NAMES[id]}</span>
      <Reading className={styles.rowValue} value={latest ? say(id, latest.value) : null} />
      <Spark signal={signal} end={end} />
      <StateMark state={state} tone={tone} />
      <span className={styles.rowWhy}>{reason}</span>
      <span className={styles.rowDay}>{latest ? shortDay(latest.day) : 'no day'}</span>
    </button>
  );
});

function Spark({ signal, end }: { signal: Signal; end: string }) {
  const { path, dots, band, last } = useMemo(() => {
    const values = slots(signal.series, dayNumber(end) - WINDOW_DAYS + 1, WINDOW_DAYS);
    const { y } = scaleFor(signal, values);
    const { baseline } = signal;
    const at = values.reduce<number>((found, v, i) => (v === null ? found : i), -1);
    return {
      path: linePath(values, y),
      dots: dotPath(values, y),
      band: baseline ? { y: y(baseline.high), height: y(baseline.low) - y(baseline.high) } : null,
      last: at < 0 ? null : `M${at + 0.5} ${y(values[at]!)}h0.01`,
    };
  }, [signal, end]);
  return (
    <span className={styles.spark} aria-hidden="true">
      <svg viewBox={`0 0 ${WINDOW_DAYS} 100`} preserveAspectRatio="none">
        {band ? <rect className={styles.band} x="0" width={WINDOW_DAYS} {...band} /> : null}
        <path className={styles.line} d={path} />
        <path className={styles.dots} d={dots} />
        {last ? <path className={styles.lastDot} d={last} /> : null}
      </svg>
      <span className={styles.cursor} />
      {last ? null : <span className={styles.sparkNone}>no data</span>}
    </span>
  );
}
