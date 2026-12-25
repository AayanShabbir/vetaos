import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useOptics } from '../hooks/useOptics';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { AthenaDrawer } from './AthenaDrawer';
import { type BackdropOwner, resolveBackdropOwner, SOLAR_FOCUS, type SolarFocusTarget } from './backdropArbiter';
import { CommandPalette } from './CommandPalette';
import { EngineChrome } from './EngineChrome';
import { MarsTarget } from './MarsTarget';
import { type SolarStageHandle } from './SolarStage';
import { type SolarScheduler } from './solar/solarScene';
import { Spotlight } from './Spotlight';
import { StationSwitcher } from './StationSwitcher';
import { useStation } from './useStation';
import { Wallpaper } from './Wallpaper';
import styles from './ViewportShell.module.css';

const DEFAULT_HANDOFF_SCHEDULER: SolarScheduler = {
  requestAnimationFrame: (cb) => window.requestAnimationFrame(cb),
  cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
  now: () => performance.now(),
};

export interface SolarSlotRenderArgs {
  /** False until the first visit to Life: nothing is loaded for a view that is not shown. */
  mounted: boolean;
  solarRef: RefObject<SolarStageHandle | null>;
  active: boolean;
  focus: SolarFocusTarget;
  reducedMotion: boolean;
  loadThree?: () => Promise<unknown>;
  scheduler: SolarScheduler;
}

export interface ViewportShellCoreProps {
  scheduler?: SolarScheduler;
  loadThree?: () => Promise<unknown>;
  renderSolar: (args: SolarSlotRenderArgs) => ReactNode;
}

export function ViewportShellCore({
  scheduler: schedulerProp,
  loadThree,
  renderSolar,
}: ViewportShellCoreProps) {
  const scheduler = schedulerProp ?? DEFAULT_HANDOFF_SCHEDULER;
  const { optics } = useOptics();
  useKeyboardShortcuts();
  const { activeDomain, activeTab } = useStation();
  const [documentHidden, setDocumentHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && Boolean(document.hidden),
  );

  const solarRef = useRef<SolarStageHandle>(null);
  const projectMars = useCallback(() => solarRef.current?.projectBody('mars') ?? null, []);

  useEffect(() => {
    const onVisibility = () => {
      setDocumentHidden(Boolean(document.hidden));
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const owner = resolveBackdropOwner({ domain: activeDomain, documentHidden });
  const solarFocus = SOLAR_FOCUS;

  // The solar stage is mounted by the first visit to Life, then kept (stopped) for a quick return.
  const [solarMounted, setSolarMounted] = useState(activeDomain === 'life');
  if (activeDomain === 'life' && !solarMounted) setSolarMounted(true);

  // Deferred start (R1 / B2): the solar stage stops at once when Life loses the screen, and starts on
  // the next rAF. A start that is still waiting is cancelled when the owner changes back.
  const [prevOwner, setPrevOwner] = useState<BackdropOwner>(owner);
  const [settledOwner, setSettledOwner] = useState<BackdropOwner>(owner);
  if (prevOwner !== owner) {
    setPrevOwner(owner);
    setSettledOwner('none');
  }

  const generationRef = useRef(0);
  const handoffRafRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (owner !== 'solar') {
      solarRef.current?.stop();
    }
    if (handoffRafRef.current !== null) {
      scheduler.cancelAnimationFrame(handoffRafRef.current);
      handoffRafRef.current = null;
    }

    generationRef.current += 1;
    const gen = generationRef.current;

    if (owner === 'none') {
      return;
    }

    handoffRafRef.current = scheduler.requestAnimationFrame(() => {
      handoffRafRef.current = null;
      if (generationRef.current === gen) {
        setSettledOwner(owner);
      }
    });

    return () => {
      if (handoffRafRef.current !== null) {
        scheduler.cancelAnimationFrame(handoffRafRef.current);
        handoffRafRef.current = null;
      }
    };
  }, [owner, scheduler]);

  const solarActive = owner === 'solar' && settledOwner === 'solar';

  return (
    <div
      id="v4-viewport-shell"
      className={`v4-viewport-shell veta-shell-active ${styles.viewportShell}`}
      data-active-tab={activeTab}
      data-domain={activeDomain}
      data-backdrop={activeDomain === 'engine' ? 'engine' : 'calm'}
      data-backdrop-owner={owner}
    >
      <Wallpaper />
      {renderSolar({
        mounted: solarMounted,
        solarRef,
        active: solarActive,
        focus: solarFocus,
        reducedMotion: optics.reducedMotion,
        loadThree,
        scheduler,
      })}
      {activeDomain === 'life' && solarActive && solarFocus === 'overview' ? (
        <MarsTarget projectMars={projectMars} />
      ) : null}
      <main id="v4-stage-viewport" className={`v4-stage-viewport ${styles.stageViewport}`}>
        <StationSwitcher />
      </main>
      <EngineChrome />
      <Spotlight />
      <AthenaDrawer />
      <CommandPalette />
    </div>
  );
}
