import { useMemo, type KeyboardEvent, type PointerEvent } from 'react';
import { pressAction } from '../../../../actions/namedActions';
import { Btn, Segments } from '../../../../components/kit/kit';
import { clockText, eventsUntil, type Run } from '../run/runModel';
import { SPEEDS, type RunClock } from '../run/useRunClock';
import { fmtDuration } from './runTimelineModel';
import styles from './RunScrubber.module.css';

const ARROW = 10;
const ARROW_FAR = 60;

/** How many tasks worked at each time, as one stepped outline in percent. */
function skyline(run: Run): { path: string; most: number } {
  const turns: Array<[at: number, by: number]> = [];
  for (const row of run.timeline.rows) {
    if (row.start === null || row.end === null) continue;
    turns.push([row.start, 1], [row.end, -1]);
  }
  turns.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const span = Math.max(1, run.end - run.start);
  let count = 0;
  let most = 1;
  const steps = turns.map(([at, by]) => {
    count += by;
    most = Math.max(most, count);
    return [((at - run.start) / span) * 100, count] as const;
  });
  const path = steps.map(([x, y]) => `H${x.toFixed(3)}V${(1 - y / most).toFixed(3)}`).join('');
  return { path: `M0 1${path}V1z`, most };
}

/** The handle of the run's clock: drag it, use the arrow keys, or play from 1x to 60x. */
export function RunScrubber({
  run,
  clock,
  nameOf,
}: {
  run: Run;
  clock: RunClock;
  nameOf: (taskId: string) => string;
}) {
  const { at, now, past, playing, speed, move, actions } = clock;
  const { path, most } = useMemo(() => skyline(run), [run]);
  const last = eventsUntil(run, at ?? run.end).shown.at(-1) ?? null;

  if (!run.hasTime) {
    return (
      <p className={styles.none}>
        No times are recorded for these tasks, so there is nothing to rewind.
      </p>
    );
  }

  const span = Math.max(1, run.end - run.start);
  const pct = (time: number) => ((time - run.start) / span) * 100;
  const before = fmtDuration(run.end - now);

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0)
      move({ type: 'seek', at: run.start + ((event.clientX - box.left) / box.width) * span });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const far = event.shiftKey ? ARROW_FAR : ARROW;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => move({ type: 'nudge', by: -far }),
      ArrowDown: () => move({ type: 'nudge', by: -far }),
      ArrowRight: () => move({ type: 'nudge', by: far }),
      ArrowUp: () => move({ type: 'nudge', by: far }),
      PageDown: () => move({ type: 'event', way: -1 }),
      PageUp: () => move({ type: 'event', way: 1 }),
      Home: () => move({ type: 'seek', at: run.start }),
      End: () => move({ type: 'latest' }),
      ' ': () => move({ type: 'play' }),
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    keys[event.key]!();
  };

  return (
    <div
      className={styles.scrubber}
      role="group"
      aria-label="Run scrubber"
      data-past={past || undefined}
    >
      <div className={styles.buttons}>
        <Btn icon action={actions.previous} aria-label="Event before">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 3v10M12 3 6 8l6 5" />
          </svg>
        </Btn>
        <Btn
          action={actions.play}
          className={styles.play}
          data-testid="pipelines-play"
          aria-pressed={playing}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d={playing ? 'M1 1h3v8H1zM6 1h3v8H6z' : 'M2 1l7 4-7 4z'} />
          </svg>
          {playing ? 'Pause' : 'Play'}
        </Btn>
        <Btn icon action={actions.next} aria-label="Event after">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M12 3v10M4 3l6 5-6 5" />
          </svg>
        </Btn>
      </div>

      <div
        className={styles.track}
        role="slider"
        tabIndex={0}
        data-testid="pipelines-scrubber"
        aria-label="Moment of the run"
        aria-valuemin={Math.round(run.start)}
        aria-valuemax={Math.round(run.end)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={`${clockText(now)}, ${past ? `the past, ${before} before the latest moment` : 'the latest moment'}`}
        title="Drag, or use the arrow keys. Shift goes further, Page Up and Page Down go from event to event, Space plays."
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons & 1) follow(event);
        }}
        onKeyDown={onKeyDown}
      >
        <svg
          className={styles.sky}
          viewBox="0 0 100 1"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path className={styles.skyLine} d={path} />
        </svg>
        <svg
          className={styles.sky}
          viewBox="0 0 100 1"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ clipPath: `inset(0 ${100 - pct(now)}% 0 0)` }}
        >
          <path className={styles.skyFill} d={path} />
        </svg>
        <span className={styles.ticks} aria-hidden="true">
          {run.events.map((event) =>
            event.late || event.at === null ? null : (
              <span
                key={event.id}
                className={styles.tick}
                data-tone={event.tone}
                data-future={event.at > now || undefined}
                style={{ left: `${pct(event.at)}%` }}
              />
            ),
          )}
        </span>
        <span className={styles.handle} style={{ left: `${pct(now)}%` }} aria-hidden="true" />
      </div>

      <div className={styles.end}>
        <Btn action={actions.latest} data-testid="pipelines-latest">
          Latest
        </Btn>
      </div>

      <div className={styles.second}>
        <p className={styles.moment} data-testid="pipelines-moment">
          <strong className={styles.tag}>{past ? 'PAST' : 'LATEST'}</strong>
          <span className={styles.clock}>{clockText(now)}</span>
        </p>
        <p className={styles.line} data-testid="pipelines-moment-line">
          {last ? (
            <>
              <span className={styles.who}>{nameOf(last.taskId)}</span> {last.text}
            </>
          ) : (
            'Nothing was written yet'
          )}
          <span className="sr-only">{`. At most ${most} tasks ran side by side.`}</span>
        </p>
        <div className={styles.speeds}>
          <Segments
            ariaLabel="Playing speed"
            value={String(speed)}
            onSelect={(value) => pressAction(actions.speed.name, value)}
            options={SPEEDS.map((item) => ({
              value: String(item),
              label: `${item}x`,
              attrs: { 'data-speed': String(item) },
            }))}
          />
        </div>
      </div>
    </div>
  );
}
