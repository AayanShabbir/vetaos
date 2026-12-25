import { useMemo, type RefObject } from 'react';
import type { SourceState } from '../../components/deck';
import { waited, type Ask, type Inbox } from './asks';
import { gateLayout } from './gate';
import { useBox } from './useBox';
import styles from './Inbox.module.css';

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
          {rows.map(({ ask, middle, bands }) => {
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
                {bands.length ? null : (
                  <line className={styles.thread} x1={rowWidth} x2={gate} y1={middle} y2={middle} />
                )}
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
          {rows.map(({ ask, top, height: high, nodes }) => {
            const on = ask.id === picked;
            const age = waited(ask.since, now);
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
                    <b className={styles.count} data-none={ask.holds.length === 0 || undefined}>
                      {ask.holds.length}
                    </b>
                    <span>held</span>
                  </span>
                  <span className={styles.askText}>
                    <span className={styles.askTitle} title={ask.title}>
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
                {nodes.length ? null : (
                  <span
                    className={styles.alone}
                    data-on={on || undefined}
                    style={{ left: steps[0], top, height: high }}
                  >
                    {ask.holdsNote}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

const LANE = 56;

/** With an empty queue the gate stands open for what was read, and stays dotted for what was not. */
export function OpenGate({ readers }: { readers: Inbox['readers'] }) {
  const [ref, box] = useBox<HTMLDivElement>({ width: 800, height: 420 });
  const lane = Math.min(168, Math.max(LANE, Math.floor((box.height - 28) / readers.length)));
  const names = Math.round(Math.min(280, box.width * 0.24));
  const gate = Math.round(box.width * 0.56);
  const flow = Math.round(lane * 0.4);
  const height = lane * readers.length;
  return (
    <div ref={ref} className={styles.gate} data-testid="inbox-open-gate">
      <div className={styles.gateHeads} aria-hidden="true">
        <span style={{ left: 0 }}>Module</span>
        <span className={styles.gateHead} data-open="" style={{ left: gate }}>
          Your answer
        </span>
      </div>
      <div className={styles.gateField} style={{ height }}>
        <svg className={styles.gateArt} width={box.width} height={height} aria-hidden="true">
          {readers.map((reader, index) => {
            const y = index * lane + lane / 2;
            if (reader.asks === null) {
              return (
                <g key={reader.id}>
                  <line className={styles.thread} x1={names} x2={gate - 16} y1={y} y2={y} />
                  <path className={styles.shut} d={`M${gate} ${y - lane / 2}V${y + lane / 2}`} />
                </g>
              );
            }
            return (
              <g key={reader.id}>
                <rect
                  className={styles.stream}
                  x={names}
                  y={y - flow / 2}
                  width={box.width - names}
                  height={flow}
                />
                <path
                  className={styles.jamb}
                  d={`M${gate} ${y - lane / 2}V${y - flow / 2 - 4}M${gate} ${y + flow / 2 + 4}V${y + lane / 2}`}
                />
              </g>
            );
          })}
        </svg>
        <ul className={styles.queue} aria-label="What each module asks">
          {readers.map((reader, index) => (
            <li
              key={reader.id}
              className={styles.lane}
              style={{ top: index * lane, height: lane }}
              data-read={reader.asks !== null || undefined}
            >
              <b style={{ width: names - 16 }}>{reader.name}</b>
              <span style={{ left: gate + 16 }}>
                {reader.asks === null
                  ? `Not known. ${reader.note ?? 'Reason not given.'}`
                  : (reader.note ?? 'Asks nothing')}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
