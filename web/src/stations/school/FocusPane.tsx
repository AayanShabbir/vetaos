import { useEffect, useRef } from 'react';
import type { NamedAction } from '../../actions/namedActions';
import { Panel, type Source } from '../../components/deck';
import { Btn, Meta, StateChip } from '../../components/kit/kit';
import {
  clock,
  hoursText,
  whenText,
  type SchoolExam,
  type SchoolTask,
  type StudyBlock,
} from './model';
import { useBox } from './useBox';
import { useClock } from './useClock';
import styles from './FocusPane.module.css';

const MINUTE = 60_000;

const minuteText = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/**
 * One block, close up. One column is one minute, as high as the work that is left when it begins.
 * Minutes that passed are solid, the one that runs is white-hot and fills up, the rest is open.
 */
function Approach({
  passed,
  minutes,
  startedAt,
  left,
}: {
  passed: number;
  minutes: number;
  startedAt: number;
  left: number;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 900, height: 480 });
  const after = Math.max(0, left - minutes / 60);
  const start = 64;
  const end = width - 8;
  const high = 48;
  const ground = height - 40;
  const slot = (end - start) / minutes;
  const x = (minute: number) => start + minute * slot;
  const y = (minute: number) =>
    ground - ((ground - high) * Math.max(0, left - minute / 60)) / Math.max(left, 1 / 60);
  const labels = minutes > 60 ? 15 : minutes > 20 ? 5 : 1;
  const whole = Math.ceil(minutes);
  const columns = Array.from({ length: whole }, (_, minute) => {
    const x0 = Math.round(x(minute)) + 1;
    const x1 = Math.round(x(Math.min(minutes, minute + 1))) - (slot > 6 ? 2 : 1);
    const top = Math.min(ground - 4, Math.round(y(minute)));
    return { minute, x: x0, width: Math.max(1, x1 - x0), y: top, height: ground - top };
  });
  const running = passed < minutes ? columns[Math.floor(passed)] : undefined;
  const part = passed - Math.floor(passed);
  return (
    <div ref={ref} className={styles.plot}>
      <svg className={styles.art} width={width} height={height} aria-hidden="true">
        {columns
          .filter(({ minute }) => minute % labels === 0)
          .map(({ minute }) => (
            <g key={minute} className={styles.tick}>
              <path d={`M${Math.round(x(minute)) + 0.5} ${high - 20}V${ground + 8}`} />
              <text x={Math.round(x(minute)) + 6} y="16">
                {clock(startedAt + minute * MINUTE)}
              </text>
            </g>
          ))}
        {columns.map((column) => (
          <rect
            key={column.minute}
            className={column.minute < Math.floor(passed) ? styles.done : styles.open}
            x={column.x + 0.5}
            y={column.y + 0.5}
            width={Math.max(1, column.width - 1)}
            height={column.height - 1}
          />
        ))}
        {running ? (
          <g className={styles.running}>
            <rect
              className={styles.fill}
              x={running.x}
              y={Math.round(ground - running.height * part)}
              width={running.width}
              height={Math.round(running.height * part)}
            />
            <rect
              className={styles.frame}
              x={running.x + 0.5}
              y={running.y + 0.5}
              width={Math.max(1, running.width - 1)}
              height={running.height - 1}
            />
          </g>
        ) : null}
        <path className={styles.ground} d={`M${start} ${ground + 0.5}H${end}`} />
        <text className={styles.level} x={start - 12} y={high + 12}>
          {hoursText(left)}
        </text>
        <text className={styles.level} x={start - 12} y={ground + 4}>
          0 h
        </text>
        <text x={start} y={ground + 28}>
          one column = one minute, height = work left
        </text>
        <text className={styles.level} x={end} y={ground + 28}>
          {after === 0 ? 'the work is done here' : `${hoursText(after)} left after this block`}
        </text>
      </svg>
      <div
        className={styles.scan}
        style={{ top: high, left: start, right: 8, height: ground - high }}
        aria-hidden="true"
      />
    </div>
  );
}

