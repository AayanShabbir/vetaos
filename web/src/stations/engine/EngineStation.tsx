import { useStation } from '../../shell/useStation';
import { EngineFleetView } from './fleet/EngineFleetView';
import { EngineApprovalView } from './approval/EngineApprovalView';
import { EngineMapView } from './map/EngineMapView';
import { EngineOverviewView } from './overview/EngineOverviewView';
import { EnginePipelinesView } from './pipelines/EnginePipelinesView';
import { EnginePlanView } from './plan/EnginePlanView';
import { EngineSystemView } from './system/EngineSystemView';

export function EngineStation() {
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
