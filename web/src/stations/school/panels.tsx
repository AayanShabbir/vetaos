import type { ReactNode } from 'react';
import type { NamedAction } from '../../actions/namedActions';
import { BigNumber, Ladder, Panel, type Source } from '../../components/deck';
import { Btn, KeyValue, Meta, StateChip } from '../../components/kit/kit';
import {
  addDays,
  clock,
  dayName,
  hoursByTask,
  hoursText,
  leadDays,
  untilText,
  whenText,
  type SchoolCourse,
  type SchoolExam,
  type SchoolPlan,
  type SchoolTask,
  type StudyBlock,
} from './model';
import styles from './panels.module.css';

function whyNow(task: SchoolTask, now: number): string {
  if (task.due === null) return 'no due date';
  return task.due <= now ? `late by ${untilText(now - task.due)}` : `lands in ${untilText(task.due - now)}`;
}

/** Numbered places with nothing in them, so an empty screen keeps the shape of the full one. */
function Blank({ count }: { count: number }) {
  return (
    <ol className={styles.next} data-empty="">
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <span className={styles.order} aria-hidden="true">
            {index + 1}
          </span>
          <span className={styles.blank}>not known</span>
        </li>
      ))}
    </ol>
  );
}

/** The first study block of three tasks. The first one can start now. */
export function NextActions({
  next,
  source,
  now,
  focus,
  skip,
  restore,
  skipped,
}: {
  next: ReadonlyArray<{ task: SchoolTask; block: StudyBlock }>;
  source: Source;
  now: number;
  focus: NamedAction;
  skip: NamedAction;
  restore: NamedAction;
  skipped: number;
}) {
  return (
    <Panel title="Next three actions" source={source} data-testid="school-next">
      {next.length ? (
        <ol className={styles.next}>
          {next.map(({ task, block }, index) => {
            const late = task.due !== null && task.due <= now;
            return (
              <li key={task.id} data-first={index === 0 || undefined}>
                <span className={styles.order} aria-hidden="true">
                  {index + 1}
                </span>
                <div className={styles.action}>
                  <span className={styles.when}>
                    {whenText(block.start, now)}–{clock(block.end)}
                  </span>
                  <strong>{task.title}</strong>
                  {late ? (
                    <StateChip tone="wait">{whyNow(task, now)}</StateChip>
                  ) : (
                    <Meta>{whyNow(task, now)}</Meta>
                  )}
                  {index === 0 ? (
                    <div className={styles.buttons}>
                      <Btn variant="chosen" action={focus} arg={task.id} data-testid="school-focus-start">
                        Lock focus
                      </Btn>
                      <Btn action={skip} arg={String(block.start)} data-testid="school-skip-block">
                        Not then
                      </Btn>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : source.state === 'unknown' ? (
        <Blank count={3} />
      ) : (
        <Meta>Nothing is planned. No task has both a due date and its hours of work.</Meta>
      )}
      {skipped ? (
        <p className={styles.note}>
          {skipped} {skipped === 1 ? 'block' : 'blocks'} moved.{' '}
          <Btn variant="quiet" action={restore}>
            Undo
          </Btn>
        </p>
      ) : null}
    </Panel>
  );
}

export function ExamCountdown({
  exam,
  task,
  source,
  now,
}: {
  exam: SchoolExam | null;
  task: SchoolTask | null;
  source: Source;
  now: number;
}) {
  const due = task?.due ?? null;
  const covered = exam?.topics.filter((topic) => topic.covered).length ?? null;
  const total = exam?.topics.length ?? 0;
  const minutes = due === null ? null : Math.max(0, Math.floor((due - now) / 60_000));
  return (
    <Panel title="Next exam" source={source} data-testid="school-exam">
      <BigNumber
        label={task?.title ?? 'Exam'}
        value={minutes}
        format={(value) => untilText(value * 60_000)}
      />
      {exam && task && due !== null ? (
        <>
          <Meta>
            {whenText(due, now)} ·{' '}
            {task.weight === null ? 'weight not known' : `${task.weight}% of ${task.course}`}
          </Meta>
          <div className={styles.topics}>
            <p>
              <strong>
                {covered} of {total}
              </strong>{' '}
              topics covered
            </p>
            <ul>
              {exam.topics.map((topic) => (
                <li key={topic.name} data-covered={topic.covered || undefined}>
                  <span aria-hidden="true">{topic.covered ? '■' : '□'}</span>
                  {topic.name}
                  <span className="sr-only">{topic.covered ? ', covered' : ', not covered yet'}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

export interface CourseStanding {
  id: string;
  name: string;
  /** Percent of the course already handed in. */
  done: number;
  /** Percent that should be handed in by now. */
  expected: number;
}

const NO_COURSES = [{ id: 'Courses', done: null, expected: null }];

/** Shows how much of each course is handed in. It never holds or shows a grade. */
export function CourseDials({
  courses,
  source,
}: {
  courses: readonly CourseStanding[] | null;
  source: Source;
}) {
  return (
    <Panel title="Weight handed in" source={source} data-testid="school-dials">
      <ul className={styles.courses}>
        {(courses ?? NO_COURSES).map((course, index) => {
          const known = course.done !== null;
          const behind = known && course.expected !== null && course.expected > course.done;
          const word = !known ? 'not known' : behind ? 'behind' : 'on time';
          return (
            <li key={index} className={styles.course} data-tone={behind ? 'wait' : undefined}>
              <span className={styles.courseId}>{course.id}</span>
              <span className={styles.track} data-known={known ? '' : undefined}>
                {known ? <span className={styles.fill} style={{ width: `${course.done}%` }} /> : null}
                {behind ? <span className={styles.mark} style={{ left: `${course.expected}%` }} /> : null}
              </span>
              <span className={styles.figure}>{known ? `${course.done}%` : ''}</span>
              <span className={styles.word}>{word}</span>
            </li>
          );
        })}
      </ul>
      {courses ? <Meta>This is work handed in, not a grade. Grades are never stored.</Meta> : null}
    </Panel>
  );
}

/** Where the hours go: what is planned for each task, against the hours it still needs. */
export function WorkByTask({
  title,
  plan,
  tasks,
  from,
  to,
  source,
}: {
  title: string;
  plan: SchoolPlan;
  tasks: ReadonlyMap<string, SchoolTask>;
  from: number;
  to: number;
  source: Source;
}) {
  const rows = hoursByTask(plan, from, to);
  const graded = rows.filter((row) => !tasks.get(row.id)?.practice);
  const practice = rows
    .filter((row) => tasks.get(row.id)?.practice)
    .reduce((sum, row) => sum + row.planned, 0);
  return (
    <Panel title={title} source={source} className={styles.load} data-testid="school-load">
      <Ladder
        label={title}
        unit="h"
        format={(value) => String(Number(value.toFixed(1)))}
        rows={[
          ...graded.map((row) => ({
            id: row.id,
            label: tasks.get(row.id)?.title ?? '',
            value: row.planned,
            target: row.left,
            signal: row.short
              ? { tone: 'wait' as const, word: `${hoursText(row.short)} short` }
              : { tone: 'ok' as const, word: 'fits' },
          })),
          ...(practice ? [{ id: 'practice', label: 'Ungraded practice', value: practice }] : []),
        ]}
      />
      <Meta>The mark is the work that is left. A bar that stops before it goes on later, or is short.</Meta>
    </Panel>
  );
}

/** The open pieces with the most weight, wherever they are in the term. */
export function HeaviestLeft({
  courses,
  source,
}: {
  courses: readonly SchoolCourse[] | null;
  source: Source;
}) {
  const open = (courses ?? [])
    .flatMap((course) => course.pieces.filter((piece) => !piece.done).map((piece) => ({ course, piece })))
    .sort((a, b) => b.piece.weight - a.piece.weight)
    .slice(0, 9);
  return (
    <Panel title="Heaviest work left" source={source} data-testid="school-heaviest">
      {open.length ? (
        <KeyValue
          rows={open.map(({ course, piece }) => [
            `${course.id} ${piece.title}`,
            `${piece.weight}%`,
          ])}
        />
      ) : courses ? (
        <Meta>Nothing is left.</Meta>
      ) : (
        <Blank count={3} />
      )}
    </Panel>
  );
}

export function StudyBlocks({
  blocks,
  tasks,
  source,
  now,
  skip,
}: {
  blocks: readonly StudyBlock[];
  tasks: ReadonlyMap<string, SchoolTask>;
  source: Source;
  now: number;
  skip: NamedAction;
}) {
  return (
    <Panel title="Study blocks" source={source} data-testid="school-blocks">
      <ul className={styles.blocks}>
        {blocks.map((block, index) => (
          <li key={block.start} data-wide={index >= 4 || undefined}>
            <span className={styles.when}>
              {whenText(block.start, now)}–{clock(block.end)}
            </span>
            <span className={styles.blockName}>{tasks.get(block.taskId)?.title}</span>
            <Btn
              variant="quiet"
              action={skip}
              arg={String(block.start)}
              aria-label={`Not then: ${tasks.get(block.taskId)?.title}, ${whenText(block.start, now)}`}
            >
              Not then
            </Btn>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function TaskInspector({
  task,
  plan,
  source,
  focus,
  close,
  readerHref,
}: {
  task: SchoolTask;
  plan: SchoolPlan | null;
  source: Source;
  focus: NamedAction;
  close: NamedAction;
  readerHref: string | null;
}) {
  const blocks = plan?.blocks.filter((block) => block.taskId === task.id) ?? [];
  const short = plan?.short[task.id];
  const left = plan?.left[task.id];
  return (
    <Panel
      title="Selected assignment"
      source={source}
      data-testid="school-inspector"
    >
      <h3 className={styles.inspected}>{task.title}</h3>
      <KeyValue
        rows={[
          ['Course', task.meta],
          [
            'Due',
            task.due === null
              ? 'No due date'
              : `${task.dueLabel}${task.timeKnown ? ` ${clock(task.due)}` : ', time not known'}`,
          ],
          ['Weight', task.weight === null ? 'not known' : `${task.weight}% of the course`],
          ['Work left', left === undefined ? 'not known' : hoursText(left)],
          [
            'Start by',
            task.due === null || task.hours === null
              ? 'not known'
              : dayName(addDays(task.due, -leadDays(task.hours))),
          ],
          [
            'Source',
            task.provenance === 'example'
              ? 'Example data, not from Brightspace'
              : 'Local item · source unverified',
          ],
        ]}
      />
      {short ? <StateChip tone="wait">{hoursText(short)} without a free hour</StateChip> : null}
      {blocks.length ? (
        <div className={styles.planned}>
          <Meta>Planned in free hours</Meta>
          <ul>
            {[...new Set(blocks.map((block) => dayName(block.start)))].map((day) => (
              <li key={day}>
                <span>{day}</span>
                <span className={styles.times}>
                  {blocks
                    .filter((block) => dayName(block.start) === day)
                    .map((block) => (
                      <span key={block.start}>
                        {clock(block.start)}–{clock(block.end)}
                      </span>
                    ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className={styles.buttons}>
        {blocks.length ? (
          <Btn action={focus} arg={task.id}>
            Lock focus
          </Btn>
        ) : null}
        {readerHref ? (
          <a className={styles.reader} href={readerHref} target="_blank" rel="noreferrer">
            Read in veta-lms ↗
          </a>
        ) : null}
        <Btn action={close}>Close details</Btn>
      </div>
      <Meta>Read only. Nothing is handed in from here without your “submit it”. Esc closes details.</Meta>
    </Panel>
  );
}

export function SourcePanel({
  source,
  children,
  rows,
}: {
  source: Source;
  children?: ReactNode;
  rows?: ReadonlyArray<readonly [ReactNode, ReactNode]>;
}) {
  return (
    <Panel title="Source" source={source} data-testid="school-source-panel">
      {children}
      {rows ? (
        <div className={styles.foot}>
          <KeyValue rows={rows} />
        </div>
      ) : null}
    </Panel>
  );
}
