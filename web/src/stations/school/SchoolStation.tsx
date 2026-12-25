import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Panel, type Source } from '../../components/deck';
import { Btn, StateChip } from '../../components/kit/kit';
import {
  SourceLabel,
  StationPage,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';
import { FreeHours } from './CalendarPane';
import { FocusPane } from './FocusPane';
import { endFocus, startFocus, useFocus } from './focus';
import {
  addDays,
  dayPosition,
  dayStart,
  laterTasks,
  makePlan,
  nextBlocks,
  nextExam,
  toTask,
  type SchoolBoardRow,
  type SchoolCourse,
  type SchoolSample,
  type SchoolWeek,
  type Span,
} from './model';
import {
  CourseDials,
  ExamCountdown,
  HeaviestLeft,
  NextActions,
  SourcePanel,
  StudyBlocks,
  TaskInspector,
  WorkByTask,
  type CourseStanding,
} from './panels';
import { Runway } from './Runway';
import { TermRunways } from './TermPane';
import { useClock } from './useClock';
import styles from './SchoolStation.module.css';

export interface SchoolStationProps {
  /** True only for the outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
  /** Local example rows, provided by the shell. Never fetched from Brightspace here. */
  rows?: readonly SchoolBoardRow[];
  /** Ungraded practice, from the same store. */
  practice?: readonly SchoolBoardRow[];
  /** Example rows that the store has as done, so that the course plan agrees with it. */
  doneIds?: readonly string[];
  week?: SchoolWeek;
  /** What the graphics need and no store holds yet. Always shown as SAMPLE. */
  sample?: SchoolSample | null;
  /** Where a task can be read in veta-lms. Without it there is no link. */
  readerHref?: (taskId: string) => string | null;
}

type SchoolPaneId = 'board' | 'calendar' | 'courses';

const SOURCE = 'Brightspace via MCPHub';
const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;
const NO_ROWS: readonly SchoolBoardRow[] = [];
const NO_IDS: readonly string[] = [];
const NO_WEEK: SchoolWeek = {};

const TABS: readonly { id: SchoolPaneId; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'courses', label: 'Courses' },
];

const NOUNS: Record<SchoolPaneId, string> = {
  board: 'assignments',
  calendar: 'calendar entries',
  courses: 'courses',
};

function normalizeSchoolPane(raw: string | undefined): SchoolPaneId {
  const value = (raw ?? '').toLowerCase();
  return value === 'calendar' || value === 'courses' ? value : 'board';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Brightspace via MCPHub denied this read. No assignments, calendar, or course data are shown, and no cached fallback is used.';
  }
  if (state === 'empty') {
    return `Brightspace via MCPHub returned no ${noun}.`;
  }
  return 'Brightspace via MCPHub is not connected in this build. No assignments, calendar, or course data are shown.';
}

function unread(state: StationDataState): string {
  if (state === 'denied') return 'Access denied';
  return state === 'empty' ? 'Nothing returned' : 'Brightspace is not connected';
}

function rowsText(examples: number, locals: number) {
  if (!examples && !locals) return { provenance: 'No rows', copy: 'No rows are shown.' };
  if (!locals) {
    return {
      provenance: 'Rows: Example data',
      copy: 'Rows are local example data, not Brightspace data.',
    };
  }
  if (!examples) {
    return {
      provenance: 'Rows: Local item · source unverified',
      copy: 'Rows are local items with unverified source, not Brightspace data.',
    };
  }
  return {
    provenance: `Rows: ${examples} Example data, ${locals} Local item · source unverified`,
    copy: 'Rows include example data and local items with unverified source; none are Brightspace data.',
  };
}

function standing(course: SchoolCourse): CourseStanding {
  const sum = (pick: (piece: SchoolCourse['pieces'][number]) => boolean) =>
    course.pieces.reduce((total, piece) => total + (pick(piece) ? piece.weight : 0), 0);
  return {
    id: course.id,
    name: course.name,
    done: sum((piece) => piece.done),
    expected: sum((piece) => piece.done || piece.offset < 0),
  };
}

