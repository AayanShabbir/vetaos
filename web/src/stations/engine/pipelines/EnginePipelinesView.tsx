import { useCallback, useEffect, useMemo, useState } from 'react';
import { Panel, Segments } from '../../../components/kit/kit';
import { useEngine } from '../../../data/engineStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { GitHubPanel } from '../github/GitHubPanel';
import { useWide } from '../shared/useWide';
import { EngineWorkspacesView } from '../workspaces/EngineWorkspacesView';
import { PipelineCanvas } from './parts/PipelineCanvas';
import { PipelineTaskInspector } from './parts/PipelineTaskInspector';
import { PipelineTaskTable } from './parts/PipelineTaskTable';
import { RunTimeline } from './parts/RunTimeline';
import styles from './EnginePipelinesView.module.css';

export function EnginePipelinesView() {
  const { subView } = useStation();
  const { selectTask, mode, activeWorkspace, filteredTasks, selectedTaskId } = useEngine();
  const [lower, setLower] = useState<'timeline' | 'table'>('timeline');
  const wide = useWide();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const workspaceKey = activeWorkspace?.workspace_id ?? '';
  const [picked, setPicked] = useState<{ workspace: string; taskId: string } | null>(null);

  // Docked inspector: prefer the task waiting for approval, else the first running task.
  const preferredTask = useMemo(() => {
    const running = filteredTasks.filter((task) =>
      ['in-progress', 'in_progress', 'running', 'active'].includes(
        String(task.status ?? '').trim().toLowerCase(),
      ),
    );
    return (
      running.find(
        (task) => String(task.gateState ?? '').trim().toUpperCase() === 'AWAITING APPROVAL',
      ) ??
      running[0] ??
      null
    );
  }, [filteredTasks]);

  useEffect(() => {
    if (!wide || !preferredTask) return;
    if (picked && picked.workspace === workspaceKey && picked.taskId === selectedTaskId) return;
    if (String(preferredTask.task_id) !== selectedTaskId) {
      selectTask(String(preferredTask.task_id));
    }
  }, [wide, preferredTask, workspaceKey, picked, selectedTaskId, selectTask]);

  const handleSelectTaskWithExpand = useCallback(
    (taskId: string) => {
      selectTask(taskId);
      setPicked({ workspace: workspaceKey, taskId });
      setInspectorOpen(true);
    },
    [selectTask, workspaceKey],
  );

  const closeInspector = useCallback(() => setInspectorOpen(false), []);

  const facts =
    mode !== 'demo'
      ? 'Live read is off in this build'
      : activeWorkspace
        ? `${activeWorkspace.name || activeWorkspace.workspace_id} · ${activeWorkspace.taskCount} tasks · ${activeWorkspace.edgeCount} edges · Example data`
        : 'No matching workspace';

  const lowerSwitch = (
    <Segments<'timeline' | 'table'>
      ariaLabel="Tasks view"
      value={lower}
      onSelect={setLower}
      options={[
        { value: 'timeline', label: 'Timeline', testId: 'pipelines-lower-timeline' },
        { value: 'table', label: 'Table', testId: 'pipelines-lower-table' },
      ]}
    />
  );

  return (
    <>
      <EnginePageHeading
        title="Pipelines"
        facts={facts}
        sources={[
          mode === 'demo'
            ? { id: 'pipelines', name: 'Pipelines', tone: 'idle', state: 'Fixed sample', detail: 'A fixed sample. Nothing is read from a live source.' }
            : { id: 'pipelines', name: 'Pipelines', tone: 'wait', state: 'Offline preview', detail: 'This build makes no network calls.' },
        ]}
      />
      <div
        id="v4-pipelines-stage"
        className={`v4-pipelines-stage spatial-pipeline-stage ${styles.v4PipelinesStage}`}
      >
        <EngineWorkspacesView
          popoverOpen={popoverOpen}
          onClosePopover={() => setPopoverOpen(false)}
          autoFocusSearch={subView === 'workspaces'}
        />

        <div className={styles.work}>
          <PipelineCanvas
            popoverOpen={popoverOpen}
            onTogglePopover={() => setPopoverOpen((p) => !p)}
            onSelectTaskWithExpand={handleSelectTaskWithExpand}
          />
          <div className={styles.lowerRow}>
          {lower === 'table' ? (
            <PipelineTaskTable onSelect={handleSelectTaskWithExpand} actions={lowerSwitch} />
          ) : mode === 'demo' && filteredTasks.length > 0 ? (
            <Panel className={styles.tablePanel} title="Run timeline" aria-label="Run timeline" actions={lowerSwitch}>
              <RunTimeline tasks={filteredTasks} selectedId={selectedTaskId} onSelect={handleSelectTaskWithExpand} />
            </Panel>
          ) : null}
          <GitHubPanel className={styles.pulls} />
          </div>
        </div>

        <PipelineTaskInspector
          open={inspectorOpen}
          docked={wide}
          onClose={closeInspector}
          onSelectDepTask={handleSelectTaskWithExpand}
        />
      </div>
    </>
  );
}
