import { EngineHeadingParts } from '../../shell/EnginePageHeading';
import { useStation } from '../../shell/useStation';
import { EngineFleetView } from './fleet/EngineFleetView';
import { EngineApprovalView } from './approval/EngineApprovalView';
import { GitHubDeck } from './github/GitHubDeck';
import { EngineMapView } from './map/EngineMapView';
import { EngineOverviewView } from './overview/EngineOverviewView';
import { EnginePipelinesView } from './pipelines/EnginePipelinesView';
import { EnginePlanView } from './plan/EnginePlanView';
import { EngineStatusBar } from './shared/EngineStatusBar';
import { EngineStreamView } from './stream/EngineStreamView';
import { EngineSystemView } from './system/EngineSystemView';
import styles from './EngineStation.module.css';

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
    // It draws the plain heading of the kit, so the parts of the Engine come from here.
    return (
      <EngineHeadingParts>
        <GitHubDeck />
      </EngineHeadingParts>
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
