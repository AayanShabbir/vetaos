import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useHeadingFocus, useSpotlightReturn } from '../hooks/useHeadingFocus';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useOptics } from '../hooks/useOptics';
import { useVetaPage } from '../hooks/useVetaPage';
import { useMotionLevel } from '../motion';
import { useSound } from '../sound';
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
import { VetaPage } from './veta/VetaPage';
import type { RenderVetaAvatar } from './veta/VetaPanel';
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
  /** Veta's body, for the drawer and for the /veta page. Only one of the two is ever mounted. */
  renderAvatar?: RenderVetaAvatar;
}

const NOTICE_MS = 3000;

/** The `m` key and the command line change sound and motion without a button, so the change is said in words. */
function DeviceNotice() {
  const { muted } = useSound();
  const level = useMotionLevel();
  const [seen, setSeen] = useState({ muted, level });
  const [notice, setNotice] = useState<string | null>(null);
  if (seen.muted !== muted || seen.level !== level) {
    setSeen({ muted, level });
    if (seen.level !== level) setNotice(`Motion is ${level} now.`);
    else setNotice(muted ? 'Sound is off. The m key turns it on.' : 'Sound is on. The m key turns it off.');
  }

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <p id="device-notice" className={styles.deviceNotice} role="status" hidden={!notice}>
      {notice}
    </p>
  );
}

export function ViewportShellCore({
  scheduler: schedulerProp,
  loadThree,
  renderSolar,
  renderAvatar,
}: ViewportShellCoreProps) {
  const scheduler = schedulerProp ?? DEFAULT_HANDOFF_SCHEDULER;
  const { optics } = useOptics();
  const { onVeta, leaveVeta } = useVetaPage();
  useKeyboardShortcuts(onVeta ? leaveVeta : undefined);
  const { activeDomain, activeTab, commandPaletteOpen, spotlightOpen, subView } = useStation();
  useHeadingFocus(onVeta ? 'veta' : `${activeTab} ${subView ?? ''}`, commandPaletteOpen);
  useSpotlightReturn(spotlightOpen);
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

  // The Sun stops under the /veta page as it does in a hidden window.
  const owner = resolveBackdropOwner({ domain: activeDomain, documentHidden: documentHidden || onVeta });
  const solarFocus = SOLAR_FOCUS;

  // The solar stage is mounted by the first visit to Life, then kept (stopped) for a quick return.
  const [solarMounted, setSolarMounted] = useState(activeDomain === 'life' && !onVeta);
  if (activeDomain === 'life' && !onVeta && !solarMounted) setSolarMounted(true);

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
        // One 3D context in the app: on the /veta page it belongs to the avatar.
        mounted: solarMounted && !onVeta,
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
        {onVeta ? <VetaPage renderAvatar={renderAvatar} /> : <StationSwitcher />}
      </main>
      <EngineChrome />
      <Spotlight />
      {onVeta ? null : <AthenaDrawer renderAvatar={renderAvatar} />}
      <CommandPalette />
      <DeviceNotice />
    </div>
  );
}
