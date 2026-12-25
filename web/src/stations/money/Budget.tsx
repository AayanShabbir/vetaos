import { StateChip } from '../../components/kit/kit';
import { whole } from '../../components/deck';
import { Frame } from '../../components/deck/Frame';
import { useBox } from './Plot';
import { UNIT, type BudgetRow, type Subscription } from './sample';
import styles from './Graphics.module.css';

/** The scale runs a little past the limit, so that overspending has somewhere to go. */
const END = 1.15;

/** Against today's pace, in words, and short for a narrow panel. */
function verdict(
  row: BudgetRow,
  pace: number,
): { tone: 'ok' | 'wait'; word: string; short: string } {
  const by = Math.round(row.spent - row.limit * pace);
  if (row.once) return { tone: 'ok', word: 'paid, once a month', short: 'paid' };
  if (row.spent > row.limit) {
    const over = whole(row.spent - row.limit);
    return { tone: 'wait', word: `${over} over the limit`, short: `${over} over` };
  }
  if (by === 0) return { tone: 'ok', word: 'on pace', short: 'on pace' };
  return by > 0
    ? { tone: 'wait', word: `${whole(by)} ahead of pace`, short: `${whole(by)} ahead` }
    : { tone: 'ok', word: `${whole(-by)} behind pace`, short: `${whole(-by)} behind` };
}

/**
 * One rail for each category, from nothing to its own limit, with one mark for today's pace through all
 * of them. The deck's Ladder puts all rows on one scale and has no pace mark, so this is its own part.
 */
