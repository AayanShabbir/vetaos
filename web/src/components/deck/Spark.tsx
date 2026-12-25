import { isKnown, say, whole, type Format } from './format';
import { Frame } from './Frame';
import { useWidth } from './hooks';
import { Tick } from './Tick';
import type { Range, Reading } from './types';
import styles from './Spark.module.css';

/** One path. A missing reading lifts the pen, and a reading between two gaps becomes a short dash. */
export function sparkPath(
  values: readonly Reading[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = '';
  let pen = false;
  values.forEach((value, index) => {
    if (!isKnown(value)) {
      pen = false;
      return;
    }
    const at = `${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
    if (pen) path += `L${at}`;
    else path += isKnown(values[index + 1]) ? `M${at}` : `M${at}m-1 0h2`;
    pen = true;
  });
  return path;
}

export function Spark({
  label,
  values,
  unit = '',
  format = whole,
  usual,
  over,
  height = 40,
}: {
  label: string;
  /** Oldest first. Null for a reading that is missing. */
  values: readonly Reading[];
  unit?: string;
  format?: Format;
  /** The usual range, as a band behind the line. */
  usual?: Range | null;
  /** The time the line covers, for example "24 h". */
  over?: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(160);
  const last = values.length ? (values[values.length - 1] ?? null) : null;
  let low = Infinity;
  let high = -Infinity;
  let missing = 0;
  for (const value of values) {
    if (!isKnown(value)) missing += 1;
    else {
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  const any = low <= high;
  const floor = Math.min(low, usual?.[0] ?? Infinity);
  const ceiling = Math.max(high, usual?.[1] ?? -Infinity);
  const room = ceiling - floor || 1;
  const x = (index: number) =>
    values.length > 1 ? 2 + (index / (values.length - 1)) * (width - 6) : width - 4;
  const y = (value: number) => 4 + (1 - (value - floor) / room) * (height - 8);
  const facts = any
    ? [`low ${format(low)}`, `high ${format(high)}`, missing ? `${missing} missing` : null]
    : [];
  return (
    <Frame
      label={label}
      value={<Tick label="last" value={last} unit={unit} format={format} />}
      text={[
        any ? null : 'no readings',
        ...facts,
        usual ? `usual ${format(usual[0])} to ${say(usual[1], unit, format)}` : null,
        over ? `over ${over}` : null,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <div ref={ref} aria-hidden="true">
        <svg className={styles.spark} width={width} height={height} data-known={any}>
          {usual ? (
            <g className={styles.usual}>
              <rect
                x="0"
                width={width}
                y={y(usual[1])}
                height={Math.max(1, y(usual[0]) - y(usual[1]))}
              />
              <line x1="0" x2={width} y1={y(usual[1])} y2={y(usual[1])} />
              <line x1="0" x2={width} y1={y(usual[0])} y2={y(usual[0])} />
            </g>
          ) : null}
          <line className={styles.base} x1="0" x2={width} y1={height - 0.5} y2={height - 0.5} />
          {any ? <path className={styles.line} d={sparkPath(values, x, y)} /> : null}
          {isKnown(last) ? (
            <rect
              className={styles.last}
              x={Math.round(x(values.length - 1)) - 2}
              y={Math.round(y(last)) - 2}
              width="5"
              height="5"
            />
          ) : null}
        </svg>
        <div className={styles.facts}>
          {any ? (
            facts.map((fact) => (fact ? <span key={fact}>{fact}</span> : null))
          ) : (
            <span>no readings</span>
          )}
          {over ? <span className={styles.over}>{over}</span> : null}
        </div>
      </div>
    </Frame>
  );
}
