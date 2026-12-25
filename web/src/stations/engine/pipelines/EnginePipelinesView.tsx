import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Segments } from '../../../components/kit/kit';
import { useEngine } from '../../../data/engineStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { GitHubPanel } from '../github/GitHubPanel';
import { useGitHub } from '../github/useGitHub';
import { useWide } from '../shared/useWide';
import { EngineWorkspacesView } from '../workspaces/EngineWorkspacesView';
import { AutopsyPanel } from './parts/AutopsyPanel';
import { PipelineCanvas, type RunChoice } from './parts/PipelineCanvas';
import { PipelineTaskInspector } from './parts/PipelineTaskInspector';
import { PipelineTaskTable } from './parts/PipelineTaskTable';
import { RunLog } from './parts/RunLog';
import { RunScrubber } from './parts/RunScrubber';
import { RunTimeline } from './parts/RunTimeline';
import { autopsyOf } from './run/autopsy';
import {
  FAILED_RUN,
  FAILED_RUN_CAUSES,
  FAILED_RUN_LESSON,
  failedRunTasks,
} from './run/failedRunSample';
import { buildRun, finalPhase } from './run/runModel';
import { useRunClock } from './run/useRunClock';
import styles from './EnginePipelinesView.module.css';

const SAMPLE: Source = { state: 'sample', asOf: null };
const OFF: Source = { state: 'unknown', asOf: null, reason: 'The live read is off in this build' };
/** The width of the detail panel beside the graph, with its gap. */
const DETAIL = 392;

type Lower = 'timeline' | 'table' | 'log';

// These two do not follow the run's clock, so they are left alone while it plays.
const Workspaces = memo(EngineWorkspacesView);
const Pulls = memo(function Pulls({ className }: { className?: string }) {
  const github = useGitHub();
  const source: Source =
    github.source === 'sample'
      ? SAMPLE
      : 'reason' in github
        ? { state: 'unknown', asOf: null, reason: github.reason }
        : { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt };
  return (
    <Panel title="Pull requests" source={source} className={className}>
      <GitHubPanel className={styles.pullsBody} />
    </Panel>
  );
});

