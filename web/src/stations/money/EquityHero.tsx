import { useId, type ReactNode } from 'react';
import { BigNumber, decimals, whole, type Source } from '../../components/deck';
import { scaleText } from '../../components/deck/format';
import { drawdown, gainOf, scaleLines, signed, wayOf, WAY_MARK } from './model';
import { Hatch, Plot } from './Plot';
import { UNIT } from './sample';
import styles from './Graphics.module.css';

const one = decimals(1);
const MARGIN = { left: 8, right: 72 };
const FOOT = 20;

const ago = (sessions: number) =>
  sessions === 0 ? 'now' : `${sessions} session${sessions === 1 ? '' : 's'} ago`;

/** The equity line with the fall from its highest close: as a band under the peak, and as depth below. */
export function EquityHero({
  source,
  values,
  range,
  controls,
}: {
  source: Source;
  /** Closes, oldest first. Null when nothing was read. */
  values: readonly number[] | null;
  /** How many of the last closes to show. The peak still counts from the first one. */
  range: number;
  controls?: ReactNode;
}) {
  const hatch = useId();
  const all = values ?? [];
  const fall = drawdown(all);
  const cut = Math.max(0, all.length - range);
  const equity = all.slice(cut);
  const peak = fall.peak.slice(cut);
  const depth = fall.depth.slice(cut);
  const count = equity.length;
  const last = count - 1;
  const deepest = depth.length ? depth.indexOf(Math.min(...depth)) : 0;
  const floor = Math.min(0, ...depth);
  // One close is a number, but not yet a line.
  const read = source.state !== 'unknown' && count > 0;
  const known = read && count > 1;
  const fell = floor < 0;
  /** A close under a peak of zero or less is a real fall that no percentage can tell. */
  const untold = (index: number) => peak[index]! <= 0 && equity[index]! < peak[index]!;
  const change = known ? equity[last]! - equity[0]! : 0;
  const gain = known ? gainOf(equity[0]!, equity[last]!) : null;

  const describe = (index: number) =>
    `${ago(last - index)} · ${whole(equity[index]!)} ${UNIT} · ${
      depth[index]! < 0
        ? `${one(-depth[index]!)}% below the peak`
        : untold(index)
          ? 'below the peak, % not reported'
          : 'at the peak'
    }`;

  return (
    <div className={styles.hero}>
      <div className={styles.heroHead}>
        <div className={styles.heroFigure}>
          <BigNumber
            label="Equity now"
            value={read ? equity[last]! : null}
            unit={UNIT}
            change={
              known
                ? { by: equity[last]! - equity[last - 1]!, over: 'since the last close' }
                : undefined
            }
          />
        </div>
        {known ? (
          <dl className={styles.facts}>
            <div>
              <dt>Below peak now</dt>
              <dd>{untold(last) ? 'not reported' : `${one(-depth[last]!)}%`}</dd>
            </div>
            <div>
              <dt>Deepest</dt>
              <dd>{equity.some((_, i) => untold(i)) ? 'not reported' : `${one(-floor)}%`}</dd>
            </div>
            <div>
              <dt>In {count} sessions</dt>
              <dd>
                {gain === null
                  ? `${WAY_MARK[wayOf(change)]} ${signed(change).replace(/^[+−]/, '')} ${UNIT}, % not reported`
                  : `${WAY_MARK[wayOf(gain)]} ${one(Math.abs(gain))}%`}
              </dd>
            </div>
          </dl>
        ) : null}
        {known && controls ? <div className={styles.controls}>{controls}</div> : null}
      </div>
      <Plot
        label="Equity and its fall from the peak"
        columns={known ? count : 0}
        margin={MARGIN}
        describe={describe}
        legend={
          known ? (
            <>
              <span data-mark="line">equity</span>
              <span data-mark="peak">highest close so far</span>
              <span data-mark="fall">drawdown</span>
            </>
          ) : (
            <span>{read ? 'one close, no line yet' : 'no readings to draw'}</span>
          )
        }
      >
        {({ width, height, left, right, x, at }) => {
          const deep = Math.max(56, Math.round((height - FOOT) * 0.24));
          const top = 12;
          const bottom = height - FOOT - deep - 24;
          const zero = bottom + 24;
          if (!known) {
            return (
              <g className={styles.bare}>
                {[0, 1, 2, 3].map((line) => {
                  const y = Math.round(top + ((bottom - top) * line) / 3) + 0.5;
                  return <line key={line} x1={left} x2={right} y1={y} y2={y} />;
                })}
                <line x1={left} x2={right} y1={zero + 0.5} y2={zero + 0.5} />
                <text x={right + 8} y={top + 4}>
                  not known
                </text>
                <text x={left} y={height - 4}>
                  {read
                    ? 'the line starts with the second close'
                    : 'equity and drawdown stay empty until an account is read'}
                </text>
              </g>
            );
          }
          const low = Math.min(...equity);
          const high = Math.max(...peak);
          const room = (high - low) * 0.06 || 1;
          const y = (value: number) =>
            top + (1 - (value - low + room) / (high - low + 2 * room)) * (bottom - top);
          const d = (percent: number) => zero + (percent / (floor * 1.12 || -1)) * deep;
          const trace = (list: readonly number[], of: (value: number) => number) =>
            list
              .map((value, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${of(value).toFixed(1)}`)
              .join('');
          const back = (list: readonly number[], of: (value: number) => number) =>
            list
              .map((_, i) => `L${x(last - i).toFixed(1)} ${of(list[last - i]!).toFixed(1)}`)
              .join('');
          const band = `${trace(peak, y)}${back(equity, y)}Z`;
          const well = `M${x(0)} ${zero}${depth.map((v, i) => `L${x(i).toFixed(1)} ${d(v).toFixed(1)}`).join('')}L${x(last)} ${zero}Z`;
          const lines = scaleLines(low - room, high + room, height > 420 ? 6 : 4);
          const nowY = Math.round(y(equity[last]!)) + 0.5;
          const markX = Math.round(x(deepest)) + 0.5;
          const every = [5, 10, 20, 30].find((step) => (step / last) * (right - left) >= 88) ?? 40;
          const steps = Array.from({ length: Math.floor(last / every) + 1 }, (_, i) => i * every);
          const flip = markX > right - 180;
          return (
            <>
              <defs>
                <Hatch id={hatch} className={styles.hatchFall} />
              </defs>
              {lines.map((value) => {
                const at = Math.round(y(value)) + 0.5;
                return (
                  <g key={value}>
                    <line className={styles.rule} x1={left} x2={right} y1={at} y2={at} />
                    {Math.abs(at - nowY) > 16 ? (
                      <text className={styles.scale} x={right + 12} y={at + 4}>
                        {scaleText(value, whole)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              <path className={styles.bandGround} d={band} />
              <path d={band} fill={`url(#${hatch})`} />
              <path className={styles.peak} d={trace(peak, y)} />
              <path className={styles.line} d={trace(equity, y)} />

              {/* From the peak down to the deepest close, as on a drawing. */}
              {fell ? (
                <g>
                  <path
                    className={styles.measure}
                    d={`M${markX} ${y(peak[deepest]!)}V${y(equity[deepest]!)}M${markX - 4} ${y(peak[deepest]!)}h8M${markX - 4} ${y(equity[deepest]!)}h8`}
                  />
                  <text
                    className={styles.measureText}
                    x={flip ? markX - 12 : markX + 12}
                    y={y(equity[deepest]!) + 4}
                    textAnchor={flip ? 'end' : 'start'}
                  >
                    ▼ {one(-floor)}% deepest
                  </text>
                </g>
              ) : null}

              <line className={styles.nowLine} x1={x(last)} x2={right + 8} y1={nowY} y2={nowY} />
              <rect className={styles.nowMark} x={x(last) - 3} y={nowY - 3} width="6" height="6" />
              <rect
                className={styles.nowBox}
                x={right + 6}
                y={nowY - 9.5}
                width={MARGIN.right - 7}
                height="19"
              />
              <text className={styles.nowText} x={right + 12} y={nowY + 4}>
                {whole(equity[last]!)}
              </text>

              <line className={styles.zero} x1={left} x2={right} y1={zero + 0.5} y2={zero + 0.5} />
              <path className={styles.well} d={well} />
              <path className={styles.wellLine} d={trace(depth, d)} />
              <text className={styles.scale} x={right + 12} y={zero + 5}>
                0%
              </text>
              {fell ? (
                <text className={styles.scale} x={right + 12} y={d(floor) + 4}>
                  −{one(-floor)}%
                </text>
              ) : null}
              <text className={styles.caption} x={left} y={zero - 7}>
                below the peak
              </text>

              {steps.map((back) => {
                const at = Math.round(x(last - back)) + 0.5;
                return (
                  <g key={back}>
                    <line
                      className={styles.stub}
                      x1={at}
                      x2={at}
                      y1={height - FOOT}
                      y2={height - FOOT + 4}
                    />
                    <text
                      className={styles.scale}
                      x={at}
                      y={height - 3}
                      textAnchor={back === 0 ? 'end' : last - back < every / 3 ? 'start' : 'middle'}
                    >
                      {back === 0 ? 'now' : `−${back}`}
                    </text>
                  </g>
                );
              })}
              <text className={styles.scale} x={right + 12} y={height - 3}>
                sessions
              </text>
              {at === null ? null : (
                <g className={styles.hair}>
                  <line x1={x(at)} x2={x(at)} y1={top - 8} y2={height - FOOT} />
                  <rect x={x(at) - 2.5} y={y(equity[at]!) - 2.5} width="5" height="5" />
                  <rect x={x(at) - 2.5} y={d(depth[at]!) - 2.5} width="5" height="5" />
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
