import { useMemo } from 'react';
import { DeferredSolarStage, type SolarStageLoader } from './DeferredSolarStage';
import { firstPaintReady } from './solar/firstPaint';
import { ViewportShellCore } from './ViewportShellCore';
import type { SolarScheduler } from './solar/solarScene';
import type { RenderVetaAvatar } from './veta/VetaPanel';

export interface DeferredViewportShellProps {
  scheduler?: SolarScheduler;
  loadThree?: () => Promise<unknown>;
  loadSolarStage?: SolarStageLoader;
  renderAvatar?: RenderVetaAvatar;
}

function createPaintGatedScheduler(base: SolarScheduler): SolarScheduler {
  let released = false;
  let nextId = 1;
  const pending = new Map<number, (time: number) => void>();
  const realIds = new Map<number, number>();

  void firstPaintReady.then(() => {
    released = true;
    for (const [id, cb] of pending) {
      pending.delete(id);
      realIds.set(id, base.requestAnimationFrame(cb));
    }
  });

  return {
    requestAnimationFrame: (cb) => {
      const id = nextId++;
      if (released) {
        realIds.set(id, base.requestAnimationFrame(cb));
      } else {
        pending.set(id, cb);
      }
      return id;
    },
    cancelAnimationFrame: (id) => {
      pending.delete(id);
      const realId = realIds.get(id);
      if (realId !== undefined) {
        base.cancelAnimationFrame(realId);
        realIds.delete(id);
      }
    },
    now: () => base.now(),
  };
}

export function DeferredViewportShell({
  loadSolarStage,
  scheduler,
  ...props
}: DeferredViewportShellProps = {}) {
  const baseScheduler = useMemo<SolarScheduler>(
    () =>
      scheduler ?? {
        requestAnimationFrame: (cb) => window.requestAnimationFrame(cb),
        cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
        now: () => performance.now(),
      },
    [scheduler],
  );
  const paintGatedScheduler = useMemo(() => createPaintGatedScheduler(baseScheduler), [baseScheduler]);

  return (
    <ViewportShellCore
      {...props}
      scheduler={paintGatedScheduler}
      renderSolar={({ mounted, solarRef, active, focus, reducedMotion, loadThree, scheduler: solarScheduler }) =>
        mounted ? (
          <DeferredSolarStage
            stageRef={solarRef}
            active={active}
            focus={focus}
            reducedMotion={reducedMotion}
            loadThree={loadThree}
            scheduler={solarScheduler}
            loadSolarStage={loadSolarStage}
          />
        ) : null
      }
    />
  );
}