/** Only this task is on the screen: the clock, the block, and what this task still needs. */
export function FocusPane({
  task,
  exam,
  lock,
  left,
  others,
  blocks,
  source,
  asking,
  ask,
  stay,
  end,
}: {
  task: SchoolTask;
  exam: SchoolExam | null;
  lock: { startedAt: number; minutes: number };
  left: number;
  others: number;
  /** The study blocks of this task. */
  blocks: readonly StudyBlock[];
  source: Source;
  asking: boolean;
  ask: NamedAction;
  stay: NamedAction;
  end: NamedAction;
}) {
  const minute = useClock(MINUTE);
  const ends = lock.startedAt + lock.minutes * MINUTE;
  // When the block is over nothing counts any more, so the seconds stop.
  const now = useClock(minute >= ends ? MINUTE : 1000);
  const passed = Math.max(0, (now - lock.startedAt) / MINUTE);
  const over = passed >= lock.minutes;
  const counted = Math.floor(Math.min(passed, lock.minutes));
  const stayRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) stayRef.current?.focus();
    else if (asked.current) askRef.current?.focus();
    asked.current = asking;
  }, [asking]);
  const open = exam?.topics.filter((topic) => !topic.covered) ?? [];
  const coming = blocks.filter((block) => block.start >= ends).slice(0, 4);
  const facts: Array<[string, string]> = [
    ['Course', task.course],
    ['Due', task.due === null ? 'No due date' : whenText(task.due, minute)],
    ['Weight', task.weight === null ? 'not known' : `${task.weight}% of the course`],
    ['Work left at the start', hoursText(left)],
    [
      'After this block',
      coming.length
        ? coming.map((block) => `${whenText(block.start, minute)}–${clock(block.end)}`).join(', ')
        : 'no other block is planned',
    ],
    ...(open.length
      ? [['Topics not covered yet', open.map((topic) => topic.name).join(', ')] as [string, string]]
      : []),
  ];
  return (
    <div className={styles.pane} data-testid="school-focus">
      <Panel title="Focus lock" source={source} hero className={styles.hero}>
        <div className={styles.head}>
          <div className={styles.time}>
            <span className={styles.label}>
              Time left{' '}
              <span className={over ? undefined : styles.live}>
                <StateChip tone="ok">{over ? 'block complete' : 'running'}</StateChip>
              </span>
            </span>
            <span className={styles.clock} role="timer" aria-label="Time left">
              {minuteText(lock.minutes * 60 - passed * 60)}
            </span>
          </div>
          <div className={styles.words}>
            <h2>{task.title}</h2>
            <span>
              {others} other {others === 1 ? 'task is' : 'tasks are'} out of sight until you end this.
            </span>
          </div>
          {asking ? (
            <div className={styles.ask} role="alertdialog" aria-label="End focus?">
              <span>
                End now? {counted} of {Math.round(lock.minutes)} min count as worked.
              </span>
              <Btn ref={stayRef} variant="chosen" action={stay}>
                Stay
              </Btn>
              <Btn action={end} data-testid="school-focus-confirm">
                End focus
              </Btn>
            </div>
          ) : (
            <div className={styles.finish}>
              {over ? <span>All {Math.round(lock.minutes)} min count as worked.</span> : null}
              <Btn
                ref={askRef}
                variant={over ? 'chosen' : 'outline'}
                action={over ? end : ask}
                data-testid="school-focus-end"
              >
                {over ? 'Finish block' : 'End focus'}
              </Btn>
            </div>
          )}
        </div>
        <dl className={styles.facts}>
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Approach passed={passed} minutes={lock.minutes} startedAt={lock.startedAt} left={left} />
        <Meta>The lock covers School only. It does not silence other apps, and it hands nothing in.</Meta>
      </Panel>
    </div>
  );
}