export function EnginePipelinesView() {
  const { subView } = useStation();
  const {
    selectTask,
    mode,
    activeWorkspace,
    allWorkspaceTasks,
    filteredTasks,
    selectedTaskId,
    chosenTaskId,
  } = useEngine();
  const wide = useWide();
  const workspaceId = activeWorkspace?.workspace_id ?? '';

  const [lower, setLower] = useState<Lower>('timeline');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  // Both belong to one workspace. Another workspace starts with its own run and without an autopsy.
  const [picked, setPicked] = useState<{ workspaceId: string; choice: RunChoice }>({
    workspaceId: '',
    choice: 'current',
  });
  const [opened, setOpened] = useState<{ key: string; taskId: string } | null>(null);

  const hasFailedRun = mode === 'demo' && workspaceId === FAILED_RUN.workspaceId;
  const choice: RunChoice =
    hasFailedRun && picked.workspaceId === workspaceId ? picked.choice : 'current';
  const runKey = `${mode}|${workspaceId}|${choice}`;
  const run = useMemo(
    () =>
      choice === 'failed'
        ? buildRun(failedRunTasks(allWorkspaceTasks), FAILED_RUN_CAUSES)
        : buildRun(allWorkspaceTasks),
    [allWorkspaceTasks, choice],
  );
  const clock = useRunClock(run, runKey);
  const { at, past, move } = clock;

  const shownIds = useMemo(
    () => new Set(filteredTasks.map((task) => String(task.task_id))),
    [filteredTasks],
  );
  const nameOf = useCallback((id: string) => run.rows.get(id)?.task.title || id, [run]);
  const task = selectedTaskId ? (run.rows.get(selectedTaskId)?.task ?? null) : null;
  const openedId = opened?.key === runKey ? opened.taskId : null;
  const autopsy = useMemo(() => (openedId ? autopsyOf(run, openedId) : null), [run, openedId]);

  // Docked inspector: prefer the task waiting for approval, else the first running task.
  const preferredTask = useMemo(
    () =>
      filteredTasks.find((item) => finalPhase(item) === 'approval') ??
      filteredTasks.find((item) => finalPhase(item) === 'running') ??
      null,
    [filteredTasks],
  );
  useEffect(() => {
    if (!wide || !preferredTask) return;
    // A task already chosen here, or jumped to from another tab, stays chosen.
    if (filteredTasks.some((item) => String(item.task_id) === chosenTaskId)) return;
    selectTask(String(preferredTask.task_id));
  }, [wide, preferredTask, filteredTasks, chosenTaskId, selectTask]);

  const handleSelectTaskWithExpand = useCallback(
    (taskId: string) => {
      selectTask(taskId);
      setOpened(null);
      setInspectorOpen(true);
    },
    [selectTask],
  );
  const closeInspector = useCallback(() => setInspectorOpen(false), []);
  const closeAutopsy = useCallback(() => setOpened(null), []);
  const closePopover = useCallback(() => setPopoverOpen(false), []);
  const pickCurrentRun = useCallback(() => setPicked({ workspaceId: '', choice: 'current' }), []);
  const pickFailedRun = useCallback(
    () => setPicked({ workspaceId: FAILED_RUN.workspaceId, choice: 'failed' }),
    [],
  );

  const actions = useMemo(() => {
    const failed = (taskId: string) => {
      const row = run.rows.get(taskId);
      return row !== undefined && finalPhase(row.task) === 'failed';
    };
    return {
      run: {
        name: 'pipelines.run',
        label: (which) =>
          which === 'failed' ? `Show the failed run of ${FAILED_RUN.time}` : 'Show this run',
        blocked: (which) =>
          which === 'current' || (which === 'failed' && hasFailedRun)
            ? null
            : 'This workspace has no such run in its record',
        run: (which) => {
          setPicked({ workspaceId, choice: which === 'failed' ? 'failed' : 'current' });
          setOpened(null);
        },
      },
      autopsy: {
        name: 'pipelines.autopsy',
        label: (taskId) => `Open the autopsy of ${nameOf(taskId)}`,
        blocked: (taskId) => (failed(taskId) ? null : 'Only a failed task has an autopsy'),
        run: (taskId) => {
          selectTask(taskId);
          setInspectorOpen(true);
          setOpened({ key: runKey, taskId });
        },
      },
    } satisfies Record<string, NamedAction>;
  }, [run, runKey, workspaceId, hasFailedRun, nameOf, selectTask]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  const source = mode === 'demo' ? SAMPLE : OFF;
  const locked = past
    ? 'This is the past. Go to the latest moment to approve or reassign.'
    : choice === 'failed'
      ? 'This run is over. Go to this run to approve or reassign.'
      : null;
  const shown = mode === 'demo' && filteredTasks.length > 0;
  const covered = !wide && (inspectorOpen || autopsy !== null) && shown;

  const facts =
    mode !== 'demo'
      ? 'Live read is off in this build'
      : activeWorkspace
        ? `${activeWorkspace.name || activeWorkspace.workspace_id} · ${activeWorkspace.taskCount} tasks · ${activeWorkspace.edgeCount} edges · Example data`
        : 'No matching workspace';

  const timeline = (
    <RunTimeline
      run={run}
      shownIds={shownIds}
      now={clock.now}
      past={past}
      selectedId={selectedTaskId}
      onSelect={handleSelectTaskWithExpand}
      laneHeight={wide ? 24 : 20}
    />
  );
  const table = (
    <PipelineTaskTable
      run={run}
      shownIds={shownIds}
      at={at}
      selectedId={selectedTaskId}
      onSelect={handleSelectTaskWithExpand}
      wide={wide}
    />
  );
  const lowerName = { timeline: 'Run timeline', table: 'Pipeline tasks', log: 'Run log' }[lower];

  return (
    <>
      <EnginePageHeading
        title="Pipelines"
        facts={facts}
        sources={[
          mode === 'demo'
            ? {
                id: 'pipelines',
                name: 'Pipelines',
                tone: 'idle',
                state: 'Fixed sample',
                detail: 'A fixed sample. Nothing is read from a live source.',
              }
            : {
                id: 'pipelines',
                name: 'Pipelines',
                tone: 'wait',
                state: 'Offline preview',
                detail: 'This build makes no network calls.',
              },
        ]}
      />
      <div id="v4-pipelines-stage" className={styles.stage}>
        <div className={styles.leftCol}>
          <Workspaces
            popoverOpen={popoverOpen}
            onClosePopover={closePopover}
            autoFocusSearch={subView === 'workspaces'}
            failedRunShown={choice === 'failed'}
            onPickFailedRun={pickFailedRun}
            onPickCurrentRun={pickCurrentRun}
          />
          {wide ? <Pulls className={styles.leftPulls} /> : null}
        </div>

        <div className={styles.work} data-covered={covered || undefined}>
          <PipelineCanvas
            source={source}
            run={run}
            at={at}
            choice={choice}
            hasFailedRun={hasFailedRun}
            chooseRun={actions.run}
            openAutopsy={actions.autopsy}
            autopsy={autopsy}
            covered={covered ? DETAIL : 0}
            popoverOpen={popoverOpen}
            onTogglePopover={() => setPopoverOpen((open) => !open)}
            onSelectTaskWithExpand={handleSelectTaskWithExpand}
          />
          <div className={styles.lowerRow}>
            {shown ? (
              <Panel
                className={styles.run}
                title={wide ? 'Run timeline' : lowerName}
                source={source}
                aria-labelledby={undefined}
                aria-label={wide ? 'Run timeline' : lowerName}
                actions={
                  wide ? null : (
                    <span className={styles.tabs}>
                      <Segments<Lower>
                        ariaLabel="Tasks view"
                        value={lower}
                        onSelect={setLower}
                        options={[
                          {
                            value: 'timeline',
                            label: 'Timeline',
                            testId: 'pipelines-lower-timeline',
                          },
                          { value: 'table', label: 'Table', testId: 'pipelines-lower-table' },
                          { value: 'log', label: 'Log', testId: 'pipelines-lower-log' },
                        ]}
                      />
                    </span>
                  )
                }
              >
                <div className={styles.runBody}>
                  {wide || lower === 'timeline' ? (
                    timeline
                  ) : lower === 'table' ? (
                    table
                  ) : (
                    <RunLog run={run} at={at} selectedId={selectedTaskId} nameOf={nameOf} />
                  )}
                </div>
                <RunScrubber run={run} clock={clock} nameOf={nameOf} />
              </Panel>
            ) : (
              <Panel className={styles.run} title="Run timeline" source={source}>
                <p className={styles.none}>
                  {mode === 'demo'
                    ? 'No task to put on a timeline.'
                    : 'Not known while the live read is off.'}
                </p>
              </Panel>
            )}
            {wide && shown ? (
              <Panel
                className={styles.tasks}
                title="Tasks"
                source={source}
                aria-labelledby={undefined}
                aria-label="Pipeline tasks"
              >
                {table}
              </Panel>
            ) : null}
            {wide ? null : <Pulls className={styles.pulls} />}
          </div>
        </div>

        {autopsy ? (
          <AutopsyPanel
            key={`${runKey}|${autopsy.taskId}`}
            autopsy={autopsy}
            run={run}
            source={source}
            docked={wide}
            lesson={choice === 'failed' ? FAILED_RUN_LESSON : null}
            at={at}
            nameOf={nameOf}
            onSeek={(event) => {
              if (event.at !== null) move({ type: 'seek', at: event.at });
            }}
            onClose={closeAutopsy}
          />
        ) : null}
        {/* The autopsy takes the inspector's place, so that Escape always has one panel to close. */}
        <PipelineTaskInspector
          open={inspectorOpen && !autopsy}
          docked={wide && !autopsy}
          source={source}
          run={run}
          task={mode === 'demo' && activeWorkspace ? task : null}
          at={at}
          locked={locked}
          autopsy={actions.autopsy}
          nameOf={nameOf}
          onClose={closeInspector}
          onSelectDepTask={handleSelectTaskWithExpand}
        />
      </div>
    </>
  );
}