/** The screen's question: does everything land on time? Read-only, and honest about its source. */
export function SchoolStation({
  isExiting = false,
  readState,
  rows = NO_ROWS,
  practice = NO_ROWS,
  doneIds = NO_IDS,
  week = NO_WEEK,
  sample = null,
  readerHref,
}: SchoolStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const given = resolveStationReadState(readState);
  const [sampleShown, setSampleShown] = useState(false);
  const resolved = sampleShown && given === 'unavailable' ? 'local' : given;
  const isLocal = resolved === 'local';
  const state: StationDataState = isLocal ? 'unavailable' : resolved;
  const pane = normalizeSchoolPane(activeSubTabs.school);

  // Nothing outside a focus lock is finer than a minute, so nothing here renders more often.
  const minute = useClock(MINUTE);
  const quarter = Math.floor(minute / QUARTER) * QUARTER;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [skipped, setSkipped] = useState<readonly Span[]>([]);
  const [asking, setAsking] = useState(false);
  /** The tab that was pressed while focus was locked. It opens when the owner ends the lock. */
  const [wanted, setWanted] = useState<SchoolPaneId | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { lock, worked } = useFocus();

  const tasks = useMemo(() => rows.map((row) => toTask(row, sample)), [rows, sample]);
  const drills = useMemo(() => practice.map((row) => toTask(row, sample, true)), [practice, sample]);
  const later = useMemo(() => (sample ? laterTasks(sample.courses, quarter) : []), [sample, quarter]);
  const plan = useMemo(
    () => (sample ? makePlan([...tasks, ...later, ...drills], week, sample.rules, quarter, skipped, worked) : null),
    [tasks, later, drills, week, sample, quarter, skipped, worked],
  );
  const next = useMemo(() => (plan ? nextBlocks(plan, tasks) : []), [plan, tasks]);
  const byId = useMemo(
    () => new Map([...tasks, ...later, ...drills].map((task) => [task.id, task])),
    [tasks, later, drills],
  );
  const courses = useMemo(
    () =>
      sample?.courses.map((course) => ({
        ...course,
        pieces: course.pieces.map((piece) =>
          piece.taskId && doneIds.includes(piece.taskId) ? { ...piece, done: true } : piece,
        ),
      })) ?? null,
    [sample, doneIds],
  );

  const locked = isLocal && lock ? (tasks.find((task) => task.id === lock.taskId) ?? null) : null;
  const selected =
    isLocal && panelOpen && pane === 'board' && !locked
      ? (tasks.find((task) => task.id === selectedId) ?? null)
      : null;
  const ahead = useMemo(
    () => (sample ? nextExam(sample.exams, tasks, minute) : null),
    [sample, tasks, minute],
  );

  const examples = rows.filter((row) => row.provenance === 'example').length;
  const locals = rows.length - examples;
  const { provenance, copy } = rowsText(examples, locals);

  const shown = (reason?: string): Source =>
    !isLocal
      ? { state: 'unknown', asOf: null, reason: unread(state) }
      : sample
        ? { state: 'sample', asOf: null, reason }
        : { state: 'unknown', asOf: null, reason: 'No hours, weights or topics were given' };
  const quiet: Source = shown();

  const closeDetails = useCallback(() => {
    setPanelOpen(false);
    if (selectedId) rowRefs.current[selectedId]?.focus();
  }, [selectedId]);

  const unseen =
    resolved === 'local' ? null : resolved === 'denied' ? 'Access denied' : 'Nothing was read';
  const noSample: string | null =
    given === 'unavailable' && !sampleShown
      ? sample && rows.length
        ? null
        : 'There are no sample rows'
      : given === 'denied'
        ? unread('denied')
        : 'The screen already shows what was read';

  const actions = useMemo(() => {
    const blockOf = (id: string) => plan?.blocks.find((block) => block.taskId === id) ?? null;
    const at = (start: string) => plan?.blocks.find((block) => String(block.start) === start) ?? null;
    const name = (id: string) => byId.get(id)?.title ?? 'this task';
    // Veta presses these by name, so each one checks for itself what its button only shows.
    const free = () => unseen ?? (locked ? 'A focus lock is running' : null);
    const held = () => (locked ? null : 'No focus lock is running');
    const stop = () => {
      setAsking(false);
      setWanted(null);
    };
    return {
      connections: {
        name: 'school.openConnections',
        label: () => 'Open Settings, Connections',
        run: () => {
          selectSubTab('settings', 'connections');
          selectStation('settings');
        },
      },
      showSample: {
        name: 'school.showSample',
        label: () => 'Show the runway with sample data',
        blocked: () => noSample,
        run: () => setSampleShown(true),
      },
      hideSample: {
        name: 'school.hideSample',
        label: () => 'Hide the sample data',
        blocked: () => (sampleShown ? free() : 'No sample is shown'),
        run: () => setSampleShown(false),
      },
      focus: {
        name: 'school.lockFocus',
        label: (id) => `Lock focus on ${name(id)}`,
        // The plan also holds later work and practice. They have no row, so a lock on them could not be shown or ended.
        blocked: (id) =>
          free() ??
          (!tasks.some((task) => task.id === id)
            ? 'Focus locks on a task of the board only'
            : blockOf(id)
              ? null
              : 'No study block is planned for it'),
        run: (id) => {
          const block = blockOf(id)!;
          stop();
          startFocus(id, (block.end - block.start) / 60_000, Date.now());
        },
      },
      ask: {
        name: 'school.askEndFocus',
        label: () => 'Ask before the focus lock ends',
        blocked: held,
        run: () => setAsking(true),
      },
      stay: {
        name: 'school.stayInFocus',
        label: () => 'Stay in focus',
        blocked: () => held() ?? (asking ? null : 'Nothing was asked'),
        run: stop,
      },
      end: {
        name: 'school.endFocus',
        label: () => 'End the focus lock',
        // A block that ran its full time has nothing left to lose. Before that, the question comes first.
        blocked: () =>
          held() ??
          (asking || (lock && Date.now() - lock.startedAt >= lock.minutes * MINUTE)
            ? null
            : 'The block is not over, so it asks first'),
        run: () => {
          endFocus(Date.now());
          if (wanted) selectSubTab('school', wanted);
          stop();
        },
      },
      skip: {
        name: 'school.moveBlock',
        label: (start) => `Do not study ${name(at(start)?.taskId ?? '')} then`,
        blocked: (start) => free() ?? (at(start) ? null : 'That block is not in the plan'),
        run: (start) => {
          const block = at(start);
          if (block) setSkipped((old) => [...old, { start: block.start, end: block.end }]);
        },
      },
      restore: {
        name: 'school.restoreBlocks',
        label: () => 'Use the moved hours again',
        blocked: () => free() ?? (skipped.length ? null : 'No block was moved'),
        run: () => setSkipped([]),
      },
      close: {
        name: 'school.closeTask',
        label: () => 'Close the task details',
        blocked: () => (selected ? null : 'No task is open'),
        run: closeDetails,
      },
    } satisfies Record<string, NamedAction>;
  }, [
    asking,
    byId,
    closeDetails,
    lock,
    locked,
    noSample,
    plan,
    sampleShown,
    selectStation,
    selectSubTab,
    selected,
    skipped.length,
    tasks,
    unseen,
    wanted,
  ]);

  // The copy that fades out while another screen comes in has no say any more.
  useEffect(
    () => (isExiting ? undefined : registerActions(Object.values(actions))),
    [actions, isExiting],
  );

  useEffect(() => {
    if (isExiting || (!selected && !locked)) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The key belongs to a dialog that lies over the screen.
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!locked) closeDetails();
      else if (asking) actions.stay.run();
      else setAsking(true);
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [actions, asking, isExiting, selected, locked, closeDetails]);

  const onSelectTab = (id: string) => {
    if (!locked) selectSubTab('school', id);
    else if (id !== pane) {
      // A lock asks before it lets go of the screen, and then goes where the owner wanted to go.
      setWanted(normalizeSchoolPane(id));
      setAsking(true);
    }
  };

  const route = (
    <button
      type="button"
      className={styles.route}
      data-testid="school-route-connections"
      onClick={actions.connections.run}
    >
      Settings, Connections
    </button>
  );
  const connect = (caption: string) => (
    <div className={styles.decision}>
      <Btn action={actions.connections} variant={isLocal ? 'outline' : 'chosen'} data-testid="school-open-connections">
        Open Connections
      </Btn>
      <p data-testid="school-scope-caption">{caption}</p>
    </div>
  );
  const reader = readerHref ? 'opens from a task' : 'veta-lms, no address set';

  const sourcePanel = isLocal ? (
    <SourcePanel
      source={{ state: 'unknown', asOf: null, reason: 'Not probed' }}
      rows={
        pane === 'board'
          ? [
              ['Last sync', 'Never'],
              ['Reader', reader],
              ['Route', route],
            ]
          : [['Route', route]]
      }
    >
      <div>
        <SourceLabel
          source={SOURCE}
          stateLabel="Unverified · not probed"
          region={pane}
          testId={`school-${pane}-source`}
          age={null}
        />
        {pane !== 'board' ? null : <p className={styles.copy}>
          <StateChip data-testid="school-source-state" data-source-state="unverified">
            Unverified
          </StateChip>{' '}
          {copy}
        </p>}
      </div>
      {connect('Connecting lets School read assignments. It never submits work.')}
      {sampleShown ? <Btn action={actions.hideSample}>Hide sample</Btn> : null}
    </SourcePanel>
  ) : (
    <SourcePanel
      source={{ state: 'unknown', asOf: null, reason: unread(state) }}
      rows={[
        ['Last sync', state === 'unavailable' ? 'Never' : 'not known'],
        ['Reader', reader],
        ['Route', route],
      ]}
    />
  );

  // The way out of an empty screen stands where the eye is, not in a side panel.
  const stateCard = isLocal ? null : (
    <div className={styles.state}>
      <StationStateView
        state={state}
        source={SOURCE}
        stateLabel={stationStateLabel(state)}
        region={pane}
        testId={`school-${pane}-state`}
        body={stateBody(state, NOUNS[pane])}
      />
      {state === 'empty' ? null : (
        <div className={styles.ways}>
          {connect(
            state === 'denied'
              ? 'Opening Connections shows the access route. It does not change Brightspace permissions.'
              : 'Connecting lets School read assignments. It never submits work.',
          )}
          {state === 'unavailable' && sample ? (
            <div className={styles.decision}>
              <Btn action={actions.showSample} data-testid="school-show-sample">
                Show sample
              </Btn>
              <p>Made-up courses, each panel marked SAMPLE.</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );

  const nextPanel = (
    <NextActions
      next={isLocal ? next : []}
      source={quiet}
      now={minute}
      focus={actions.focus}
      skip={actions.skip}
      restore={actions.restore}
      skipped={isLocal ? skipped.length : 0}
    />
  );
  const examPanel = (
    <ExamCountdown
      exam={isLocal ? (ahead?.exam ?? null) : null}
      task={isLocal ? (ahead?.task ?? null) : null}
      source={
        isLocal && sample && !ahead
          ? { state: 'unknown', asOf: null, reason: 'No exam with a date in the example rows' }
          : quiet
      }
      now={minute}
    />
  );
  const dialPanel = (
    <CourseDials courses={isLocal && courses ? courses.map(standing) : null} source={quiet} />
  );

  const today = dayStart(minute);
  const board = (
    <div className={styles.board} data-empty={isLocal ? undefined : ''}>
      <div className={styles.side}>
        <div className={styles.grow}>{nextPanel}</div>
        {plan && isLocal ? (
          <div className={`${styles.grow} ${styles.wideOnly}`}>
            <WorkByTask title="Hours by task, 14 days" plan={plan} tasks={byId} from={today} to={addDays(today, 14)} source={quiet} />
          </div>
        ) : null}
        <div className={`${styles.cell} ${styles.last}`}>{sourcePanel}</div>
      </div>
      <Panel
        title="Runway"
        source={shown('Example tasks, weights and hours. The dates count from today.')}
        hero
        className={styles.hero}
        data-testid="school-runway"
        actions={
          isLocal && rows.length ? (
            <span className={styles.provenance} data-testid="school-rows-provenance">
              {provenance}
            </span>
          ) : null
        }
      >
        <Runway
          tasks={isLocal ? tasks : []}
          later={isLocal ? later : []}
          practice={isLocal ? drills : []}
          plan={isLocal ? plan : null}
          rules={isLocal ? (sample?.rules ?? null) : null}
          now={minute}
          selectedId={selectedId}
          onMove={setSelectedId}
          onOpen={(id) => {
            setSelectedId(id);
            setPanelOpen(true);
          }}
          rowRefs={rowRefs}
          listLabel={locals === 0 ? 'Example assignments' : 'Assignment rows'}
          mixed={examples > 0 && locals > 0}
        >
          {stateCard ??
            (rows.length ? null : (
              <p className={styles.empty} data-testid="school-rows-empty">
                No open local rows. Source status is still unverified.
              </p>
            ))}
        </Runway>
      </Panel>
      <div className={styles.side} data-side="right">
        {selected ? (
          <TaskInspector
            task={selected}
            plan={plan}
            source={selected.provenance === 'example' ? quiet : { state: 'unknown', asOf: null, reason: 'Source unverified' }}
            focus={actions.focus}
            close={actions.close}
            readerHref={readerHref?.(selected.id) ?? null}
          />
        ) : null}
        {/* Beside an open task there is room for one more panel: the exam when it is one. */}
        {selected && !selected.exam ? null : (
          <div className={selected ? styles.wideOnly : styles.cell}>{examPanel}</div>
        )}
        {selected?.exam ? null : (
          <div className={selected ? `${styles.grow} ${styles.wideOnly}` : styles.grow}>{dialPanel}</div>
        )}
        {plan && isLocal && (!selected || selected.exam) ? (
          <div className={selected ? `${styles.grow} ${styles.wideOnly}` : styles.wideOnly}>
            <StudyBlocks blocks={plan.blocks.slice(0, 8)} tasks={byId} source={quiet} now={minute} skip={actions.skip} />
          </div>
        ) : null}
      </div>
    </div>
  );

  const soon = plan?.blocks.filter((block) => dayPosition(block.start, today) < 7) ?? [];
  const calendar = (
    <div className={styles.wing} data-empty={isLocal ? undefined : ''}>
      <Panel
        title="Free hours"
        source={shown('Example classes and fixed hours. Not from Brightspace.')}
        hero
        className={styles.hero}
        data-testid="school-calendar"
      >
        <FreeHours
          plan={isLocal ? plan : null}
          rules={isLocal ? (sample?.rules ?? null) : null}
          tasks={isLocal ? [...byId.values()] : []}
          now={minute}
          active={selectedId}
        >
          {stateCard}
        </FreeHours>
      </Panel>
      <div className={styles.side}>
        {plan && isLocal ? (
          <>
            <WorkByTask title="Hours by task, 7 days" plan={plan} tasks={byId} from={today} to={addDays(today, 7)} source={quiet} />
            <div className={styles.wideOnly}>
              <WorkByTask title="Hours by task, the 7 days after" plan={plan} tasks={byId} from={addDays(today, 7)} to={addDays(today, 14)} source={quiet} />
            </div>
            <div className={styles.grow}>
              <StudyBlocks blocks={soon.slice(0, 12)} tasks={byId} source={quiet} now={minute} skip={actions.skip} />
            </div>
            {skipped.length ? <Btn action={actions.restore}>Undo moved blocks</Btn> : null}
          </>
        ) : (
          <>
            <div className={styles.grow}>{nextPanel}</div>
            <div className={styles.grow}>{examPanel}</div>
          </>
        )}
        <div className={`${styles.cell} ${styles.last}`}>{sourcePanel}</div>
      </div>
    </div>
  );

  const term = (
    <div className={styles.wing} data-empty={isLocal ? undefined : ''}>
      <Panel
        title="Term, one runway for each course"
        source={shown('Example course plans. The line is weight handed in, never a grade.')}
        hero
        className={styles.hero}
        data-testid="school-term"
      >
        <TermRunways courses={isLocal ? courses : null} now={minute}>
          {stateCard}
        </TermRunways>
      </Panel>
      <div className={styles.side}>
        <div className={styles.cell}>{examPanel}</div>
        <div className={styles.grow}>
          <HeaviestLeft courses={isLocal ? courses : null} source={quiet} />
        </div>
        <div className={styles.wideOnly}>{dialPanel}</div>
        <div className={`${styles.cell} ${styles.last}`}>{sourcePanel}</div>
      </div>
    </div>
  );

  return (
    <div className={styles.frame}>
      <StationPage
        station="school"
        title="School"
        lede="Read only. Nothing is ever handed in without your “submit it”."
        tabs={TABS}
        activeTab={pane}
        onSelectTab={onSelectTab}
        readState={resolved}
      >
        {locked && lock ? (
          <FocusPane
            task={locked}
            exam={ahead?.task.id === locked.id ? ahead.exam : null}
            lock={lock}
            left={plan?.left[locked.id] ?? locked.hours ?? lock.minutes / 60}
            others={tasks.length - 1}
            blocks={plan?.blocks.filter((block) => block.taskId === locked.id) ?? []}
            source={shown('The clock is real. The task is example data.')}
            asking={asking}
            ask={actions.ask}
            stay={actions.stay}
            end={actions.end}
          />
        ) : pane === 'board' ? (
          board
        ) : pane === 'calendar' ? (
          calendar
        ) : (
          term
        )}
      </StationPage>
    </div>
  );
}
