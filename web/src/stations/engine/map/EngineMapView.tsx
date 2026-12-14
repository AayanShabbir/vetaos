import { useStation } from '../../../shell/useStation';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import { HarnessCommDock } from './parts/HarnessCommDock';
import { HarnessDock } from './parts/HarnessDock';
import { HarnessInspector } from './parts/HarnessInspector';
import styles from './EngineMapView.module.css';

export function EngineMapView() {
  const { subView } = useStation();

  if (subView === 'workspace') {
    return (
      <div className={styles.overlay}>
        <EngineWorkspacePanel />
      </div>
    );
  }

  return (
    <div className={styles.overlay}>
      <HarnessDock />
      <HarnessInspector />
      <HarnessCommDock />
    </div>
  );
}
