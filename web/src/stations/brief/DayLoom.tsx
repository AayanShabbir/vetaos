import { useMemo, useState, type CSSProperties } from 'react';
import { TONE_COLOR } from '../../components/deck/types';
import type { NamedAction } from '../../actions/namedActions';
import { ActionButton } from '../../actions/ActionButton';
import { useBox } from '../inbox/useBox';
import {
  blockTag,
  blockWords,
  clock,
  DAY_FROM,
  DAY_TO,
  OUTCOME_TONE,
  tally,
  threads,
  type DayBlock,
  type Outcome,
  type Span,
} from './day';
import styles from './Brief.module.css';

const AXIS = 24;
const PLAN = 26;
const DONE = 42;
const BETWEEN = 20;
const LETTER = 7.25;
/** Padding and border of the smallest block. */
const LEAST = 14;
const STUB = 5;
const SIDES = [
  { id: 'you', name: 'You' },
  { id: 'agents', name: 'Agents' },
] as const;

/** What each kind of thread looks like, with its count. It is the key and the score in one. */
const KEY: ReadonlyArray<readonly [Outcome, string]> = [
  ['on time', 'M4 1V15M8 1V15M12 1V15'],
  ['late', 'M1 1C1 8 7 8 7 15M5 1C5 8 11 8 11 15M9 1C9 8 15 8 15 15'],
  ['cut short', 'M4 1V15M8 1V6M12 1V6'],
  ['not done', 'M4 1V8M8 1V8M12 1V8M2 8.5H14'],
  ['not planned', 'M2 9H14V15H2Z'],
  ['runs', 'M4 1V15M8 1V15M12 1V4'],
  ['ahead', 'M4 1V11M8 1V11M12 1V11'],
];

const missed = (block: DayBlock) => Number(block.outcome === 'not done');

