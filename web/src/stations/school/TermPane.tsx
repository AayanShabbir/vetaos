import type { ReactNode } from 'react';
import { addDays, dayName, dayStart, type SchoolCourse } from './model';
import { plateSide } from './Runway';
import { useBox } from './useBox';
import styles from './TermPane.module.css';

const LEFT = 16;
const RIGHT = 48;
const TOP = 32;
const FIRST = -63;
const LAST = 42;

/** The whole term, one runway for each course. The line above it is the weight that is handed in. */
export function TermRunways({
  courses,
  now,
  children,
}: {
  courses: readonly SchoolCourse[] | null;
  now: number;
  children?: ReactNode;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 900, height: 640 });
  const today = dayStart(now);
  const x = (offset: number) => LEFT + ((offset - FIRST) / (LAST - FIRST)) * (width - LEFT - RIGHT);
  const weeks = Array.from({ length: Math.floor((LAST - FIRST) / 7) + 1 }, (_, index) => FIRST + index * 7);
  // Without courses the runways are drawn dark, so the empty screen keeps the shape of the full one.
  const rows = courses ?? [null, null, null, null];
  const letter = width > 1600 ? 8.45 : 7.25;
  const lanes = rows.length || 1;
  const lane = (height - TOP) / lanes;
  const strip = Math.min(64, Math.max(40, lane * 0.28));
  return (
    <div ref={ref} className={styles.plot} data-empty={courses ? undefined : ''}>
      <svg className={styles.art} width={width} height={height} aria-hidden="true">
        {weeks.map((offset, index) => {
          const date = new Date(addDays(today, offset));
          const named = width > 900 || index % 2 === 1;
          return (
            <g key={offset} className={styles.week}>
              <path d={`M${Math.round(x(offset)) + 0.5} ${TOP - 8}V${height}`} />
              {named && offset < LAST ? (
                <text x={x(offset) + 4} y="14">
                  {date.getDate()} {date.toLocaleDateString('en-US', { month: 'short' })}
                </text>
              ) : null}
            </g>
          );
        })}
        {rows.map((course, row) => {
          const top = TOP + row * lane;
          const ground = Math.round(top + lane - strip - 40);
          const middle = ground + strip / 2;
          const high = top + 32;
          const y = (percent: number) => ground - (percent / 100) * (ground - high);
          let done = 0;
          let solid = `M${x(FIRST)} ${ground}`;
          for (const piece of course?.pieces ?? []) {
            if (!piece.done) continue;
            solid += `H${x(piece.offset)}V${y((done += piece.weight))}`;
          }
          let sum = done;
          let planned = `M${x(0)} ${y(done)}`;
          for (const piece of course?.pieces ?? []) {
            if (piece.done) continue;
            planned += `H${x(Math.max(0, piece.offset))}V${y((sum += piece.weight))}`;
          }
          const free = [-Infinity, -Infinity];
          const plates = (course?.pieces ?? []).map((piece) => ({
            piece,
            side: Math.min(strip - 8, plateSide(piece.weight, (strip - 8) * 0.79)),
            at: Math.round(x(piece.offset)),
            lift: 0,
          }));
          // Two small landings a day apart stand over each other instead of in each other.
          plates.forEach((plate, index) => {
            const last = plates[index - 1];
            if (!last || plate.at - last.at > (plate.side + last.side) / 2 + 2) return;
            if (last.side + plate.side + 4 > strip) return;
            last.lift = -Math.round(last.side / 2) - 2;
            plate.lift = Math.round(plate.side / 2) + 1;
          });
          return (
            <g key={course?.id ?? row} className={styles.course}>
              {course ? (
                <>
                  <path className={styles.sum} d={`${solid}H${x(0)}V${ground}Z`} />
                  <path className={styles.solid} d={`${solid}H${x(0)}`} />
                  <path className={styles.planned} d={`${planned}H${x(LAST)}`} />
                  <text className={styles.name} x={LEFT + 8} y={top + 20}>
                    {course.id} <tspan>{course.name}</tspan>
                  </text>
                  <text className={styles.figure} x={x(0) - 8} y={y(done) - 8}>
                    {done}%
                  </text>
                  <text className={styles.end} x={width - RIGHT + 8} y={y(sum) + 4}>
                    {sum}%
                  </text>
                </>
              ) : null}
              <rect className={styles.strip} x={LEFT} y={ground} width={width - LEFT - RIGHT} height={strip} />
              <path
                className={styles.centre}
                strokeDasharray="12 12"
                d={`M${x(0) + 12} ${Math.round(middle) + 0.5}H${width - RIGHT}`}
              />
              {plates.map(({ piece, side, at, lift }) => {
                const late = !piece.done && piece.offset < 0;
                const size = (piece.title.length + (late ? 2 : 0)) * letter;
                // No name lies on the line of today: late work stands before it, the rest after it.
                const start = late
                  ? Math.min(at - side / 2, x(0) - size - 8)
                  : piece.done || at - side / 2 > x(0) + 8
                    ? Math.min(at - side / 2, width - size - 4)
                    : x(0) + 8;
                const line = free.findIndex((end) => end < start);
                if (line >= 0) free[line] = start + size + 8;
                return (
                  <g key={piece.title} className={styles.piece} data-done={piece.done || undefined} data-late={late || undefined}>
                    <rect x={at - side / 2 + 0.5} y={Math.round(middle - side / 2) + lift + 0.5} width={side} height={side} />
                    {side >= 30 ? (
                      <text className={styles.weight} x={at} y={middle + lift + 4}>
                        {piece.weight}%
                      </text>
                    ) : null}
                    {line >= 0 ? (
                      <text x={start} y={ground + strip + 15 + line * 15}>
                        {late ? '◆ ' : ''}
                        {piece.title}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          );
        })}
        <path className={styles.now} d={`M${Math.round(x(0)) + 0.5} ${TOP - 8}V${height}`} />
        <path className={styles.nowMark} d={`M${x(0) - 4} ${TOP - 14}h9l-4.5 7z`} />
      </svg>
      {courses ? (
        <ul className="sr-only">
          {courses.map((course) => (
            <li key={course.id}>
              {course.id}:{' '}
              {course.pieces
                .map(
                  (piece) =>
                    `${piece.title}, ${piece.weight}%, ${dayName(addDays(today, piece.offset))}, ${
                      piece.done ? 'handed in' : piece.offset < 0 ? 'late' : 'open'
                    }`,
                )
                .join('; ')}
            </li>
          ))}
        </ul>
      ) : null}
      {children ? <div className={styles.over}>{children}</div> : null}
    </div>
  );
}
