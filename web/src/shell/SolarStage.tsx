import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { SolarFocusTarget } from './backdropArbiter';
import {
  FALLBACK_STILLS,
  OVERVIEW_COMPACT_FALLBACK,
  OVERVIEW_COMPACT_MEDIA,
} from './solar/solarConfig';
import {
  createSolarController,
  type SolarAnchorState,
  type SolarController,
  type SolarFocusProjection,
  type SolarFallbackReason,
  type SolarSceneState,
  type SolarScheduler,
  type ThreeModuleLike,
} from './solar/solarScene';
import { firstPaintReady } from './solar/firstPaint';
import { useStation } from './useStation';
import styles from './SolarStage.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';

export interface SolarStageHandle {
  stop: () => void;
  start: () => void;
  getState: () => SolarSceneState;
  projectBody: (id: 'mars') => SolarFocusProjection | null;
}

export interface SolarStageProps {
  active: boolean;
  focus: SolarFocusTarget;
  reducedMotion: boolean;
  loadThree?: () => Promise<unknown>;
  scheduler?: SolarScheduler;
}

declare global {
  interface Window {
    __vetaSolar?: {
      getState: () => SolarSceneState & { fallbackReason: SolarFallbackReason | null };
      setFocus: (focus: SolarFocusTarget) => void;
      setAnchor?: (anchor: { lat: number; lon: number } | null) => void;
      getAnchor?: () => SolarAnchorState;
      projectFocused?: () => SolarFocusProjection | null;
      projectBody?: (id: 'mars') => SolarFocusProjection | null;
      setOverviewOrbits?: (visible: boolean) => void;
    };
  }
}

