import type { ReactNode } from 'react';
import { DayColumns } from './DayColumns';
import {
  addDays,
  clock,
  dayName,
  dayPosition,
  dayStart,
  isFull,
  shortName,
  type PlanRules,
  type SchoolPlan,
  type SchoolTask,
} from './model';
import { useBox } from './useBox';
import styles from './CalendarPane.module.css';

const LEFT = 52;
const TOP = 40;

/** The week by the hour: what is taken, what is planned, and what is still free. */
export function FreeHours({
  plan,
  rules,
  tasks,
  now,
  active,
  children,
}: {
  plan: SchoolPlan | null;
  rules: PlanRules | null;
  tasks: readonly SchoolTask[];
  now: number;
  active: string | null;
  children?: ReactNode;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 900, height: 640 });
  const count = width - LEFT > 1600 ? 14 : 7;
  const origin = dayStart(now);
  const dayWidth = (width - LEFT) / count;
  const x = (days: number) => LEFT + days * dayWidth;
  const from = rules?.from ?? 540;
  const to = rules?.to ?? 1260;
  const fit = height - TOP - 32;
  const y = (minute: number) => TOP + ((minute - from) / (to - from)) * fit;
  const hours = Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, index) => from + index * 60);
  const nowMinute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const names = new Map(tasks.map((task) => [task.id, task.title]));
  const drills = new Set(tasks.filter((task) => task.practice).map((task) => task.id));
  const landings = tasks.filter(
    (task) => task.due !== null && task.due > now && dayPosition(task.due, origin) < count && !task.practice,
  );
  // The label size grows on a very wide screen, see SchoolStation.module.css.
  const letter = count === 14 ? 8.45 : 7.25;
  const letters = Math.floor((dayWidth - 16) / letter);
  return (
    <div ref={ref} className={styles.plot} data-empty={plan ? undefined : ''}>
      <svg className={styles.art} width={width} height={height} aria-hidden="true">
        {hours.map((minute) => (
          <g key={minute} className={styles.hour}>
            <path d={`M${LEFT} ${Math.round(y(minute)) + 0.5}H${width}`} />
            <text x={LEFT - 8} y={y(minute) + 4}>
              {String(minute / 60).padStart(2, '0')}:00
            </text>
          </g>
        ))}
        {Array.from({ length: count }, (_, index) => {
          const date = new Date(addDays(origin, index));
          const day = plan?.days[index];
          const full = day && isFull(day);
          return (
            <g key={index} className={styles.day}>
              <path d={`M${Math.round(x(index)) + 0.5} 0V${height}`} />
              <text x={x(index) + 8} y="16" className={index === 0 ? styles.today : undefined}>
                {date.toLocaleDateString('en-US', { weekday: 'short' })} {date.getDate()}{' '}
                {date.toLocaleDateString('en-US', { month: 'short' })}
              </text>
              {day ? (
                <text x={x(index) + 8} y={height - 6} data-full={full || undefined}>
                  {full ? '■ full ' : ''}
                  {Number(day.planned.toFixed(1))}
                  {dayWidth > 160 ? ` of ${Number(day.usable.toFixed(1))}` : ''} h
                </text>
              ) : null}
            </g>
          );
        })}
        {plan && rules ? (
          <DayColumns
            days={plan.days.slice(0, count)}
            blocks={plan.blocks.filter((block) => dayPosition(block.start, origin) < count)}
            rules={rules}
            origin={origin}
            x={x}
            dayWidth={dayWidth}
            top={TOP}
            height={fit}
            active={active}
            names={(id) => names.get(id) ?? ''}
            letter={letter}
            quiet={(id) => drills.has(id)}
          />
        ) : null}
        {landings.map((task) => {
          const date = new Date(task.due!);
          const at = Math.min(y(date.getHours() * 60 + date.getMinutes()), TOP + fit);
          const left = x(Math.floor(dayPosition(task.due!, origin)));
          const time = `▼ ${clock(task.due!)} `;
          return (
            <g key={task.id} className={styles.landing}>
              <rect x={left + 1} y={at - 20} width={dayWidth - 2} height="20" />
              <path d={`M${left + 1} ${Math.round(at)}h${dayWidth - 2}`} />
              <text x={left + 8} y={at - 6}>
                {time}
                {shortName(task.title, letters - time.length)}
              </text>
            </g>
          );
        })}
        {nowMinute >= from && nowMinute <= to ? (
          <path className={styles.now} d={`M${LEFT} ${Math.round(y(nowMinute)) + 0.5}H${x(1)}`} />
        ) : null}
      </svg>
      {plan ? (
        <ul className="sr-only">
          {plan.days.slice(0, count).map((day) => (
            <li key={day.at}>
              {dayName(day.at)}:{' '}
              {[
                ...day.classes.map(
                  (item) => `${clock(item.start)} ${item.course} ${item.kind}, ${item.room}`,
                ),
                ...plan.blocks
                  .filter((block) => dayStart(block.start) === day.at)
                  .map((block) => `${clock(block.start)} study ${names.get(block.taskId)}`),
              ].join('; ') || 'nothing planned'}
            </li>
          ))}
        </ul>
      ) : null}
      {children ? <div className={styles.over}>{children}</div> : null}
    </div>
  );
}
