import { ENGINE_TAB_LABELS } from '../../data/shell';
import { EnginePageHeading } from '../../shell/EnginePageHeading';
import { useStation } from '../../shell/useStation';
import { EngineFleetView } from './fleet/EngineFleetView';
import { EngineApprovalView } from './approval/EngineApprovalView';
import { EngineMapView } from './map/EngineMapView';
import { EngineOverviewView } from './overview/EngineOverviewView';
import { EnginePipelinesView } from './pipelines/EnginePipelinesView';
import { EnginePlanView } from './plan/EnginePlanView';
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

// Tabs that draw their own heading, with their own facts and sources.
const OWN_HEADING: ReadonlySet<string> = new Set(['pipelines']);

export function EngineStation() {
  const { activeEngineTab } = useStation();
  return (
    <div className={styles.frame} data-space="engine">
      {OWN_HEADING.has(activeEngineTab) ? (
        <EngineTab />
      ) : (
        <>
          <EnginePageHeading title={activeEngineTab === 'approval' ? 'Approval' : ENGINE_TAB_LABELS[activeEngineTab]} />
          <div className={styles.body}>
            <EngineTab />
          </div>
        </>
      )}
    </div>
  );
}
