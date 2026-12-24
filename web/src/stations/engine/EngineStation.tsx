import { useStation } from '../../shell/useStation';
import { EngineFleetView } from './fleet/EngineFleetView';
import { EngineApprovalView } from './approval/EngineApprovalView';
import { EngineMapView } from './map/EngineMapView';
import { EngineOverviewView } from './overview/EngineOverviewView';
import { EnginePipelinesView } from './pipelines/EnginePipelinesView';
import { EnginePlanView } from './plan/EnginePlanView';
import { EngineStatusBar } from './shared/EngineStatusBar';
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
  return <EngineSystemView />;
}

export function EngineStation() {
  return (
    <div className={styles.frame} data-space="engine">
      <EngineTab />
      <EngineStatusBar />
    </div>
  );
}