export function BudgetLadder({
  rows,
  day,
  days,
}: {
  rows: readonly BudgetRow[] | null;
  day: number;
  days: number;
}) {
  const label = 'Budget by category';
  if (!rows) {
    return (
      <Frame label={label} className={styles.fill} text="No budget was read.">
        <div className={styles.noRails} aria-hidden="true">
          {[0, 1, 2, 3, 4].map((line) => (
            <span key={line} />
          ))}
          <em>no categories to draw</em>
        </div>
      </Frame>
    );
  }
  const pace = day / days;
  return (
    <Frame
      label={label}
      className={styles.fill}
      text={
        <table>
          <caption>Budget by category, in {UNIT}</caption>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td>
                  {whole(row.spent)} of {whole(row.limit)}, {verdict(row, pace).word}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className={styles.rails} aria-hidden="true">
        <div className={styles.railTop}>
          <span />
          <span className={styles.railScale}>
            <span style={{ left: `${(pace / END) * 100}%` }} data-mark="pace">
              pace, day {day}
            </span>
            <span style={{ left: `${100 / END}%` }}>limit</span>
          </span>
        </div>
        {rows.map((row) => {
          const { tone, word, short } = verdict(row, pace);
          const part = row.limit > 0 ? row.spent / row.limit : 0;
          return (
            <div key={row.id} className={styles.rail} data-tone={tone}>
              <span className={styles.railName}>{row.label}</span>
              <span className={styles.railTrack}>
                <i className={styles.rungs} style={{ width: `${100 / END}%` }} />
                <i
                  className={styles.railBar}
                  style={{ width: `${(Math.min(part, END) / END) * 100}%` }}
                />
                <i className={styles.railLimit} style={{ left: `${100 / END}%` }} />
                <i className={styles.railPace} style={{ left: `${(pace / END) * 100}%` }} />
              </span>
              <span className={styles.railSum}>
                <b>{whole(row.spent)}</b> / {whole(row.limit)}
              </span>
              <span className={styles.railWord}>
                <StateChip tone={tone}>{word}</StateChip>
              </span>
              <span className={styles.railShort}>
                <StateChip tone={tone}>{short}</StateChip>
              </span>
            </div>
          );
        })}
      </div>
    </Frame>
  );
}

const REACH = 30;
const RINGS = [7, 14, 21, 30];

/** Renewals come in from the rim: the closer to the centre, the sooner. A bigger mark costs more. */
export function SubscriptionRadar({ items }: { items: readonly Subscription[] | null }) {
  const [ref, { width, height }] = useBox<HTMLDivElement>(200, 200);
  const label = 'Subscriptions';
  const size = Math.max(96, Math.min(width, height));
  const middle = size / 2;
  const out = middle - 14;
  const radius = (days: number) => 10 + (Math.min(days, REACH) / REACH) * (out - 10);
  const list = [...(items ?? [])].sort((a, b) => a.due - b.due);
  const most = Math.max(...list.map((item) => item.monthly), 1);
  const spots = list.map((item, index) => {
    const angle = (index / Math.max(1, list.length)) * 2 * Math.PI - Math.PI / 3;
    const far = radius(item.due);
    return {
      ...item,
      x: middle + far * Math.cos(angle),
      y: middle + far * Math.sin(angle),
      half: 3 + Math.sqrt(item.monthly / most) * (size > 260 ? 8 : 5),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
    };
  });
  const sum = list.reduce((total, item) => total + item.monthly, 0);
  return (
    <Frame
      label={label}
      className={styles.fill}
      text={
        items
          ? `${list.length} subscriptions, ${whole(sum)} ${UNIT} a month.`
          : 'No subscriptions were read.'
      }
    >
      <div className={styles.radar}>
        <div ref={ref} className={styles.scope} aria-hidden="true">
          <svg width={size} height={size}>
            {RINGS.map((days) => (
              <circle
                key={days}
                className={items ? styles.ring : styles.ringBare}
                cx={middle}
                cy={middle}
                r={radius(days)}
              />
            ))}
            <path
              className={styles.cross}
              d={`M${middle} ${middle - out}V${middle + out}M${middle - out} ${middle}H${middle + out}`}
            />
            {spots.map((spot, index) => (
              <g key={spot.id} className={styles.spot} data-trial={spot.trial}>
                <line
                  x1={middle + 6 * spot.cos}
                  y1={middle + 6 * spot.sin}
                  x2={spot.x - spot.half * spot.cos}
                  y2={spot.y - spot.half * spot.sin}
                />
                {spot.trial ? (
                  <path
                    d={`M${spot.x} ${spot.y - spot.half - 1}l${spot.half + 1} ${spot.half + 1}l${-spot.half - 1} ${spot.half + 1}l${-spot.half - 1} ${-spot.half - 1}z`}
                  />
                ) : (
                  <rect
                    x={spot.x - spot.half}
                    y={spot.y - spot.half}
                    width={spot.half * 2}
                    height={spot.half * 2}
                  />
                )}
                <text
                  x={spot.x + (spot.cos < -0.2 ? -1 : 1) * (spot.half + 5)}
                  y={spot.y + 4}
                  textAnchor={spot.cos < -0.2 ? 'end' : 'start'}
                >
                  {index + 1}
                </text>
              </g>
            ))}
            {items && size > 260
              ? RINGS.map((days) => (
                  <text
                    key={days}
                    className={styles.ringText}
                    x={middle}
                    y={middle + radius(days) + 4}
                    textAnchor="middle"
                  >
                    {days} d
                  </text>
                ))
              : null}
            <rect
              className={styles.centre}
              x={middle - 2.5}
              y={middle - 2.5}
              width="5"
              height="5"
            />
          </svg>
        </div>
        {items ? (
          <ol className={styles.due}>
            {list.map((item, index) => (
              <li key={item.id} data-trial={item.trial}>
                <span className={styles.dueIndex}>{index + 1}</span>
                <span className={styles.dueName}>
                  {item.trial ? <span aria-hidden="true">◆ </span> : null}
                  {item.label}
                </span>
                <span className={styles.dueDays}>
                  {item.trial ? 'ends' : 'in'} {item.due} d
                </span>
                <span className={styles.dueCost}>{whole(item.monthly)}</span>
              </li>
            ))}
            <li className={styles.dueSum}>
              <span>
                {list.length} renew, {UNIT} a month
              </span>
              <span className={styles.dueCost}>{whole(sum)}</span>
            </li>
            <li className={styles.dueNote}>rings at {RINGS.join(', ')} days</li>
          </ol>
        ) : (
          <p className={styles.noDue}>no renewals to draw</p>
        )}
      </div>
    </Frame>
  );
}
