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
}

export function DeferredSolarStage({
  stageRef,
  active,
  focus,
  reducedMotion,
  loadThree,
  scheduler,
  loadSolarStage,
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
    if (hidden || Stage) return;
    let cancelled = false;
    const load = loadSolarStage ?? (() => import('./SolarStage'));
    void firstPaintReady.then(() => {
      if (cancelled || document.hidden) return undefined;
      return load()
        .then((mod) => {
          if (!cancelled && !document.hidden) setStage(() => mod.SolarStage);
        })
        .catch(() => {
          // Keep the safe fallback still when the deferred chunk cannot load.
        });
    });
    return () => {
      cancelled = true;
    };
  }, [hidden, Stage, loadSolarStage]);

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
