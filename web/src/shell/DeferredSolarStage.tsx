import {
  useEffect,
  useState,
  type ForwardRefExoticComponent,
  type RefAttributes,
  type RefObject,
} from 'react';
import type { SolarFocusTarget } from './backdropArbiter';
import {
  FALLBACK_STILLS,
  OVERVIEW_COMPACT_FALLBACK,
  OVERVIEW_COMPACT_MEDIA,
} from './solar/solarConfig';
import { firstPaintReady } from './solar/firstPaint';
import type { SolarScheduler } from './solar/solarScene';
import type { SolarStageHandle, SolarStageProps } from './SolarStage';
import styles from './SolarStage.module.css';

export type SolarStageModule = typeof import('./SolarStage');
export type SolarStageLoader = () => Promise<SolarStageModule>;
type SolarStageComponent = ForwardRefExoticComponent<SolarStageProps & RefAttributes<SolarStageHandle>>;

export interface DeferredSolarStageProps {
  stageRef: RefObject<SolarStageHandle | null>;
  active: boolean;
  focus: SolarFocusTarget;
  reducedMotion: boolean;
  loadThree?: () => Promise<unknown>;
  scheduler?: SolarScheduler;
  loadSolarStage?: SolarStageLoader;
  deferUntilPaint?: boolean;
}

export function DeferredSolarStage({
  stageRef,
  active,
  focus,
  reducedMotion,
  loadThree,
  scheduler,
  loadSolarStage,
  deferUntilPaint = true,
}: DeferredSolarStageProps) {
  const [Stage, setStage] = useState<SolarStageComponent | null>(null);
  const [hidden, setHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && Boolean(document.hidden),
  );

  useEffect(() => {
    const onVisibility = () => setHidden(Boolean(document.hidden));
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (Stage || (deferUntilPaint && hidden)) return;
    let cancelled = false;
    const load = loadSolarStage ?? (() => import('./SolarStage'));
    const mount = () =>
      load()
        .then((mod) => {
          if (!cancelled && (!deferUntilPaint || !document.hidden)) setStage(() => mod.SolarStage);
        })
        .catch(() => {
          // Keep the safe fallback still when the deferred chunk cannot load.
        });
    if (deferUntilPaint) {
      void firstPaintReady.then(() => {
        if (cancelled || document.hidden) return undefined;
        return mount();
      });
    } else {
      void mount();
    }
    return () => {
      cancelled = true;
    };
  }, [hidden, Stage, loadSolarStage, deferUntilPaint]);

  useEffect(() => {
    if (deferUntilPaint || Stage) return;
    const pending: NonNullable<Window['__vetaSolar']> = {
      getState: () => ({
        mode: 'paused',
        focus,
        settled: true,
        frameCount: 0,
        texturedFrames: 0,
        running: false,
        fallbackReason: null,
      }),
      setFocus: () => undefined,
      setAnchor: () => undefined,
      getAnchor: () => ({
        yaw: 2.1,
        targetYaw: 2.1,
        yawVel: 0,
        settled: true,
        bearing: 0,
        restYaw: 2.1,
        anchor: null,
      }),
      projectFocused: () => null,
      projectBody: () => null,
      setOverviewOrbits: () => undefined,
    };
    window.__vetaSolar = pending;
    return () => {
      if (window.__vetaSolar === pending) delete window.__vetaSolar;
    };
  }, [deferUntilPaint, Stage, focus]);

  if (Stage) {
    return (
      <Stage
        ref={stageRef}
        active={active}
        focus={focus}
        reducedMotion={reducedMotion}
        loadThree={loadThree}
        scheduler={scheduler}
      />
    );
  }

  return (
    <div
      id="solar-stage"
      className={styles.solarStage}
      data-active={active ? 'true' : 'false'}
      data-focus={focus}
      data-mode="fallback"
      aria-hidden="true"
    >
      <picture className={styles.fallbackPicture}>
        {focus === 'overview' ? (
          <source media={OVERVIEW_COMPACT_MEDIA} srcSet={OVERVIEW_COMPACT_FALLBACK} />
        ) : null}
        <img id="solar-fallback-still" className={styles.fallbackStill} src={FALLBACK_STILLS[focus]} alt="" />
      </picture>
      {focus === 'sun' ? null : <div className={styles.scrim} aria-hidden="true" />}
    </div>
  );
}
