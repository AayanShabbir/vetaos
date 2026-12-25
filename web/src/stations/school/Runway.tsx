import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BigNumber, decimals } from '../../components/deck';
import { roundUp } from '../../components/deck/format';
import { StateChip } from '../../components/kit/kit';
import { DayColumns } from './DayColumns';
import {
  addDays,
  clock,
  dayName,
  dayPosition,
  dayStart,
  descent,
  hoursText,
  isFull,
  leadDays,
  LETTER,
  type PlanRules,
  type SchoolPlan,
  type SchoolTask,
  uncounted,
} from './model';
import { useBox } from './useBox';
import styles from './Runway.module.css';

const LEFT = 44;
const RIGHT = 12;
const RULER = 40;
const one = decimals(1);

/** The size of a plate: its area is the weight in the grade. */
export function plateSide(weight: number | null, largest: number): number {
  return weight === null ? 16 : Math.max(8, Math.round(Math.sqrt(weight / 25) * largest));
}

function stateOf(task: SchoolTask, plan: SchoolPlan, now: number): string | null {
  if (task.due === null) return 'holding';
  if (task.due <= now) return 'late';
  const short = plan.short[task.id];
  if (short) return `${hoursText(short)} short`;
  return task.hours === null ? 'hours not known' : null;
}

/** Where a slope begins: at its usual lead, or earlier when its first study block is. */
function slopeStart(task: SchoolTask, plan: SchoolPlan, now: number): number {
  const lead = addDays(dayStart(task.due!), -leadDays(task.hours!));
  return Math.max(now, Math.min(lead, descent(task, plan)[0]?.at ?? Infinity));
}

interface SlopeName {
  id: string;
  x: number;
  y: number;
  text: string;
}

/** Puts a name at the head of each slope. One that would lie on another goes a line higher. */
function placeNames(
  heads: readonly SlopeName[],
  bounds: { top: number; right: number },
): SlopeName[] {
  const placed: SlopeName[] = [];
  const wide = (name: SlopeName) => name.text.length * LETTER + 8;
  for (const head of heads) {
    if (head.x + wide(head) > bounds.right) continue;
    const y = [0, 1, 2]
      .map((line) => head.y - line * 16)
      .find(
        (at) =>
          at > bounds.top &&
          !placed.some(
            (other) =>
              Math.abs(other.y - at) < 16 && head.x < other.x + wide(other) && other.x < head.x + wide(head),
          ),
      );
    if (y !== undefined) placed.push({ ...head, y });
  }
  return placed;
}

export interface RunwayProps {
  tasks: readonly SchoolTask[];
  /** Graded work after the rows of the board. It is drawn, but it has no row to open. */
  later: readonly SchoolTask[];
  practice: readonly SchoolTask[];
  /** Null when nothing was read: the runway is drawn, and nothing is on it. */
  plan: SchoolPlan | null;
  rules: PlanRules | null;
  now: number;
  selectedId: string | null;
  onMove: (id: string) => void;
  onOpen: (id: string) => void;
  rowRefs: { current: Record<string, HTMLButtonElement | null> };
  listLabel: string;
  /** Example rows are named one by one only when the owner's rows stand between them. */
  mixed: boolean;
  /** What stands in the sky when there is no plan. */
  children?: ReactNode;
}

/**
 * Time runs from left to right. The slope of a task falls from the work that is left to its landing,
 * its plate is as large as its weight, and under the runway the work is fitted into the free hours.
 */
