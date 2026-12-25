import { StateChip } from '../../components/kit/kit';
import { whole } from '../../components/deck';
import { Frame } from '../../components/deck/Frame';
import { paceVerdict } from './model';
import { useBox } from './Plot';
import { UNIT, type BudgetRow, type Subscription } from './sample';
import styles from './Graphics.module.css';

/** The scale runs a little past the limit, so that overspending has somewhere to go. */
const END = 1.15;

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
          {[0, 1, 2, 3, 4, 5].map((line) => (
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
                  {whole(row.spent)} of {whole(row.limit)}, {paceVerdict(row, pace).word}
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
          const { tone, word, short } = paceVerdict(row, pace);
          const part = row.limit > 0 ? row.spent / row.limit : row.spent > 0 ? END : 0;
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
const TICKS = [0, 7, 14, 21, 30];

/** One straight line of the next 30 days. Each renewal is a mark on it: size is the monthly cost, a diamond is a trial. */
export function SubscriptionLine({ items }: { items: readonly Subscription[] | null }) {
  const [ref, { width, height }] = useBox<HTMLDivElement>(200, 120);
  const label = 'Subscriptions';
  const list = [...(items ?? [])].sort((a, b) => a.due - b.due);
  const most = Math.max(...list.map((item) => item.monthly), 1);
  const pad = 14;
  const x = (days: number) => pad + (Math.min(days, REACH) / REACH) * (width - pad * 2);
  const base = Math.max(40, height - 30);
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
          <svg width={width} height={height}>
            <line className={items ? styles.axis : styles.axisBare} x1={pad} x2={width - pad} y1={base} y2={base} />
            {items ? TICKS.map((days) => (
              <g key={days} className={styles.tick}>
                <line x1={x(days)} x2={x(days)} y1={base} y2={base + 4} />
                <text
                  x={x(days)}
                  y={base + 18}
                  textAnchor={days === 0 ? 'start' : days === REACH ? 'end' : 'middle'}
                >
                  {days === 0 ? 'today' : `${days} d`}
                </text>
              </g>
            )) : null}
            {list.map((item, index) => {
              const cx = x(item.due);
              const half = 3 + Math.sqrt(item.monthly / most) * (width > 260 ? 7 : 4);
              return (
                <g key={item.id} className={styles.renew} data-trial={item.trial}>
                  {item.trial ? (
                    <path d={`M${cx} ${base - half - 1}L${cx + half + 1} ${base}L${cx} ${base + half + 1}L${cx - half - 1} ${base}Z`} />
                  ) : (
                    <rect x={cx - half} y={base - half} width={half * 2} height={half * 2} />
                  )}
                  <text x={cx} y={base - half - 5} textAnchor="middle">
                    {index + 1}
                  </text>
                </g>
              );
            })}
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
            <li className={styles.dueNote}>30 days, one line · size is cost</li>
          </ol>
        ) : (
          <p className={styles.noDue}>no renewals to draw</p>
        )}
      </div>
    </Frame>
  );
}
