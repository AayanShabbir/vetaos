import { useRef, type KeyboardEvent } from 'react';
import { Btn } from '../../components/kit/kit';
import type { NamedAction } from '../../actions/namedActions';
import { decimals, whole } from '../../components/deck';
import { Frame } from '../../components/deck/Frame';
import { heatOf, moved, treemap } from './model';
import { useBox } from './Plot';
import { UNIT, type Position } from './sample';
import styles from './Graphics.module.css';

const one = decimals(1);
const two = decimals(2);

const WAY = { up: '▲', down: '▼', flat: '=' } as const;
const arrow = (value: number) => (value > 0 ? '▲' : value < 0 ? '▼' : '');

/** Holdings as tiles: the area is the share of the account, the shade is the size of today's move. */
export function Treemap({
  positions,
  cash,
  chosen,
  action,
}: {
  positions: readonly Position[] | null;
  cash: number;
  chosen: string | null;
  /** Chooses the tile whose id it gets, or lets it go. */
  action: NamedAction;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>(440, 200);
  const root = useRef<HTMLDivElement>(null);
  if (!positions) {
    return (
      <Frame label="Positions" className={styles.fill} text="No positions were read.">
        <div className={styles.noTiles} aria-hidden="true">
          <span>no tiles to draw</span>
        </div>
      </Frame>
    );
  }
  const total = positions.reduce((sum, item) => sum + item.value, cash);
  const tiles = [...positions].sort((a, b) => b.value - a.value);
  // Cash takes its place by size like the rest, or it would squeeze the smallest tile flat.
  const cashAt = tiles.filter((item) => item.value >= cash).length;
  const sizes = tiles.map((item) => item.value);
  const boxes = treemap([...sizes.slice(0, cashAt), cash, ...sizes.slice(cashAt)], width, height);
  const point = tiles.find((item) => item.id === chosen) ?? null;
  const step = (event: KeyboardEvent, index: number) => {
    const to = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: tiles.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = Math.min(tiles.length - 1, Math.max(0, to));
    root.current?.querySelectorAll<HTMLElement>('button')[next]?.focus();
  };
  const place = (index: number) => {
    const box = boxes[index]!;
    const [x, y] = [Math.round(box.x), Math.round(box.y)];
    return {
      left: x,
      top: y,
      width: Math.max(0, Math.round(box.x + box.width) - x - 2),
      height: Math.max(0, Math.round(box.y + box.height) - y - 2),
    };
  };
  const cashBox = place(cashAt);
  return (
    <Frame label="Positions" className={styles.fill}>
      <div ref={ref} className={styles.tiles}>
        <div ref={root} role="group" aria-label="Positions by size">
          {tiles.map((item, index) => {
            const heat = heatOf(item.today);
            const box = place(index < cashAt ? index : index + 1);
            const room =
              box.height < 44
                ? 'flat'
                : box.width < 52
                  ? 'slim'
                  : box.width < 72
                    ? 'tight'
                    : box.width < 104 || box.height < 60
                      ? 'small'
                      : box.width >= 176 && box.height >= 120
                        ? 'wide'
                        : undefined;
            const narrow = room === 'tight' || room === 'slim';
            const words = `${item.about}: ${whole(item.value)} ${UNIT}, ${one((item.value / total) * 100)}% of the account, ${
              heat.way === 'flat' ? 'flat' : heat.way
            } ${two(Math.abs(item.today))}% today`;
            return (
              <Btn
                key={item.id}
                className={styles.tile}
                action={action}
                arg={item.id}
                aria-pressed={item.id === chosen}
                aria-label={words}
                title={words}
                tabIndex={(point ? item.id === point.id : index === 0) ? 0 : -1}
                data-way={heat.way}
                data-step={heat.step}
                data-room={room}
                style={box}
                onKeyDown={(event) => step(event, index)}
              >
                <span className={styles.tileName}>{item.label}</span>
                <span className={styles.tileMove}>
                  {WAY[heat.way]}{' '}
                  {narrow && heat.way === 'flat'
                    ? 'flat'
                    : `${(narrow ? one : two)(Math.abs(item.today))}%`}
                </span>
                <span className={styles.tileShare}>{one((item.value / total) * 100)}% share</span>
                {room === 'wide' ? (
                  <span className={styles.tileMore}>
                    {whole(item.value)} {UNIT}
                    <br />
                    {arrow(item.since)} {one(Math.abs(item.since))}% since bought
                  </span>
                ) : null}
              </Btn>
            );
          })}
        </div>
        {cash > 0 ? (
          <div className={styles.cash} style={cashBox}>
            <span className={styles.tileName}>CASH</span>
            <span className={styles.tileShare}>{one((cash / total) * 100)}% share</span>
          </div>
        ) : null}
      </div>
      {point ? (
        <p className={styles.line2} role="status">
          <b>{point.label}</b> {whole(point.value)} {UNIT} · {arrow(point.since)}{' '}
          {one(Math.abs(point.since))}% since bought
        </p>
      ) : (
        <div className={styles.heatKey} aria-hidden="true">
          <span>▼</span>
          <span className={styles.heatShades}>
            {[4, 3, 2, 1].map((n) => (
              <i key={`down${n}`} data-way="down" data-step={n} />
            ))}
            <i data-way="flat" data-step="0" />
            {[1, 2, 3, 4].map((n) => (
              <i key={`up${n}`} data-way="up" data-step={n} />
            ))}
          </span>
          <span>▲</span>
          <span>steps 0.25, 1, 2, 3%</span>
        </div>
      )}
    </Frame>
  );
}

const ROW = 18;
/** From this height on a row has room for a second line: what the holding is worth now. */
const TALL = 44;

/** From the last close to now, one step for each holding. Each bar starts where the one above ended. */
export function MovedToday({
  positions,
  chosen,
}: {
  positions: readonly Position[] | null;
  chosen: string | null;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>(440, 200);
  const rows = (positions ?? [])
    .map((item) => ({ ...item, by: moved(item) }))
    .sort((a, b) => b.by - a.by);
  const total = rows.reduce((sum, row) => sum + row.by, 0);
  const steps = rows.map((row, index) => {
    const from = rows.slice(0, index).reduce((sum, above) => sum + above.by, 0);
    return { ...row, from, to: from + row.by };
  });
  const low = Math.min(0, ...steps.map((item) => item.to));
  const high = Math.max(0, ...steps.map((item) => item.to));
  const label = 'What moved today';
  if (!positions) {
    return (
      <Frame label={label} className={styles.fill} text="No moves were read.">
        <div className={styles.noTiles} aria-hidden="true">
          <span>no moves to draw</span>
        </div>
      </Frame>
    );
  }
  const row = Math.min(88, Math.max(ROW, Math.floor(height / (steps.length + 1))));
  const left = 72;
  const right = width - 136;
  const x = (value: number) => left + ((value - low) / (high - low || 1)) * (right - left);
  const signed = (value: number) =>
    `${value > 0 ? '+' : value < 0 ? '−' : ''}${whole(Math.abs(value))}`;
  const zero = Math.round(x(0)) + 0.5;
  return (
    <Frame
      label={label}
      className={styles.fill}
      text={
        <table>
          <caption>What moved today, in {UNIT}</caption>
          <tbody>
            {steps.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.about}</th>
                <td>
                  {item.by < 0 ? 'down' : 'up'} {whole(Math.abs(item.by))},{' '}
                  {two(Math.abs(item.today))}%
                </td>
              </tr>
            ))}
            <tr>
              <th scope="row">All together</th>
              <td>
                {total < 0 ? 'down' : 'up'} {whole(Math.abs(total))}
              </td>
            </tr>
          </tbody>
        </table>
      }
    >
      <div
        ref={ref}
        className={styles.bridge}
        style={{ minHeight: ROW * (steps.length + 1) }}
        aria-hidden="true"
      >
        <svg width={width} height={row * (steps.length + 1)}>
          <line
            className={styles.bridgeZero}
            x1={zero}
            x2={zero}
            y1="0"
            y2={row * (steps.length + 1)}
          />
          {steps.map((item, index) => {
            const y = index * row;
            const [a, b] = [x(Math.min(item.from, item.to)), x(Math.max(item.from, item.to))];
            const end = Math.round(x(item.to)) + 0.5;
            return (
              <g
                key={item.id}
                className={styles.step}
                data-way={item.by < 0 ? 'down' : 'up'}
                data-on={item.id === chosen || undefined}
              >
                <rect className={styles.stepGround} x="0" y={y} width={width} height={row} />
                <text x="0" y={y + row / 2 + (row < TALL ? 4 : -4)}>
                  {item.label}
                </text>
                {row < TALL ? null : (
                  <text className={styles.stepAbout} x="0" y={y + row / 2 + 12}>
                    {whole(item.value)}
                  </text>
                )}
                <rect
                  className={styles.stepBar}
                  x={a}
                  y={y + row / 2 - 4}
                  width={Math.max(1.5, b - a)}
                  height="8"
                />
                <line
                  className={styles.join}
                  x1={end}
                  x2={end}
                  y1={y + row / 2 + 4}
                  y2={y + row * 1.5 - 4}
                />
                <text className={styles.stepBy} x={width - 72} y={y + row / 2 + 4} textAnchor="end">
                  {signed(item.by)}
                </text>
                <text className={styles.stepPart} x={width} y={y + row / 2 + 4} textAnchor="end">
                  {arrow(item.today)} {two(Math.abs(item.today))}%
                </text>
              </g>
            );
          })}
          <g className={styles.sum}>
            <line x1="0" x2={width} y1={steps.length * row + 0.5} y2={steps.length * row + 0.5} />
            <text x="0" y={(steps.length + 0.5) * row + 4}>
              ALL
            </text>
            <rect
              x={x(Math.min(0, total))}
              y={(steps.length + 0.5) * row - 4}
              width={Math.max(1.5, x(Math.max(0, total)) - x(Math.min(0, total)))}
              height="8"
            />
            <text x={width - 72} y={(steps.length + 0.5) * row + 4} textAnchor="end">
              {signed(total)}
            </text>
            <text x={width} y={(steps.length + 0.5) * row + 4} textAnchor="end">
              {UNIT}
            </text>
          </g>
        </svg>
      </div>
    </Frame>
  );
}
