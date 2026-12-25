import { DeferredSolarStage } from './DeferredSolarStage';
import { ViewportShellCore } from './ViewportShellCore';
import type { SolarScheduler } from './solar/solarScene';

export interface ViewportShellProps {
  scheduler?: SolarScheduler;
  loadThree?: () => Promise<unknown>;
  loadEarthEngine?: () => Promise<unknown>;
}

export function ViewportShell(props: ViewportShellProps = {}) {
  return (
    <ViewportShellCore
      {...props}
      renderSolar={({ mounted, solarRef, active, focus, reducedMotion, loadThree, scheduler }) =>
        mounted ? (
          <DeferredSolarStage
            stageRef={solarRef}
            active={active}
            focus={focus}
            reducedMotion={reducedMotion}
            loadThree={loadThree}
            scheduler={scheduler}
            deferUntilPaint={false}
          />
        ) : null
      }
    />
  );
}
