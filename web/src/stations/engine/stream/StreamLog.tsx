import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { pressAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Empty } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { clockText, FAILED, KIND_MARK, KINDS, PAST_MARK, tookText, type StreamLine, type StreamNames } from './lines';
import type { Seen } from './seen';
import { placeOf, type StreamState, type StreamStore } from './streamStore';
import styles from './Stream.module.css';

/** Height of one line, the same as in the style sheet. */
const ROW = 20;
/** Lines drawn above and below what is seen, so that a fast scroll does not show bare ground. */
const EXTRA = 12;

/** The text with every place where the search fits marked. */
export function Marked({ text, wanted }: { text: string; wanted: string }) {
  if (!wanted) return text;
  const low = text.toLowerCase();
  const find = wanted.toLowerCase();
  const parts = [];
  let from = 0;
  for (let at = low.indexOf(find); at >= 0; at = low.indexOf(find, from)) {
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + find.length)}</mark>);
    from = at + find.length;
  }
  return parts.length ? [...parts, text.slice(from)] : text;
}

const LogRow = memo(function LogRow({
  line,
  index,
  names,
  wanted,
  chosen,
  running,
  past,
  wide,
}: {
  line: StreamLine;
  index: number;
  names: StreamNames;
  wanted: string;
  chosen: boolean;
  running: boolean;
  /** A failure that the run got past. */
  past: boolean;
  wide: boolean;
}) {
  const kind = KINDS[line.kind]!;
  const run = names.runs[line.run];
  return (
    <div
      id={`stream-line-${index}`}
      className={styles.row}
      role="option"
      aria-selected={chosen}
      data-kind={kind}
      data-line={index}
      data-running={running || undefined}
      data-past={past || undefined}
    >
      <span>{clockText(line.at)}</span>
      <span>{run?.name}</span>
      {wide ? <span>{run?.by}</span> : null}
      <span>{names.tools[line.tool]}</span>
      <span className={styles.kind}>
        <span aria-hidden="true">{past ? PAST_MARK : KIND_MARK[kind]}</span> {running ? 'running' : kind}
      </span>
      <span className={styles.text}>
        <Marked text={line.text} wanted={wanted} />
      </span>
      <span className={styles.took}>{tookText(line.took)}</span>
    </div>
  );
});