/** The hero. Threads run from the plan down to what happened. */
export function DayLoom({
  blocks,
  now,
  open,
}: {
  blocks: readonly DayBlock[];
  /** The hour of the day. Above 24 the day is over. */
  now: number;
  open: NamedAction;
}) {
  const [ref, box] = useBox<HTMLDivElement>({ width: 1300, height: 360 });
  const [picked, setPicked] = useState<string | null>(null);
  const gutter = box.width < 900 ? 56 : 80;
  const hour = (box.width - gutter) / (DAY_TO - DAY_FROM);
  const x = (at: number) => gutter + (at - DAY_FROM) * hour;
  const loom = Math.max(PLAN + DONE + 48, Math.floor((box.height - AXIS - BETWEEN) / 2));
  const height = AXIS + loom * 2 + BETWEEN;
  const counts = useMemo(() => tally(blocks), [blocks]);
  const current = blocks.find((block) => block.id === picked);
  const step = hour < 44 ? 3 : hour < 90 ? 2 : 1;
  const hours = Array.from({ length: DAY_TO - DAY_FROM + 1 }, (_, index) => DAY_FROM + index);
  const place = (from: number, to: number) => ({
    left: x(from),
    width: Math.max(3, (to - from) * hour - 1),
  });
  const room = ([from, to]: Span) => Math.floor(((to - from) * hour - 15) / LETTER);
  /** Cut to one letter a name says nothing. The readout has every name in full. */
  const fits = (text: string, span: Span) =>
    room(span) >= Math.min(STUB, text.length) ? text : null;
  const watch = (id: string) => ({
    onPointerEnter: () => setPicked(id),
    onPointerLeave: () => setPicked(null),
  });
  return (
    <>
      <div ref={ref} className={styles.loom}>
        <div className={styles.field} style={{ height }}>
          <svg className={styles.art} width={box.width} height={height} aria-hidden="true">
            {hours.map((at) => (
              <line
                key={at}
                className={styles.hour}
                x1={x(at)}
                x2={x(at)}
                y1={AXIS - 6}
                y2={height}
              />
            ))}
            {SIDES.map((side, index) => {
              const top = AXIS + index * (loom + BETWEEN);
              const start = top + PLAN;
              const end = top + loom - DONE;
              return (
                <g key={side.id}>
                  <line className={styles.rail} x1={gutter} x2={box.width} y1={start} y2={start} />
                  <line className={styles.rail} x1={gutter} x2={box.width} y1={end} y2={end} />
                  {blocks
                    .filter((block) => block.side === side.id && block.plan)
                    // What was not done ends on a clean edge, in front of what leans past it.
                    .sort((a, b) => missed(a) - missed(b))
                    .map((block) => (
                      <g key={block.id}>
                        {missed(block) ? (
                          <rect
                            className={styles.mask}
                            x={x(block.plan![0]) - 4}
                            y={start + 1}
                            width={(block.plan![1] - block.plan![0]) * hour + 8}
                            height={(end - start) / 2 + 24}
                          />
                        ) : null}
                        <path
                          className={styles.threads}
                          data-outcome={block.outcome}
                          data-on={block.id === picked || undefined}
                          style={
                            { '--thread': TONE_COLOR[OUTCOME_TONE[block.outcome]] } as CSSProperties
                          }
                          d={threads(block, now)
                            .map(({ from, to, reach }) => {
                              const low = start + (end - start) * reach;
                              const bend = (start + low) / 2;
                              const [a, b] = [x(from).toFixed(1), x(to).toFixed(1)];
                              return `M${a} ${start}C${a} ${bend} ${b} ${bend} ${b} ${low}`;
                            })
                            .join('')
                            .concat(
                              missed(block)
                                ? `M${x(block.plan![0])} ${(start + end) / 2}H${x(block.plan![1])}`
                                : '',
                            )}
                        />
                      </g>
                    ))}
                </g>
              );
            })}
            {now >= DAY_FROM && now <= DAY_TO ? (
              <line className={styles.now} x1={x(now)} x2={x(now)} y1={AXIS - 6} y2={height} />
            ) : null}
          </svg>
          <div className={styles.axis} aria-hidden="true">
            {hours
              .filter((at) => (at - DAY_FROM) % step === 0 && Math.abs(at - now) * hour > 44)
              .map((at) => (
                <span key={at} style={{ left: x(at) }} data-end={at === DAY_TO || undefined}>
                  {at === DAY_TO ? '24:00' : clock(at)}
                </span>
              ))}
            {now >= DAY_FROM && now <= DAY_TO ? (
              <b style={{ left: x(now) }} data-end={now > DAY_TO - 1 || undefined}>
                {clock(now)}
              </b>
            ) : null}
          </div>
          {SIDES.map((side, index) => {
            const top = AXIS + index * (loom + BETWEEN);
            const down = top + loom - DONE;
            return (
              <div
                key={side.id}
                role="group"
                aria-label={side.id === 'you' ? 'Your day' : 'The day of the agents'}
              >
                <span className={styles.side} style={{ top: top + 5 }} aria-hidden="true">
                  <b>{side.name}</b>
                  <span>planned</span>
                </span>
                <span className={styles.side} style={{ top: down + 5 }} aria-hidden="true">
                  <b>{side.name}</b>
                  <span>happened</span>
                </span>
                {blocks
                  .filter((block) => block.side === side.id)
                  .map((block) => {
                    const words = `${block.title}: ${blockWords(block)}`;
                    const on = block.id === picked || undefined;
                    const press = {
                      action: open,
                      arg: block.id,
                      'aria-label': words,
                      'data-on': on,
                      'data-outcome': block.outcome,
                      'data-testid': `brief-block-${block.id}`,
                      onFocus: () => setPicked(block.id),
                      onBlur: () => setPicked(null),
                      ...watch(block.id),
                    };
                    const { plan, real } = block;
                    // Nothing has happened to the right of now, so a running block is named there.
                    const beside =
                      block.outcome === 'runs' && real && room(real) < block.title.length;
                    return (
                      <div key={block.id}>
                        {plan && real ? (
                          <span
                            className={styles.plan}
                            data-on={on}
                            style={{ top, height: PLAN, ...place(...plan) }}
                            aria-hidden="true"
                            {...watch(block.id)}
                          >
                            {fits(block.title, plan)}
                          </span>
                        ) : null}
                        {real ? (
                          <ActionButton
                            {...press}
                            className={styles.done}
                            style={{ top: down, height: DONE, ...place(...real) }}
                          >
                            <span>{beside ? null : fits(block.title, real)}</span>
                            <small>{beside ? null : blockTag(block, room(real))}</small>
                          </ActionButton>
                        ) : (
                          <ActionButton
                            {...press}
                            className={styles.plan}
                            style={{ top, height: PLAN, ...place(...plan!) }}
                          >
                            {fits(block.title, plan!)}
                          </ActionButton>
                        )}
                        {beside ? (
                          <span
                            className={styles.beside}
                            style={{
                              top: down,
                              height: DONE,
                              left: Math.max(x(real[1]), x(real[0]) + LEAST) + 8,
                            }}
                            aria-hidden="true"
                          >
                            {block.title}
                            <small>runs</small>
                          </span>
                        ) : null}
                        {block.outcome === 'not done' ? (
                          <span
                            className={styles.missed}
                            style={{
                              top: Math.round((top + PLAN + down) / 2) + 4,
                              left: x(plan![0]),
                            }}
                            aria-hidden="true"
                          >
                            not done
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
      <div className={styles.foot}>
        {current ? (
          <p className={styles.readout} data-testid="brief-readout">
            <b>{current.title}</b> {blockWords(current)}. Press to open it.
          </p>
        ) : (
          <ul className={styles.key} aria-label="The day in numbers">
            {KEY.filter(([outcome]) => counts[outcome] > 0).map(([outcome, mark]) => (
              <li key={outcome} data-outcome={outcome}>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d={mark} style={{ stroke: TONE_COLOR[OUTCOME_TONE[outcome]] }} />
                </svg>
                <b>{counts[outcome]}</b> {outcome}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
