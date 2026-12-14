import { SolarStage } from './SolarStage';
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
      renderSolar={({ solarRef, active, focus, reducedMotion, loadThree, scheduler }) => (
        <SolarStage
          ref={solarRef}
          active={active}
          focus={focus}
          reducedMotion={reducedMotion}
          loadThree={loadThree}
          scheduler={scheduler}
        />
      )}
    />
  );
}
