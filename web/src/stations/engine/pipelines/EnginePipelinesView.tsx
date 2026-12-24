import { useCallback, useState } from 'react';
import { useEngine } from '../../../data/engineStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { EngineWorkspacesView } from '../workspaces/EngineWorkspacesView';
import { PipelineCanvas } from './parts/PipelineCanvas';
import { PipelineTaskInspector } from './parts/PipelineTaskInspector';
import { PipelineTaskTable } from './parts/PipelineTaskTable';
import styles from './EnginePipelinesView.module.css';

export function EnginePipelinesView() {
  const { subView } = useStation();
  const { selectTask, mode, activeWorkspace } = useEngine();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const handleSelectTaskWithExpand = useCallback(
    (taskId: string) => {
      selectTask(taskId);
      setInspectorOpen(true);
    },
    [selectTask],
  );

  const closeInspector = useCallback(() => setInspectorOpen(false), []);

  const facts =
    mode !== 'demo'
      ? 'Live read is off in this build'
      : activeWorkspace
        ? `${activeWorkspace.name || activeWorkspace.workspace_id} · ${activeWorkspace.taskCount} tasks · ${activeWorkspace.edgeCount} edges · Example data`
        : 'No matching workspace';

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
          <PipelineTaskTable onSelect={handleSelectTaskWithExpand} />
        </div>

        <PipelineTaskInspector
          open={inspectorOpen}
          onClose={closeInspector}
          onSelectDepTask={handleSelectTaskWithExpand}
        />
      </div>
    </>
  );
}
