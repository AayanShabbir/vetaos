import { DeferredSolarStage } from './DeferredSolarStage';
import { ViewportShellCore } from './ViewportShellCore';
import type { SolarScheduler } from './solar/solarScene';
import type { RenderVetaAvatar } from './veta/VetaPanel';

export interface ViewportShellProps {
  scheduler?: SolarScheduler;
  loadThree?: () => Promise<unknown>;
  renderAvatar?: RenderVetaAvatar;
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
