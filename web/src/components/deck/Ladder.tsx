import { isKnown, roundUp, say, scaleText, share, whole, type Format } from './format';
import { Frame, Verdict } from './Frame';
import { TONE_COLOR, type Range, type Reading, type Signal } from './types';
import styles from './Ladder.module.css';

export interface LadderRow {
  id: string;
  label: string;
  value: Reading;
  /** The second bar of a pair, for example the week before. */
  pair?: Reading;
  target?: Reading;
  usual?: Range | null;
  signal?: Signal;
}

function scaleEnd(rows: readonly LadderRow[]): number {
  let top = 0;
  for (const row of rows) {
    for (const value of [row.value, row.pair, row.target, row.usual?.[1]]) {
      if (isKnown(value) && value > top) top = value;
    }
  }
  return roundUp(top);
}

/** The labels of the scale. The middle one goes when its words are not half of the end. */
function scaleLabels(end: number, format: Format): string[] {
  const digits = (text: string) => parseFloat(text.replace(/[^\d.]/g, ''));
  const last = scaleText(end, format);
  const middle = scaleText(end / 2, format);
  const half = Math.abs(digits(middle) * 2 - digits(last)) <= digits(last) * 1e-6;
  return half ? ['0', middle, last] : ['0', last];
}

const percent = (value: number, max: number) => `${(share(value, 0, max) * 100).toFixed(3)}%`;

function Bars({ row, max, paired }: { row: LadderRow; max: number; paired: boolean }) {
  const { value, pair, target, usual } = row;
  const height = paired ? 16 : 12;
  return (
    <svg className={styles.bars} height={height} data-known={isKnown(value)}>
      {usual ? (
        <g className={styles.usual}>
          <rect
            x={percent(usual[0], max)}
            width={percent(usual[1] - usual[0], max)}
            y="0"
            height={height}
          />
          <line x1={percent(usual[0], max)} x2={percent(usual[0], max)} y1="0" y2={height} />
          <line x1={percent(usual[1], max)} x2={percent(usual[1], max)} y1="0" y2={height} />
        </g>
      ) : null}
      <line className={styles.track} x1="0" x2="100%" y1="6" y2="6" />
      {isKnown(value) ? (
        <rect
          className={styles.bar}
          y="4"
          height="4"
          width={percent(value, max)}
          style={{ fill: TONE_COLOR[row.signal?.tone ?? 'ok'] }}
        />
      ) : null}
      {paired && isKnown(pair) ? (
        <rect className={styles.pair} y="11" height="2" width={percent(pair, max)} />
      ) : null}
      {isKnown(target) ? (
        <rect className={styles.target} x={percent(target, max)} y="0" width="2" height={height} />
      ) : null}
    </svg>
  );
}

/** Thin bars on one scale, one line for each thing that is compared. */
export function Ladder({
  label,
  rows,
  max,
  unit = '',
  format = whole,
  names = ['now', 'before'],
}: {
  label: string;
  rows: readonly LadderRow[];
  /** End of the scale. Without it the scale ends at a round number above the largest value. */
  max?: number;
  unit?: string;
  format?: Format;
  /** What the two bars of a pair are. */
  names?: readonly [string, string];
}) {
  const end = max ?? scaleEnd(rows);
  const paired = rows.some((row) => row.pair !== undefined);
  const hasTarget = rows.some((row) => isKnown(row.target));
  const hasUsual = rows.some((row) => row.usual);
  const known = rows.some((row) => isKnown(row.value) || isKnown(row.pair));
  return (
    <Frame
      label={label}
      text={
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">{names[0]}</th>
              {paired ? <th scope="col">{names[1]}</th> : null}
              {hasTarget ? <th scope="col">target</th> : null}
              {hasUsual ? <th scope="col">usual</th> : null}
              <th scope="col">state</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td>{say(row.value, unit, format)}</td>
                {paired ? <td>{say(row.pair, unit, format)}</td> : null}
                {hasTarget ? (
                  <td>{isKnown(row.target) ? say(row.target, unit, format) : 'none'}</td>
                ) : null}
                {hasUsual ? (
                  <td>
                    {row.usual
                      ? `${format(row.usual[0])} to ${say(row.usual[1], unit, format)}`
                      : 'none'}
                  </td>
                ) : null}
                <td>{row.signal?.word ?? 'not judged'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className={styles.ladder} aria-hidden="true">
        {rows.map((row) => (
          <div key={row.id} className={styles.row}>
            <span className={styles.name} title={row.label}>
              {row.label}
            </span>
            <Bars row={row} max={end} paired={paired} />
            <span className={styles.value} data-known={isKnown(row.value)}>
              {say(row.value, unit, format)}
            </span>
            {row.signal && row.signal.tone !== 'ok' ? (
              <span className={styles.signal}>
                <Verdict signal={row.signal} />
              </span>
            ) : null}
          </div>
        ))}
        {known ? (
          <div className={styles.scale}>
            {scaleLabels(end, format).map((text) => (
              <span key={text}>{text}</span>
            ))}
          </div>
        ) : null}
        {paired || hasTarget || hasUsual ? (
          <div className={styles.key}>
            {paired ? <span data-mark="value">{names[0]}</span> : null}
            {paired ? <span data-mark="pair">{names[1]}</span> : null}
            {hasTarget ? <span data-mark="target">target</span> : null}
            {hasUsual ? <span data-mark="usual">usual</span> : null}
          </div>
        ) : null}
      </div>
    </Frame>
  );
}
