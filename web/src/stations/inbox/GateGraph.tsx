import { useId, useMemo, type RefObject } from 'react';
import type { SourceState } from '../../components/deck';
import type { NamedAction } from '../../actions/namedActions';
import { Btn } from '../../components/kit/kit';
import { openLabel, waited, type Ask, type Inbox } from './asks';
import { gateLayout } from './gate';
import { useBox } from './useBox';
import styles from './Inbox.module.css';

/** From this height a row has room for a title of two lines. The large type begins with a wide window. */
const TALL = 4.5;
const lineOf = (width: number) => (width >= 1200 ? 24 : 16);

/**
 * The hero: what waits on the left, the owner's answer as one line, and the work that stands still
 * behind it. A band is as thick as the number of things the answer lets go.
 */
export function GateGraph({
  asks,
  picked,
  now,
  state,
  rowRef,
  onPick,
}: {
  asks: readonly Ask[];
  picked: string | null;
  now: number;
  /** The state on the panel. A row says its own only when it differs. */
  state: SourceState;
  rowRef: RefObject<Map<string, HTMLButtonElement>>;
  onPick: (id: string) => void;
}) {
  const [ref, box] = useBox<HTMLDivElement>({ width: 800, height: 520 });
  const { rowWidth, gate, steps, height, rows } = useMemo(
    () => gateLayout(asks, box.width, box.height - 28),
    [asks, box],
  );
  return (
    <div ref={ref} className={styles.gate}>
      <div className={styles.gateHeads} aria-hidden="true">
        <span style={{ left: 0 }}>Waits for you</span>
        <span className={styles.gateHead} style={{ left: gate }}>
          Your answer
        </span>
        {steps.map((x, index) => (
          <span key={x} style={{ left: x }}>
            {index === 0 ? 'Then this can start' : `Step ${index + 1}`}
          </span>
        ))}
      </div>
      <div className={styles.gateField} style={{ height }}>
        <svg className={styles.gateArt} width={box.width} height={height} aria-hidden="true">
          {rows.map(({ ask, middle, bands, self }) => {
            const on = ask.id === picked;
            return (
              <g key={ask.id} data-on={on || undefined}>
                {bands.map((item) => (
                  <path
                    key={item.key + (on ? '-on' : '')}
                    className={styles.band}
                    data-side={item.side}
                    d={item.path}
                  />
                ))}
                {self ? (
                  <>
                    <line
                      className={styles.thread}
                      x1={rowWidth}
                      x2={gate}
                      y1={middle}
                      y2={middle}
                    />
                    <line
                      className={styles.thread}
                      data-side="behind"
                      x1={gate}
                      x2={self.x}
                      y1={middle}
                      y2={middle}
                    />
                  </>
                ) : null}
              </g>
            );
          })}
          <line className={styles.gateLine} x1={gate} x2={gate} y1="0" y2={height} />
          {rows.map(({ ask, middle }) => (
            <path
              key={ask.id}
              className={styles.lock}
              data-on={ask.id === picked || undefined}
              d={`M${gate} ${middle - 7}l7 7l-7 7l-7-7z`}
            />
          ))}
        </svg>
        <ol className={styles.queue} aria-label="Waits for you, most held work first">
          {rows.map(({ ask, top, height: high, nodes, self }) => {
            const on = ask.id === picked;
            const age = waited(ask.since, now);
            const held = ask.holds?.length;
            return (
              <li key={ask.id}>
                <button
                  type="button"
                  ref={(element) => {
                    const map = rowRef.current;
                    if (element) map.set(ask.id, element);
                    return () => void map.delete(ask.id);
                  }}
                  className={styles.ask}
                  style={{ top, height: high - 8, width: rowWidth }}
                  tabIndex={on ? 0 : -1}
                  aria-current={on || undefined}
                  data-testid={`inbox-row-${ask.id}`}
                  onClick={() => onPick(ask.id)}
                >
                  <span className={styles.askCount}>
                    <b className={styles.count} data-none={!held || undefined}>
                      {held ?? (
                        <>
                          <span aria-hidden="true">?</span>
                          <span className="sr-only">not known how many </span>
                        </>
                      )}
                    </b>
                    <span>held</span>
                  </span>
                  <span className={styles.askText}>
                    <span
                      className={styles.askTitle}
                      data-tall={high >= TALL * lineOf(box.width) || undefined}
                      title={ask.title}
                    >
                      {ask.title}
                    </span>
                    <span className={styles.askQuestion}>{ask.question}</span>
                    <span className={styles.askMeta}>
                      {ask.origin} · {age ? `waits ${age}` : 'waiting time not recorded'}
                      {ask.state === state ? '' : ` · ${ask.state.toUpperCase()}`}
                    </span>
                  </span>
                </button>
                {nodes.map(({ held, x, y, width, height: tall }) => (
                  <span
                    key={held.id}
                    className={styles.held}
                    data-on={on || undefined}
                    style={{ left: x, top: y, width, height: tall }}
                    title={`${held.title}${held.who ? `, ${held.who}` : ''}`}
                  >
                    <span className="sr-only">Held by {ask.title}: </span>
                    <span className={styles.heldTitle}>{held.title}</span>
                  </span>
                ))}
                {self ? (
                  <span
                    className={styles.self}
                    data-on={on || undefined}
                    style={{ left: self.x, top: self.y, minWidth: self.width, height: self.height }}
                  >
                    <span>{ask.then}</span>
                    <small title={ask.holdsNote}>{ask.detail ?? ask.holdsNote}</small>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

const LANE = 64;

/** With an empty queue the gate stands open for what was read, and shut for what was not. */
export function OpenGate({ readers, look }: { readers: Inbox['readers']; look: NamedAction }) {
  const [ref, box] = useBox<HTMLDivElement>({ width: 800, height: 420 });
  const hatch = useId();
  const lane = Math.min(168, Math.max(LANE, Math.floor((box.height - 28) / readers.length)));
  const names = Math.round(Math.min(480, Math.max(200, box.width * 0.26)));
  const gate = Math.round(box.width * 0.56);
  const flow = Math.round(lane * 0.5);
  const height = lane * readers.length;
  return (
    <div ref={ref} className={styles.gate} data-testid="inbox-open-gate">
      <div className={styles.gateHeads} aria-hidden="true">
        <span style={{ left: 0 }}>Module, and what it asks</span>
        <span className={styles.gateHead} data-open="" style={{ left: gate }}>
          Your answer
        </span>
        <span style={{ left: gate + 24 }}>What was read</span>
      </div>
      <div className={styles.gateField} style={{ height }}>
        <svg className={styles.gateArt} width={box.width} height={height} aria-hidden="true">
          <pattern
            id={hatch}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <path className={styles.hatch} d="M0 0V8" />
          </pattern>
          {readers.map((reader, index) => {
            const y = index * lane + lane / 2;
            const read = reader.asks !== null;
            return (
              <g key={reader.id}>
                <rect
                  className={read ? styles.stream : styles.blank}
                  x={names}
                  y={y - flow / 2}
                  width={(read ? box.width : gate - 12) - names}
                  height={flow}
                  fill={read ? undefined : `url(#${hatch})`}
                />
                <path
                  className={read ? styles.jamb : styles.shut}
                  d={
                    read
                      ? `M${gate} ${y - lane / 2}V${y - flow / 2 - 4}M${gate} ${y + flow / 2 + 4}V${y + lane / 2}`
                      : `M${gate} ${y - lane / 2}V${y + lane / 2}M${gate - 4} ${y - flow / 2}V${y + flow / 2}`
                  }
                />
              </g>
            );
          })}
        </svg>
        <ul className={styles.queue} aria-label="What each module asks">
          {readers.map((reader, index) => (
            <li key={reader.id} className={styles.lane} style={{ top: index * lane, height: lane }}>
              <span className={styles.laneName} style={{ width: names - 16 }}>
                <b>{reader.name}</b>
                <span>{reader.wants}</span>
              </span>
              <span className={styles.laneState} style={{ left: gate + 24 }}>
                {reader.asks === null
                  ? `Not known. ${reader.note ?? 'Reason not given.'}`
                  : (reader.note ?? 'Asks nothing')}
              </span>
              {reader.place ? (
                <Btn action={look} arg={reader.id} className={styles.look}>
                  {openLabel(reader.place)}
                </Btn>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
