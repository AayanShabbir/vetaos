import { useId } from 'react';
import { BigNumber, whole, type Source } from '../../components/deck';
import { scaleText } from '../../components/deck/format';
import { StateChip } from '../../components/kit/kit';
import { limitVerdict, scaleLines, type MonthEnd } from './model';
import { Hatch, Plot } from './Plot';
import { UNIT } from './sample';
import styles from './Graphics.module.css';

const MARGIN = { left: 8, right: 72 };
const FOOT = 20;

/** Spending of the month as one climbing line, against an even pace, and where it goes from today. */
export function MonthHero({
  source,
  spentByDay,
  days,
  month,
}: {
  source: Source;
  /** What was spent on each day up to today. Null when nothing was read. */
  spentByDay: readonly number[] | null;
  days: number;
  month: MonthEnd | null;
}) {
  const hatch = useId();
  const spent = spentByDay ?? [];
  const known = source.state !== 'unknown' && month !== null && spent.length > 0;
  const total: number[] = [];
  for (const value of spent) total.push((total[total.length - 1] ?? 0) + value);
  const today = total.length;
  const even = (day: number) => ((month?.limit ?? 0) * day) / days;
  const verdict = month ? limitVerdict(month) : null;
  /** The guess for a day after today. A fixed bill that is still open is counted at once. */
  const open = month
    ? Math.max(0, month.end - month.spent - month.daily * Math.max(0, days - today))
    : 0;
  const guess = (day: number) => month!.spent + open + month!.daily * (day - today);

  const describe = (index: number) => {
    const day = index + 1;
    if (day > today) {
      return `day ${day} · ${whole(guess(day))} ${UNIT} at this pace · even pace ${whole(even(day))}`;
    }
    return `day ${day} · ${whole(total[index]!)} ${UNIT} spent · ${whole(spent[index]!)} that day · even pace ${whole(even(day))}`;
  };

  return (
    <div className={styles.hero}>
      <div className={styles.heroHead}>
        <div className={styles.heroFigure}>
          <BigNumber
            label="At this pace the month ends at"
            value={known ? Math.round(month.end) : null}
            unit={UNIT}
          />
          {known && verdict ? <StateChip tone={verdict.tone}>{verdict.word}</StateChip> : null}
        </div>
        {known ? (
          <dl className={styles.facts}>
            <div>
              <dt>Spent by day {today}</dt>
              <dd>{whole(month.spent)}</dd>
            </div>
            <div>
              <dt>Limit</dt>
              <dd>{whole(month.limit)}</dd>
            </div>
            <div>
              <dt>Flexible, each day</dt>
              <dd>{whole(month.daily)}</dd>
            </div>
          </dl>
        ) : null}
      </div>
      <Plot
        label="Spending this month"
        columns={known ? days : 0}
        margin={MARGIN}
        describe={describe}
        legend={
          known ? (
            <>
              <span data-mark="line">spent</span>
              <span data-mark="guess">at this pace</span>
              <span data-mark="peak">even pace</span>
              <span data-mark="gap">between the two</span>
            </>
          ) : (
            <span>no readings to draw</span>
          )
        }
      >
        {({ width, height, left, right, x, at }) => {
          const deep = Math.max(40, Math.round((height - FOOT) * 0.16));
          const top = 16;
          const bottom = height - FOOT - deep - 24;
          const foot = height - FOOT;
          if (!known) {
            return (
              <g className={styles.bare}>
                {[0, 1, 2, 3].map((line) => {
                  const y = Math.round(top + ((bottom - top) * line) / 3) + 0.5;
                  return <line key={line} x1={left} x2={right} y1={y} y2={y} />;
                })}
                <line x1={left} x2={right} y1={foot + 0.5} y2={foot + 0.5} />
                <text x={right + 8} y={top + 4}>
                  not known
                </text>
                <text x={left} y={height - 4}>
                  spending stays empty until a budget is read
                </text>
              </g>
            );
          }
          // A month of nothing still needs a scale to stand on.
          const high = Math.max(month.limit, month.end, ...total) * 1.06 || 1;
          const y = (value: number) => bottom - (value / high) * (bottom - top);
          const line = total
            .map((value, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)}`)
            .join('');
          const under = `${line}L${x(today - 1)} ${bottom}L${x(0)} ${bottom}Z`;
          const gap = `${line}L${x(today - 1)} ${y(even(today))}L${x(0)} ${y(even(1))}Z`;
          const lines = scaleLines(0, high, height > 420 ? 6 : 4);
          const limitY = Math.round(y(month.limit)) + 0.5;
          const endY = Math.round(y(month.end)) + 0.5;
          // One paid bill would flatten every other day, so the scale stops at the second largest and that bar is cut.
          const most = [...spent].sort((a, b) => b - a)[1] || Math.max(...spent, 1);
          const bar = Math.max(2, Math.min(24, Math.floor((x(1) - x(0)) * 0.5)));
          const todayX = Math.round(x(today - 1)) + 0.5;
          // A limit near zero brings its name down to where today is written, so today moves up a line.
          const todayY = bottom - (limitY > bottom - 24 ? 32 : 8);
          // Two labels at the right edge keep a line of text between them.
          const endLabelY =
            Math.abs(endY - limitY) < 22 ? limitY + (endY >= limitY ? 22 : -22) : endY;
          return (
            <>
              <defs>
                <Hatch id={hatch} className={styles.hatchFlat} />
              </defs>
              {lines.map((value) => {
                const at = Math.round(y(value)) + 0.5;
                const free = Math.abs(at - limitY) > 16 && Math.abs(at - endLabelY) > 16;
                return (
                  <g key={value}>
                    <line className={styles.rule} x1={left} x2={right} y1={at} y2={at} />
                    {free ? (
                      <text className={styles.scale} x={right + 12} y={at + 4}>
                        {scaleText(value, whole)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              <path className={styles.bandGround} d={under} />
              <path d={gap} fill={`url(#${hatch})`} />
              <path
                className={styles.peak}
                d={`M${x(0)} ${y(even(1))}L${x(days - 1)} ${y(month.limit)}`}
              />
              <line className={styles.limit} x1={left} x2={right + 6} y1={limitY} y2={limitY} />
              <text className={styles.caption} x={left} y={limitY - 6}>
                limit
              </text>
              <text className={styles.limitText} x={right + 12} y={limitY + 4}>
                {whole(month.limit)}
              </text>

              <line className={styles.today} x1={todayX} x2={todayX} y1={top} y2={foot} />
              <text className={styles.limitText} x={todayX + 8} y={todayY}>
                today, day {today} of {days}
              </text>
              <path
                className={styles.guess}
                d={`M${x(today - 1)} ${y(month.spent)}V${y(month.spent + open)}L${x(days - 1)} ${y(month.end)}`}
              />
              <path className={styles.line} d={line} />
              <rect
                className={styles.nowMark}
                x={todayX - 3.5}
                y={y(month.spent) - 3}
                width="6"
                height="6"
              />

              <path
                className={styles.lead}
                d={`M${x(days - 1)} ${endY}L${right + 6} ${endLabelY}`}
              />
              <rect
                className={styles.endMark}
                x={x(days - 1) - 3.5}
                y={endY - 3.5}
                width="7"
                height="7"
              />
              <rect
                className={styles.nowBox}
                x={right + 6}
                y={endLabelY - 9.5}
                width={MARGIN.right - 7}
                height="19"
              />
              <text className={styles.nowText} x={right + 12} y={endLabelY + 4}>
                {whole(month.end)}
              </text>

              <text className={styles.caption} x={left} y={foot - deep - 8}>
                spent each day
              </text>
              {spent.map((value, i) =>
                value > 0 ? (
                  <g key={i} className={styles.day} data-on={at === i || undefined}>
                    <rect
                      x={Math.round(x(i) - (i === 0 ? 0 : bar / 2))}
                      width={bar}
                      y={foot - Math.max(1, Math.min(1, value / most) * deep)}
                      height={Math.max(1, Math.min(1, value / most) * deep)}
                    />
                    {value > most ? (
                      <>
                        <path
                          className={styles.cut}
                          d={`M${x(i) - bar} ${foot - deep * 0.6 + 4}l${bar * 3} -8`}
                        />
                        <text className={styles.limitText} x={x(i) + bar + 6} y={foot - deep + 10}>
                          {whole(value)}, bar cut
                        </text>
                      </>
                    ) : null}
                  </g>
                ) : (
                  <rect
                    key={i}
                    className={styles.dayNone}
                    x={Math.round(x(i))}
                    y={foot - 1}
                    width="1"
                    height="1"
                  />
                ),
              )}
              <line className={styles.zero} x1={left} x2={right} y1={foot + 0.5} y2={foot + 0.5} />
              {Array.from({ length: days }, (_, i) => i + 1)
                .filter((day) => day === 1 || day % 5 === 0)
                .map((day) => (
                  <text
                    key={day}
                    className={styles.scale}
                    x={x(day - 1)}
                    y={height - 3}
                    textAnchor={day === 1 ? 'start' : day === days ? 'end' : 'middle'}
                  >
                    {day}
                  </text>
                ))}
              <text className={styles.scale} x={right + 12} y={height - 3}>
                day
              </text>
              {at === null ? null : (
                <g className={styles.hair}>
                  <line x1={x(at)} x2={x(at)} y1={top - 8} y2={foot} />
                  <rect
                    x={x(at) - 2.5}
                    y={y(at < today ? total[at]! : guess(at + 1)) - 2.5}
                    width="5"
                    height="5"
                  />
                </g>
              )}
              <rect className={styles.frameHit} width={width} height={height} />
            </>
          );
        }}
      </Plot>
    </div>
  );
}
