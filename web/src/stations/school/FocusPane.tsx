import { useEffect, useRef } from 'react';
import type { NamedAction } from '../../actions/namedActions';
import { BigNumber, Panel, type Source } from '../../components/deck';
import { Btn, KeyValue, Meta } from '../../components/kit/kit';
import { clock, hoursText, whenText, type SchoolExam, type SchoolTask } from './model';
import { useBox } from './useBox';
import styles from './FocusPane.module.css';

const MINUTE = 60_000;

const minuteText = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** One block, close up. The line falls with the real clock, from the work left now to the work left after. */
function Approach({ passed, minutes, startedAt, left }: { passed: number; minutes: number; startedAt: number; left: number }) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 900, height: 480 });
  const after = Math.max(0, left - minutes / 60);
  const lands = after === 0;
  const start = 64;
  const end = width - 24;
  const high = 56;
  const ground = height - 64;
  const low = lands ? ground : ground - (ground - high) * (after / left);
  const x = (minute: number) => start + (minute / minutes) * (end - start);
  const y = (minute: number) => high + (minute / minutes) * (low - high);
  const at = Math.min(minutes, passed);
  const labels = minutes > 60 ? 15 : minutes > 20 ? 5 : 1;
  const ticks = Array.from({ length: Math.floor(minutes) + 1 }, (_, index) => index);
  return (
    <div ref={ref} className={styles.plot}>
      <svg className={styles.art} width={width} height={height} aria-hidden="true">
        <path className={styles.passed} d={`M${start} ${high}L${x(at)} ${y(at)}V${ground}H${start}Z`} />
        <path className={styles.plan} d={`M${start} ${high}L${end} ${low}`} />
        {ticks
          .filter((minute) => minute % labels === 0)
          .map((minute) => (
            <g key={minute} className={styles.tick}>
              <path d={`M${Math.round(x(minute)) + 0.5} ${high - 16}V${ground}`} />
              <text x={x(minute)} y="20">
                {clock(startedAt + minute * MINUTE)}
              </text>
            </g>
          ))}
        <rect className={styles.strip} x={start} y={ground} width={end - start} height="32" />
        <path
          className={styles.minutes}
          d={ticks.map((minute) => `M${x(minute)} ${ground + 32}v${minute % 5 ? -6 : -14}`).join('')}
        />
        <rect className={styles.done} x={start} y={ground} width={x(at) - start} height="8" />
        <text className={styles.level} x={start - 8} y={high + 4}>
          {hoursText(left)}
        </text>
        <text className={styles.level} x={start - 8} y={low + 4}>
          {low - high > 20 ? hoursText(after) : ''}
        </text>
        <text className={styles.end} x={end} y={ground + 52}>
          {lands ? 'the work is done here' : `${hoursText(after)} left after this block`}
        </text>
        <path className={styles.line} d={`M${start} ${high}L${x(at)} ${y(at)}`} />
        <path className={styles.drop} d={`M${Math.round(x(at)) + 0.5} ${high - 16}V${ground + 32}`} />
        <rect className={styles.marker} x={x(at) - 5} y={y(at) - 5} width="10" height="10" />
      </svg>
      <div className={styles.scan} style={{ left: start, right: 24, height: ground }} aria-hidden="true" />
    </div>
  );
}

export function FocusPane({
  task,
  exam,
  lock,
  left,
  others,
  now,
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
  now: number;
  source: Source;
  asking: boolean;
  ask: NamedAction;
  stay: NamedAction;
  end: NamedAction;
}) {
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
  return (
    <div className={styles.pane} data-testid="school-focus">
      <Panel title="Focus lock" source={source} hero className={styles.hero}>
        <div className={styles.head}>
          <BigNumber
            label="Time left"
            value={Math.max(0, Math.round(lock.minutes * 60 - passed * 60))}
            format={minuteText}
            signal={over ? { tone: 'ok', word: 'block complete' } : { tone: 'run', word: 'running' }}
          />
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
            <Btn ref={askRef} action={over ? end : ask} data-testid="school-focus-end">
              {over ? 'Finish block' : 'End focus'}
            </Btn>
          )}
        </div>
        <Approach passed={passed} minutes={lock.minutes} startedAt={lock.startedAt} left={left} />
      </Panel>
      <Panel title="This block" source={{ ...source, reason: undefined }}>
        <KeyValue
          rows={[
            ['Course', task.course],
            ['Due', task.due === null ? 'No due date' : whenText(task.due, now)],
            ['Weight', task.weight === null ? 'not known' : `${task.weight}% of the course`],
            ['Work left', hoursText(left)],
            ['Started', clock(lock.startedAt)],
          ]}
        />
        {open.length ? (
          <div className={styles.open}>
            <Meta>Topics not covered yet</Meta>
            <ul>
              {open.map((topic) => (
                <li key={topic.name}>
                  <span aria-hidden="true">□ </span>
                  {topic.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <Meta>The lock covers School only. It does not silence other apps, and it hands nothing in.</Meta>
      </Panel>
    </div>
  );
}
