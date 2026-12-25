import { isKnown, NOT_KNOWN, say, sayScale, scaleText, share, whole, type Format } from './format';
import { changeText, type Change } from './BigNumber';
import { Frame } from './Frame';
import { Tick } from './Tick';
import { TONE_COLOR, type Range, type Reading, type Signal } from './types';
import styles from './Dial.module.css';

const START = 150;
const SWEEP = 240;
const TICKS = 40;

function point(part: number, radius: number): string {
  const angle = ((START + part * SWEEP) * Math.PI) / 180;
  return `${(100 + radius * Math.cos(angle)).toFixed(2)} ${(100 + radius * Math.sin(angle)).toFixed(2)}`;
}

function arc(radius: number, from = 0, to = 1): string {
  const large = (to - from) * SWEEP > 180 ? 1 : 0;
  return `M${point(from, radius)}A${radius} ${radius} 0 ${large} 1 ${point(to, radius)}`;
}

const TRACK = arc(80);
const EDGE = arc(88);
const tickPath = (pick: (index: number) => boolean, length: number) =>
  Array.from({ length: TICKS + 1 }, (_, index) =>
    pick(index) ? `M${point(index / TICKS, 88)}L${point(index / TICKS, 88 - length)}` : '',
  ).join('');
const MINOR = tickPath((index) => index % 5 !== 0, 3);
const MAJOR = tickPath((index) => index % 5 === 0, 6);

/** An arc gauge: where a value stands between the two ends of its scale. */
export function Dial({
  label,
  value,
  min = 0,
  max,
  unit = '',
  format = whole,
  target,
  usual,
  trend,
  signal,
}: {
  label: string;
  value: Reading;
  min?: number;
  max: number;
  unit?: string;
  format?: Format;
  target?: Reading;
  usual?: Range | null;
  trend?: Change;
  signal?: Signal;
}) {
  const known = isKnown(value);
  const part = known ? share(value, min, max) : 0;
  const outside = !known
    ? null
    : value > max
      ? 'above the scale'
      : value < min
        ? 'below the scale'
        : null;
  const trendWords = trend ? changeText(trend, unit, format) : null;
  const words = [
    known ? say(value, unit, format) : NOT_KNOWN,
    outside,
    `scale ${scaleText(min, format)} to ${sayScale(max, unit, format)}`,
    isKnown(target) ? `target ${say(target, unit, format)}` : null,
    usual ? `usual ${format(usual[0])} to ${say(usual[1], unit, format)}` : null,
    trendWords,
  ];
  return (
    <Frame label={label} signal={signal} text={words.filter(Boolean).join(', ')}>
      <div className={styles.dial} aria-hidden="true">
        <svg viewBox="4 4 192 142" className={styles.gauge}>
          <path className={styles.edge} d={EDGE + MINOR} />
          <path className={styles.major} d={MAJOR} />
          {usual ? (
            <path
              className={styles.usual}
              d={arc(74, share(usual[0], min, max), share(usual[1], min, max))}
            />
          ) : null}
          <path className={styles.track} data-known={known} d={TRACK} />
          {known ? (
            <path
              className={styles.value}
              d={TRACK}
              pathLength={100}
              strokeDasharray={`${(part * 100).toFixed(3)} 200`}
              style={{ stroke: TONE_COLOR[signal?.tone ?? 'ok'] }}
            />
          ) : null}
          {isKnown(target) ? (
            <path
              className={styles.target}
              d={`M${point(share(target, min, max), 74)}L${point(share(target, min, max), 95)}`}
            />
          ) : null}
        </svg>
        <span className={styles.figure}>
          <Tick value={value} unit={unit === '%' ? '%' : ''} format={format} />
        </span>
        {known && unit && unit !== '%' ? <span className={styles.unit}>{unit}</span> : null}
        <span className={styles.ends}>
          <span>{scaleText(min, format)}</span>
          <span>{scaleText(max, format)}</span>
        </span>
      </div>
      <div className={styles.notes} aria-hidden="true">
        {outside ? <span>{outside}</span> : null}
        {isKnown(target) ? <span>target {say(target, unit, format)}</span> : null}
        {trendWords ? <span>{trendWords}</span> : null}
      </div>
    </Frame>
  );
}
