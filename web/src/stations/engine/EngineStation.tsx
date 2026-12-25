import { EnginePageHeading } from '../../shell/EnginePageHeading';
import { useStation } from '../../shell/useStation';
import { EngineFleetView } from './fleet/EngineFleetView';
import { EngineApprovalView } from './approval/EngineApprovalView';
import { GitHubPanel as GitHubScreen } from './github/GitHubPanel';
import { EngineMapView } from './map/EngineMapView';
import { EngineOverviewView } from './overview/EngineOverviewView';
import { EnginePipelinesView } from './pipelines/EnginePipelinesView';
import { EnginePlanView } from './plan/EnginePlanView';
import { EngineStatusBar } from './shared/EngineStatusBar';
import { EngineStreamView } from './stream/EngineStreamView';
import { EngineSystemView } from './system/EngineSystemView';
import styles from './EngineStation.module.css';

/** The desktop app reads GitHub. Without it the panel shows its sample. */
const hasGitHub = () => Boolean((window as unknown as { vetaosDesktop?: { github?: unknown } }).vetaosDesktop?.github);

function EngineTab() {
  const { activeEngineTab } = useStation();

  if (activeEngineTab === 'pipelines') {
    return <EnginePipelinesView />;
  }
  if (activeEngineTab === 'plan') {
    return <EnginePlanView />;
  }
  if (activeEngineTab === 'orbital') {
    return <EngineMapView />;
  }
  if (activeEngineTab === 'fleet') {
    return <EngineFleetView />;
  }
  if (activeEngineTab === 'overview') {
    return <EngineOverviewView />;
  }
  if (activeEngineTab === 'approval') {
    return <EngineApprovalView />;
  }
  if (activeEngineTab === 'stream') {
    return <EngineStreamView />;
  }
  if (activeEngineTab === 'github') {
    return (
      <>
        <EnginePageHeading title="GitHub" facts={hasGitHub() ? undefined : 'Example data'} />
        <GitHubScreen className={styles.screen} />
      </>
    );
  }
  return <EngineSystemView />;
}

export function EngineStation() {
  return (
    <div className={styles.frame} data-space="engine">
      <EngineStatusBar />
      <EngineTab />
    </div>
  );
}