export const SolarStage = forwardRef<SolarStageHandle, SolarStageProps>(function SolarStage(
  { active, focus, reducedMotion, loadThree, scheduler },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<SolarController | null>(null);
  const activeRef = useRef(active);
  const focusRef = useRef(focus);
  const reducedMotionRef = useRef(reducedMotion);
  const contextLostRef = useRef(false);
  const [fallbackReason, setFallbackReason] = useState<SolarFallbackReason | null>(null);
  const [recoveryNonce, setRecoveryNonce] = useState(0);

  useLayoutEffect(() => {
    activeRef.current = active;
    focusRef.current = focus;
    reducedMotionRef.current = reducedMotion;
  }, [active, focus, reducedMotion]);

  useImperativeHandle(
    ref,
    () => ({
      stop: () => {
        controllerRef.current?.stop();
      },
      start: () => {
        if (activeRef.current) {
          controllerRef.current?.start();
        }
      },
      getState: () =>
        controllerRef.current?.getState() ?? {
          mode: fallbackReason ? 'fallback' : 'paused',
          focus: focusRef.current,
          settled: true,
          frameCount: 0,
          texturedFrames: 0,
          running: false,
        },
      projectBody: (id) => controllerRef.current?.projectBody(id) ?? null,
    }),
    [fallbackReason],
  );

  useEffect(() => {
    window.__vetaSolar = {
      getState: () => ({
        ...(controllerRef.current?.getState() ?? {
          mode: fallbackReason ? 'fallback' : 'paused',
          focus: focusRef.current,
          settled: true,
          frameCount: 0,
          texturedFrames: 0,
          running: false,
        }),
        fallbackReason,
      }),
      setFocus: (nextFocus: SolarFocusTarget) => {
        controllerRef.current?.setFocus(nextFocus);
      },
      setAnchor: (anchor) => {
        controllerRef.current?.setAnchor(anchor);
      },
      getAnchor: () => controllerRef.current?.getAnchor() ?? {
        yaw: 2.1,
        targetYaw: 2.1,
        yawVel: 0,
        settled: true,
        bearing: 0,
        restYaw: 2.1,
        anchor: null,
      },
      projectFocused: () => controllerRef.current?.projectFocused() ?? null,
      projectBody: (id) => controllerRef.current?.projectBody(id) ?? null,
      setOverviewOrbits: (visible) => controllerRef.current?.setOverviewOrbits?.(visible),
    };
    return () => {
      delete window.__vetaSolar;
    };
  }, [fallbackReason]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleRestored = () => {
      // Only a matching loss on this canvas may recover; spurious and duplicate events are ignored.
      if (!contextLostRef.current) return;
      contextLostRef.current = false;
      controllerRef.current?.dispose();
      controllerRef.current = null;
      // The fallback still covers the gap; the replacement clears it after its first frame.
      if (activeRef.current) setRecoveryNonce((nonce) => nonce + 1);
    };
    canvas.addEventListener('webglcontextrestored', handleRestored);
    return () => {
      canvas.removeEventListener('webglcontextrestored', handleRestored);
    };
  }, []);

  const inFlightThreeRef = useRef<Promise<ThreeModuleLike> | null>(null);

  useEffect(() => {
    if (!active) {
      controllerRef.current?.stop();
      return;
    }

    if (controllerRef.current) {
      controllerRef.current.setFocus(focusRef.current);
      controllerRef.current.setReducedMotion(reducedMotionRef.current);
      controllerRef.current.start();
      return;
    }

    let cancelled = false;
    if (!inFlightThreeRef.current) {
      const loader = loadThree ?? (() => import(/* @vite-ignore */ THREE_SPECIFIER));
      inFlightThreeRef.current = loader() as Promise<ThreeModuleLike>;
    }

    void inFlightThreeRef.current
      .then((mod) => {
        if (cancelled || controllerRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctrl = createSolarController({
          three: mod,
          canvas,
          initialFocus: focusRef.current,
          reducedMotion: reducedMotionRef.current,
          scheduler,
          afterFirstPaint: firstPaintReady,
          onFallback: (reason) => {
            if (reason === 'context-lost') contextLostRef.current = true;
            setFallbackReason(reason);
          },
          onFirstFrame: () => {
            // The replacement's first successful draw is what retires the fallback still.
            setFallbackReason(null);
          },
        });
        controllerRef.current = ctrl;
        if (window.__planetPendingAnchor !== undefined) {
          ctrl.setAnchor(window.__planetPendingAnchor);
        }
        if (activeRef.current) {
          ctrl.start();
        }
      })
      .catch(() => {
        inFlightThreeRef.current = null;
        if (!cancelled) {
          setFallbackReason('import-error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [active, loadThree, scheduler, recoveryNonce]);

  useEffect(() => {
    controllerRef.current?.setFocus(focus);
  }, [focus]);

  useEffect(() => {
    controllerRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const handleSolarResize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      controllerRef.current?.resize(w, h);
    };
    window.addEventListener('resize', handleSolarResize);
    return () => {
      window.removeEventListener('resize', handleSolarResize);
    };
  }, []);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  const showFallback = fallbackReason !== null;

  return (
    <div
      id="solar-stage"
      className={styles.solarStage}
      data-active={active ? 'true' : 'false'}
      data-focus={focus}
      data-mode={showFallback ? 'fallback' : active ? 'webgl' : 'paused'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} id="solar-webgl-canvas" className={styles.webglCanvas} />
      <picture className={styles.fallbackPicture} hidden={!showFallback}>
        {focus === 'overview' ? (
          <source media={OVERVIEW_COMPACT_MEDIA} srcSet={OVERVIEW_COMPACT_FALLBACK} />
        ) : null}
        <img
          id="solar-fallback-still"
          className={styles.fallbackStill}
          src={FALLBACK_STILLS[focus]}
          alt=""
          hidden={!showFallback}
        />
      </picture>
      {focus !== 'overview' && focus !== 'sun' ? (
        <div className={styles.hudOverlay} aria-hidden="true">
          <svg
            className={styles.hudRings}
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
          >
            <circle className={styles.hudRing} cx="720" cy="450" r="290" />
            <circle className={styles.hudRingDashed} cx="720" cy="450" r="440" />
            <circle className={styles.hudRing} cx="720" cy="450" r="610" />
          </svg>
        </div>
      ) : null}
      {focus === 'overview' && !showFallback ? (
        <span className={styles.scaleNote} aria-hidden="true">
          Orbital overview · not to scale
        </span>
      ) : null}
      {focus === 'sun' ? null : <div className={styles.scrim} aria-hidden="true" />}
    </div>
  );
});

/**
 * Life's only way to School: a native button over the live projection of the real Mars body.
 * Mount it only while the overview is the active, rendered backdrop. Position is written straight to the DOM
 * each frame (no React state), and the button is hidden while there is no live, in-frustum projection.
 */
export function MarsTarget({ projectMars }: { projectMars: () => SolarFocusProjection | null }) {
  const { selectStation } = useStation();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const button = buttonRef.current;
      const mars = projectMars();
      if (button) {
        if (mars) {
          const size = Math.max(44, mars.diameter);
          button.style.width = `${size}px`;
          button.style.height = `${size}px`;
          button.style.transform = `translate(${mars.centreX - size / 2}px, ${mars.centreY - size / 2}px)`;
        }
        button.hidden = !mars;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [projectMars]);

  return (
    <button
      ref={buttonRef}
      id="life-mars-target"
      type="button"
      className={styles.marsTarget}
      aria-label="Mars: Open School"
      hidden
      onClick={() => {
        const mars = projectMars();
        if (!mars) {
          if (buttonRef.current) buttonRef.current.hidden = true;
          return;
        }
        selectStation('school');
      }}
    >
      <span className={styles.marsCue} aria-hidden="true">
        Mars · School
      </span>
    </button>
  );
}
