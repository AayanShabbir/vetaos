import { useCallback, useEffect, useState } from 'react';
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

  const [inspectorCollapsed, setInspectorCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 1600,
  );
  const [popoverOpen, setPopoverOpen] = useState(false);

  // Responsive inspector auto-collapse at < 1600px
  useEffect(() => {
    let compactInspector = window.innerWidth < 1600;
    const onResize = () => {
      const compact = window.innerWidth < 1600;
      if (compact !== compactInspector) {
        compactInspector = compact;
        setInspectorCollapsed(compact);
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Escape collapses expanded inspector on < 1600px viewports
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && window.innerWidth < 1600 && !inspectorCollapsed) {
        setInspectorCollapsed(true);
        event.stopPropagation();
        document.getElementById('btn-toggle-pipeline-inspector')?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [inspectorCollapsed]);

  const handleSelectTaskWithExpand = useCallback(
    (taskId: string) => {
      selectTask(taskId);
      if (window.innerWidth < 1600) {
        setInspectorCollapsed(false);
      }
    },
    [selectTask],
  );

  const handleToggleInspector = useCallback(() => {
    setInspectorCollapsed((prev) => {
      const next = !prev;
      if (typeof CustomEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('veta:inspector-toggle', {
            detail: { panelId: 'pipeline-task-inspector', collapsed: next },
          }),
        );
      }
      return next;
    });
  }, []);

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
        data-inspector={inspectorCollapsed ? 'closed' : 'open'}
      >
        <EngineWorkspacesView
          popoverOpen={popoverOpen}
          onClosePopover={() => setPopoverOpen(false)}
          autoFocusSearch={subView === 'workspaces'}
        />

        <div className={styles.work}>
          <PipelineCanvas
            inspectorCollapsed={inspectorCollapsed}
            popoverOpen={popoverOpen}
            onTogglePopover={() => setPopoverOpen((p) => !p)}
            onSelectTaskWithExpand={handleSelectTaskWithExpand}
          />
          <PipelineTaskTable onSelect={handleSelectTaskWithExpand} />
        </div>

        <PipelineTaskInspector
          collapsed={inspectorCollapsed}
          onToggleCollapse={handleToggleInspector}
          onSelectDepTask={handleSelectTaskWithExpand}
        />
      </div>
    </>
  );
}