export function Runway({
  tasks,
  later,
  practice,
  plan,
  rules,
  now,
  selectedId,
  onMove,
  onOpen,
  rowRefs,
  listLabel,
  mixed,
  children,
}: RunwayProps) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 760, height: 660 });
  const [hovered, setHovered] = useState<string | null>(null);
  const clip = useId();
  const hatch = useId();
  const active = hovered ?? selectedId;

  const plotWidth = width - LEFT - RIGHT;
  const count = Math.min(28, Math.max(7, Math.floor(plotWidth / 58)));
  const before = count >= 21 ? 3 : 2;
  const today = dayStart(now);
  const origin = addDays(today, -before);
  const dayWidth = plotWidth / count;
  const x = (days: number) => LEFT + days * dayWidth;
  const xAt = (at: number) => x(Math.min(count, Math.max(0, dayPosition(at, origin))));
  const outside = (at: number) => dayPosition(at, origin) > count || dayPosition(at, origin) < 0;

  const tall = height > 1000;
  const lane = tall ? 32 : 26;
  const strip = tall ? 88 : plan ? 64 : 48;
  const lanes = Math.min(tasks.length * lane, Math.round(height * 0.4));
  // Without a plan there are no hours to draw, so the sky gets the room for its message.
  const fit = plan ? Math.round(height * (tall ? 0.24 : 0.19)) : 32;
  const ground = height - strip - lanes - fit - (plan ? 24 : 0) - (lanes ? 24 : 16);
  const skyTop = RULER;
  const laneTop = ground + strip + 8;
  const fitTop = laneTop + lanes + (lanes ? 16 : 8);
  const middle = ground + strip / 2;

  const beyond = later.filter((task) => task.due !== null && !outside(task.due));
  const flights = [...tasks, ...beyond];
  const drills = new Set(practice.map((task) => task.id));
  const heights = flights.map((task) => plan?.left[task.id] ?? 0);
  const top = roundUp(Math.max(4, ...heights));
  const y = (hours: number) => ground - (hours / top) * (ground - skyTop - 24);
  const step = top > 12 ? 4 : top > 5 ? 2 : 1;
  const levels = Array.from({ length: Math.floor(top / step) }, (_, index) => (index + 1) * step);

  const nowX = xAt(now);
  const nowMinute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const crunch = plan?.crunch ?? null;
  const crunchSpan = crunch
    ? { from: Math.max(nowX, xAt(crunch.from)), to: xAt(addDays(crunch.to, 1)) }
    : null;
  const unknown = uncounted(tasks);
  const short = crunch?.short ?? 0;
  const names = plan
    ? placeNames(
        flights.flatMap((task) => {
          const hours = plan.left[task.id];
          if (task.due === null || task.hours === null || !hours || task.due <= now) return [];
          const at = { id: task.id, x: xAt(slopeStart(task, plan, now)) + 6, y: Math.round(y(hours)) - 6 };
          return at.y > ground - 40 ? [] : [{ ...at, text: `${task.title} ${hoursText(hours)}` }];
        }),
        { top: skyTop + 8, right: width - RIGHT },
      )
    : [];
  const landing = flights.filter((task) => task.due !== null && task.due > now && !outside(task.due));

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tasks.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(index + 1, last),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    };
    if (Object.hasOwn(moves, event.key)) {
      event.preventDefault();
      const next = tasks[moves[event.key]!];
      if (!next) return;
      onMove(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(tasks[index]!.id);
    }
  };

  return (
    <div className={styles.runway}>
      <div className={styles.answer}>
        <BigNumber
          label="Work that does not fit"
          // With a task whose hours nobody knows, "nothing is left over" cannot be said.
          value={plan && (short || !unknown) ? short : null}
          unit="h"
          format={one}
          signal={
            plan
              ? crunch
                ? { tone: 'wait', word: 'crunch' }
                : unknown
                  ? undefined
                  : { tone: 'ok', word: 'clear' }
              : undefined
          }
        />
        <p className={styles.words} data-testid="school-forecast">
          {!plan ? (
            'The forecast needs due dates, hours of work and free hours. None were read.'
          ) : crunch ? (
            <>
              <strong>
                {dayName(crunch.from)} to {dayName(crunch.to)}
              </strong>
              <span>
                {hoursText(crunch.need)} of work, {hoursText(crunch.free)} free.
              </span>
              <span>
                {short > 0
                  ? 'Start earlier, or let something go.'
                  : unknown
                    ? 'What is counted fits, with no room to spare.'
                    : 'It fits, with no room to spare.'}
              </span>
            </>
          ) : (
            <>
              <strong>
                {unknown ? 'Every task that is counted lands on time.' : 'Every dated task lands on time.'}
              </strong>
              <span>{hoursText(plan.spare)} stay free in the next 28 days.</span>
            </>
          )}
          {plan && unknown ? (
            <span data-testid="school-uncounted">
              {unknown} {unknown === 1 ? 'task is' : 'tasks are'} not counted: the hours of work are not
              known.
            </span>
          ) : null}
        </p>
      </div>

      <div ref={ref} className={styles.plot} data-empty={plan ? undefined : ''}>
        <svg className={styles.art} width={width} height={height} aria-hidden="true">
          <defs>
            <clipPath id={clip}>
              <rect x={LEFT} y="0" width={plotWidth} height={height} />
            </clipPath>
            <pattern id={hatch} width="8" height="8" patternUnits="userSpaceOnUse">
              <path className={styles.hatch} d="M-2 2l4-4M0 8l8-8M6 10l4-4" />
            </pattern>
          </defs>

          {crunchSpan ? (
            <g className={styles.crunch}>
              <rect
                x={crunchSpan.from}
                y={RULER - 8}
                width={crunchSpan.to - crunchSpan.from}
                height={ground - RULER + 8}
                fill={`url(#${hatch})`}
              />
              <path
                d={`M${crunchSpan.from + 0.5} ${ground}V${RULER - 7.5}H${crunchSpan.to - 0.5}V${ground}M${crunchSpan.from + 0.5} ${fitTop + fit + 4.5}H${crunchSpan.to - 0.5}`}
              />
            </g>
          ) : null}

          {Array.from({ length: count }, (_, index) => {
            const at = addDays(origin, index);
            const date = new Date(at);
            const weekend = date.getDay() === 0 || date.getDay() === 6;
            const first = index === 0 || date.getDate() === 1;
            const left = Math.round(x(index)) + 0.5;
            return (
              <g key={at} className={styles.day}>
                <line x1={left} x2={left} y1={RULER - 8} y2={ground} />
                <line x1={left} x2={left} y1={fitTop} y2={fitTop + fit} />
                <text
                  x={left + 5}
                  y="14"
                  className={at === today ? styles.today : undefined}
                  data-weekend={weekend || undefined}
                >
                  {date.toLocaleDateString('en-US', { weekday: 'short' })} {date.getDate()}
                </text>
                {first ? (
                  <text x={left + 5} y="28" data-weekend="">
                    {date.toLocaleDateString('en-US', { month: 'short' })}
                  </text>
                ) : null}
              </g>
            );
          })}
          {crunchSpan && crunchSpan.to - crunchSpan.from > 72 ? (
            <text className={styles.crunchName} x={(crunchSpan.from + crunchSpan.to) / 2} y="28">
              ◆ CRUNCH
            </text>
          ) : null}

          <g className={styles.levels}>
            {levels.map((level) => (
              <g key={level}>
                <line
                  x1={LEFT}
                  x2={width - RIGHT}
                  y1={Math.round(y(level)) + 0.5}
                  y2={Math.round(y(level)) + 0.5}
                />
                {plan ? (
                  <text x={LEFT - 8} y={y(level) + 4}>
                    {level} h
                  </text>
                ) : null}
              </g>
            ))}
          </g>

          {/* Slopes first, so that where they lie over each other the sky gets lighter. */}
          <g clipPath={`url(#${clip})`}>
            {plan
              ? flights.map((task) => {
                  if (task.due === null || task.hours === null || task.due <= now) return null;
                  const hours = plan.left[task.id] ?? 0;
                  const points = descent(task, plan);
                  const from = x(dayPosition(slopeStart(task, plan, now), origin));
                  const to = x(dayPosition(task.due, origin));
                  const short = plan.short[task.id] ?? 0;
                  const path = [`M${from} ${y(hours)}`]
                    .concat(points.map((p) => `L${x(dayPosition(p.at, origin))} ${y(p.hours)}`))
                    .join('');
                  return (
                    <g
                      key={task.id}
                      className={styles.slope}
                      data-active={active === task.id || undefined}
                      data-dim={(active !== null && active !== task.id) || undefined}
                    >
                      <path
                        className={styles.wedge}
                        d={`M${from} ${y(hours)}L${to} ${ground}H${from}Z`}
                      />
                      <path className={styles.edge} d={`M${from} ${y(hours)}L${to} ${ground}`} />
                      <path
                        className={styles.steps}
                        d={`${path}${short ? `H${to}` : ''}`}
                      />
                      {short ? (
                        <path className={styles.short} d={`M${to} ${y(short)}V${ground}`} />
                      ) : null}
                    </g>
                  );
                })
              : null}
          </g>
          {plan
            ? flights.map((task) => {
                const short = plan.short[task.id];
                if (!short || task.due === null || outside(task.due)) return null;
                const at = xAt(task.due);
                const end = at > width - 112;
                // The frame of the crunch ends close behind the landing, and the words do not stand on it.
                const edge = crunchSpan && crunchSpan.to > at && crunchSpan.to < at + 112 ? crunchSpan.to : at;
                return (
                  <text
                    key={task.id}
                    className={styles.shortName}
                    x={end ? at - 8 : edge + 8}
                    y={(y(short) + ground) / 2 + 4}
                    textAnchor={end ? 'end' : 'start'}
                  >
                    ◆ {hoursText(short)} short
                  </text>
                );
              })
            : null}

          {names.map((name) => (
            <text
              key={name.id}
              className={styles.slopeName}
              x={name.x}
              y={name.y}
              data-active={active === name.id || undefined}
            >
              {name.text}
            </text>
          ))}

          <g className={styles.strip}>
            <rect x={LEFT} y={ground} width={plotWidth} height={strip} />
            <path d={`M${LEFT} ${ground + 0.5}H${width - RIGHT}M${LEFT} ${ground + strip - 0.5}H${width - RIGHT}`} />
            <path
              className={styles.centre}
              strokeDasharray={`${dayWidth / 4} ${dayWidth / 4}`}
              d={`M${nowX + 32} ${Math.round(middle) + 0.5}H${width - RIGHT}`}
            />
            {/* The threshold: where the runway begins is now. */}
            <path
              className={styles.threshold}
              d={Array.from({ length: Math.floor((strip - 16) / 8) }, (_, index) =>
                `M${nowX + 8} ${ground + 12 + index * 8}h12`,
              ).join('')}
            />
            <path
              className={styles.practice}
              d={practice
                .filter((task) => task.due !== null && task.due > now && !outside(task.due))
                .map((task) => {
                  const same = practice.filter(
                    (other) => other.due === task.due && other.id < task.id,
                  ).length;
                  return `M${Math.round(xAt(task.due!)) - 1.5 - same * 5} ${ground + strip - 9}v6`;
                })
                .join('')}
            />
          </g>

          {flights.map((task, place) => {
            if (task.due === null) return null;
            const index = place < tasks.length ? place : (place - tasks.length) % Math.max(1, tasks.length);
            const extra = place >= tasks.length;
            const at = Math.round(xAt(task.due));
            const side = plateSide(task.weight, strip - 12);
            const late = task.due <= now;
            const waits = late || Boolean(plan?.short[task.id]);
            const rowY = laneTop + index * lane + lane / 2;
            // Names of later work stand to the right, unless the leader of the next landing runs down there.
            const size = `${task.title} ${task.dueLabel} ${task.weight}%`.length * LETTER + 24;
            const flip =
              at > width - 280 ||
              beyond.some((other) => other.due! > task.due! && xAt(other.due!) < at + size);
            return (
              <g
                key={task.id}
                className={styles.plate}
                data-active={active === task.id || undefined}
                data-waits={waits || undefined}
                data-unknown={task.weight === null || undefined}
              >
                {rowY < laneTop + lanes ? (
                  <path className={styles.leader} d={`M${at + 0.5} ${middle + side / 2}V${rowY}`} />
                ) : null}
                {late ? (
                  <path className={styles.overrun} d={`M${at + side / 2} ${middle}H${nowX}`} />
                ) : null}
                <rect
                  x={at - side / 2 + 0.5}
                  y={Math.round(middle - side / 2) + 0.5}
                  width={side}
                  height={side}
                />
                {task.exam ? (
                  <rect
                    className={styles.inner}
                    x={at - side / 2 + 4.5}
                    y={Math.round(middle - side / 2) + 4.5}
                    width={side - 8}
                    height={side - 8}
                  />
                ) : null}
                {side >= 32 ? (
                  <text className={styles.share} x={at + 0.5} y={middle + 4}>
                    {task.weight}%
                  </text>
                ) : null}
                {extra ? (
                  <text
                    className={styles.laterName}
                    x={at + (flip ? -12 : 12)}
                    y={rowY + 4}
                    textAnchor={flip ? 'end' : 'start'}
                  >
                    <tspan>{task.title}</tspan>
                    {/* One piece of text: the outline of a second piece would cover the end of the first. */}
                    {` ${task.dueLabel} ${task.weight}%`}
                  </text>
                ) : null}
              </g>
            );
          })}

          {plan && rules ? (
            <>
              <g className={styles.hours}>
                {[9, 12, 15, 18, 21]
                  .filter((hour) => hour * 60 >= rules.from && hour * 60 <= rules.to)
                  .map((hour) => {
                    const at = fitTop + ((hour * 60 - rules.from) / (rules.to - rules.from)) * fit;
                    return (
                      <g key={hour}>
                        <line x1={LEFT} x2={width - RIGHT} y1={at} y2={at} />
                        <text x={LEFT - 8} y={at + 4}>
                          {String(hour).padStart(2, '0')}
                        </text>
                      </g>
                    );
                  })}
              </g>
              <DayColumns
                days={plan.days.slice(0, count - before)}
                blocks={plan.blocks.filter((block) => !outside(block.end))}
                rules={rules}
                origin={origin}
                x={x}
                dayWidth={dayWidth}
                top={fitTop}
                height={fit}
                active={active}
                quiet={(id) => drills.has(id)}
              />
              <g className={styles.loads}>
                {plan.days.slice(0, count - before).map((day, index) => {
                  const full = isFull(day);
                  return (
                    <text key={day.at} x={x(index + before + 0.5)} y={height - 6} data-full={full || undefined}>
                      {full ? '■ ' : ''}
                      {Number(day.planned.toFixed(1))}
                      {dayWidth > 11 * LETTER ? `/${Number(day.usable.toFixed(1))}` : ''}
                    </text>
                  );
                })}
                <text className={styles.unit} x={LEFT - 8} y={height - 6}>
                  h
                </text>
              </g>
            </>
          ) : (
            <text className={styles.missing} x={LEFT + plotWidth / 2} y={fitTop + fit / 2 + 4}>
              free hours not known
            </text>
          )}
          {plan ? null : (
            <text className={styles.missing} data-on="strip" x={LEFT + plotWidth / 2} y={Math.round(middle) + 4}>
              landings not known
            </text>
          )}

          <g className={styles.now}>
            <path d={`M${Math.round(nowX) + 0.5} ${RULER - 8}V${ground + strip}`} />
            {rules && nowMinute >= rules.from && nowMinute <= rules.to ? (
              <path
                d={`M${x(before)} ${Math.round(fitTop + ((nowMinute - rules.from) / (rules.to - rules.from)) * fit) + 0.5}h${dayWidth}`}
              />
            ) : null}
            <path className={styles.solid} d={`M${nowX - 4} ${RULER - 14}h9l-4.5 7z`} />
          </g>
        </svg>

        <div
          className={styles.scan}
          style={{ top: skyTop, left: LEFT, right: RIGHT, height: ground - skyTop }}
          aria-hidden="true"
        />

        {tasks.length ? (
          <ul
            className={styles.lanes}
            style={{ top: laneTop, height: lanes }}
            data-testid="school-rows"
            aria-label={listLabel}
          >
            {tasks.map((task, index) => {
              const chosen = selectedId === task.id;
              const at = task.due === null ? width - RIGHT : xAt(task.due);
              const state = plan ? stateOf(task, plan, now) : null;
              const label = [
                task.title,
                width > 780 ? task.course : '',
                task.dueLabel,
                task.timeKnown ? '00:00' : '',
                task.weight === null ? 'weight not known' : '10%',
                state ? `◆ ${state}` : '',
                mixed ? 'Local item' : '',
              ].filter(Boolean);
              // To the right of its landing, and to the left only when there is no room.
              const flip = at + 32 + (label.join('').length + label.length) * LETTER + label.length * 8 > width;
              const example = task.provenance === 'example';
              const waits = task.due !== null && (task.due <= now || Boolean(plan?.short[task.id]));
              return (
                <li key={task.id} style={{ height: lane }} data-testid={`school-row-${task.id}`}>
                  <button
                    type="button"
                    ref={(element) => {
                      rowRefs.current[task.id] = element;
                    }}
                    className={styles.lane}
                    data-flip={flip || undefined}
                    style={flip ? { paddingRight: width - at } : { paddingLeft: at }}
                    tabIndex={chosen || (!selectedId && index === 0) ? 0 : -1}
                    aria-current={chosen ? 'true' : undefined}
                    onClick={() => onOpen(task.id)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                    onPointerEnter={() => setHovered(task.id)}
                    onPointerLeave={() => setHovered(null)}
                  >
                    <span className={styles.arm} aria-hidden="true" />
                    <span className={styles.tag}>
                      <span className={example && !mixed ? 'sr-only' : styles.origin}>
                        {example ? 'Example' : 'Local item'}
                      </span>
                      <span className={styles.name}>{task.title}</span>
                      <span className={styles.course}>{task.course}</span>
                      <span className={styles.due}>
                        {task.dueLabel}
                        {task.timeKnown && task.due !== null ? ` ${clock(task.due)}` : ''}
                      </span>
                      <span className={styles.weight}>
                        {task.weight === null ? 'weight not known' : `${task.weight}%`}
                      </span>
                      {state ? (
                        <StateChip tone={waits ? 'wait' : 'idle'}>{state}</StateChip>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {children ? (
          <div className={styles.sky} style={{ top: skyTop + 8, left: LEFT, right: RIGHT, height: ground - skyTop - 16 }}>
            {children}
          </div>
        ) : null}
      </div>

      {plan ? (
        <p className={styles.key}>
          <span data-mark="slope">work left</span>
          <span data-mark="plate">landing, area = weight</span>
          <span data-mark="block">study block</span>
          <span data-mark="class">class</span>
          <span data-mark="practice">practice</span>
          <span data-mark="full">full day</span>
          <span className={styles.count}>{landing.length} landings in {count - before} days</span>
        </p>
      ) : null}
    </div>
  );
}
