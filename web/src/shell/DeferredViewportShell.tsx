import { DeferredSolarStage, type SolarStageLoader } from './DeferredSolarStage';
import { ViewportShellCore } from './ViewportShellCore';
import type { SolarScheduler } from './solar/solarScene';

export interface DeferredViewportShellProps {
  scheduler?: SolarScheduler;
  loadThree?: () => Promise<unknown>;
  loadEarthEngine?: () => Promise<unknown>;
  loadSolarStage?: SolarStageLoader;
}

export function DeferredViewportShell({
  loadSolarStage,
  ...props
}: DeferredViewportShellProps = {}) {
  return (
    <ViewportShellCore
      {...props}
      renderSolar={({ solarRef, active, focus, reducedMotion, loadThree, scheduler }) => (
        <DeferredSolarStage
          stageRef={solarRef}
          active={active}
          focus={focus}
          reducedMotion={reducedMotion}
          loadThree={loadThree}
          scheduler={scheduler}
          loadSolarStage={loadSolarStage}
        />
      )}
    />
  );
}