/** The log. Only the lines that are seen are in the page, so its length does not matter. */
export function StreamLog({
  store,
  state,
  source,
  actions,
  seen,
  wide,
  held,
}: {
  store: StreamStore;
  state: StreamState;
  source: Source;
  actions: StreamActions;
  seen: Seen;
  wide: boolean;
  /** What waits for the end of a pause, in words. */
  held: string;
}) {
  const { hits, lines, names, question, chosen, follow, shown, pausedAt, doing, since, loading, look, open } = state;
  // The ledger does not say who runs a run, so it gets no column of blanks.
  const agents = wide && names.runs.some((run) => run.by !== null);
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(400);

  const boxRef = useCallback((element: HTMLDivElement | null) => {
    box.current = element;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const total = hits.length * ROW;
  const from = Math.max(0, Math.floor(top / ROW) - EXTRA);
  const until = Math.min(hits.length, Math.ceil((top + height) / ROW) + EXTRA);

  // The newest line stays in view while the log follows.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !follow) return;
    element.scrollTop = total;
    setTop(element.scrollTop);
  }, [follow, total, height]);

  // A jump puts the chosen line a third from the top, so that what led to it is in view too.
  const jumped = useRef(shown);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || jumped.current === shown) return;
    jumped.current = shown;
    const wanted = chosen?.to ?? look;
    if (wanted === null) return;
    element.scrollTop = Math.max(0, placeOf(hits, wanted) - Math.floor(height / 3 / ROW)) * ROW;
    setTop(element.scrollTop);
  }, [shown, chosen, look, hits, height]);

  const firstSeen = lines[hits[Math.min(hits.length - 1, Math.floor(top / ROW))] ?? -1]?.at;
  const lastSeen = lines[hits[Math.min(hits.length - 1, Math.floor((top + height) / ROW))] ?? -1]?.at;
  useLayoutEffect(() => {
    seen.set(firstSeen === undefined || lastSeen === undefined ? null : { from: firstSeen, to: lastSeen });
  }, [seen, firstSeen, lastSeen]);

  const onScroll = () => {
    const element = box.current!;
    // Drawn before this frame is shown: a frame later a long jump would show bare ground.
    flushSync(() => setTop(element.scrollTop));
    // Going up stops the following. Coming back to the end starts it again.
    store.setFollow(element.scrollTop + element.clientHeight >= element.scrollHeight - ROW / 2);
  };

  const onClick = (event: MouseEvent) => {
    // Dragging over text selects text, and that is not a choice of lines.
    if (!event.shiftKey && !(window.getSelection()?.isCollapsed ?? true)) return;
    const row = (event.target as Element).closest('[data-line]');
    if (row) store.choose(Number(row.getAttribute('data-line')), event.shiftKey);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      if (!chosen || !(window.getSelection()?.isCollapsed ?? true)) return;
      event.preventDefault();
      pressAction(actions.copy.name);
      return;
    }
    if (!hits.length || event.metaKey || event.ctrlKey || event.altKey) return;
    const page = Math.max(1, Math.floor(height / ROW) - 1);
    const last = hits.length - 1;
    const at = chosen ? placeOf(hits, chosen.to) : Math.min(last, Math.floor((top + height) / ROW));
    const moves: Record<string, number> = {
      ArrowUp: at - 1,
      ArrowDown: at + 1,
      PageUp: at - page,
      PageDown: at + page,
      Home: 0,
      End: last,
    };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    const next = Math.min(last, Math.max(0, moves[event.key]!));
    store.choose(hits[next]!, event.shiftKey);
    const element = box.current!;
    if (next * ROW < element.scrollTop) element.scrollTop = next * ROW;
    else if ((next + 1) * ROW > element.scrollTop + element.clientHeight) element.scrollTop = (next + 1) * ROW - element.clientHeight;
  };

  const low = chosen ? Math.min(chosen.from, chosen.to) : -1;
  const high = chosen ? Math.max(chosen.from, chosen.to) : -1;
  const rows = useMemo(() => {
    const out = [];
    for (let place = from; place < until; place += 1) out.push(hits[place]!);
    return out;
  }, [hits, from, until]);

  return (
    <Panel title="Log" source={source} className={styles.log} data-testid="stream-log">
      <div className={styles.columns} data-wide={agents || undefined}>
        <span>Time</span>
        <span>Run</span>
        {agents ? <span>Agent</span> : null}
        <span>Tool</span>
        <span>Type</span>
        <span>Text</span>
        <span className={styles.end}>
          {pausedAt !== null ? (
            <span data-testid="stream-held">
              ‖ Paused at {clockText(pausedAt).slice(0, 8)} · {held}
            </span>
          ) : null}
          {!hits.length ? null : follow && pausedAt === null ? (
            <span>▾ Following</span>
          ) : follow ? null : (
            <Btn action={actions.newest} data-testid="stream-newest">
              ▾ Newest
            </Btn>
          )}
        </span>
      </div>
      <div
        ref={boxRef}
        className={styles.lines}
        role="listbox"
        aria-label="Lines"
        aria-multiselectable="true"
        aria-activedescendant={chosen ? `stream-line-${chosen.to}` : undefined}
        tabIndex={0}
        data-testid="stream-lines"
        data-wide={agents || undefined}
        onScroll={onScroll}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {hits.length ? (
          <div role="presentation" style={{ height: total }}>
            <div role="presentation" style={{ transform: `translateY(${from * ROW}px)` }}>
              {rows.map((index) => {
                const line = lines[index]!;
                return (
                  <LogRow
                    key={index}
                    index={index}
                    line={line}
                    names={names}
                    wanted={question.text}
                    chosen={index >= low && index <= high}
                    past={line.kind === FAILED && !open.has(index)}
                    running={doing[line.run] === 'running' && since[line.run] === index}
                    wide={agents}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <Empty
            title={loading ? 'Reading the lines' : 'No line matches'}
            loading={loading}
          >
            {loading ? null : <p>Clear the filter, or search for something shorter.</p>}
          </Empty>
        )}
      </div>
    </Panel>
  );
}
