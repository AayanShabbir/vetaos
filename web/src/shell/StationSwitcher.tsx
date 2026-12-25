import { useEffect, useRef, useState } from 'react';
import { type StationId, type SubTabStation } from '../data/shell';
import { BriefStation } from '../stations/brief/BriefStation';
import { EngineStation } from '../stations/engine';
import { FitnessStation } from '../stations/fitness';
import { InboxStation } from '../stations/inbox/InboxStation';
import { KnowledgeStation } from '../stations/knowledge';
import { LifeStation, lifeStyles } from '../stations/life';
import { MoneyStation } from '../stations/money';
import { SettingsStation } from '../stations/settings';
import { SchoolStationHost } from './schoolBoard';
import { StationWindow } from './StationWindow';
import { useStation } from './useStation';
import styles from './StationSwitcher.module.css';

function isReducedMotion(): boolean {
  if (document.documentElement.getAttribute('data-motion') === 'reduced') return true;
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** One short fade says that the station changed; nothing moves. */
const SWITCH_MS = 80;

const P6B_STATIONS: ReadonlySet<StationId> = new Set([
  'brief',
  'inbox',
  'school',
  'fitness',
  'money',
  'knowledge',
  'settings',
]);

/**
 * `covered` is true while Veta has the whole screen. The station then stays alive, so that a live camera or a chosen
 * task is still there afterwards, but it is not drawn, cannot be reached and is not read out.
 */
export function StationSwitcher({ covered = false }: { covered?: boolean }) {
  const { activeDomain, activeEngineTab } = useStation();
  const reducedMotion = isReducedMotion();

  const [current, setCurrent] = useState<StationId>(activeDomain);
  const [exiting, setExiting] = useState<StationId | null>(null);
  const [wasCovered, setWasCovered] = useState(covered);

  if (activeDomain !== current) {
    const prev = current;
    setCurrent(activeDomain);
    // A screen that was not on view has nothing to fade out.
    setExiting(reducedMotion || wasCovered ? null : prev);
  }
  if (covered !== wasCovered) setWasCovered(covered);

  const panelRefs = useRef<Partial<Record<StationId, HTMLElement | null>>>({});
  const exitTimerRef = useRef<number | null>(null);
  const exitAnimRef = useRef<Animation | null>(null);
  const enterAnimRef = useRef<Animation | null>(null);

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (exitAnimRef.current) {
      try {
        exitAnimRef.current.cancel();
      } catch {
        // Ignore
      }
      exitAnimRef.current = null;
    }
    if (enterAnimRef.current) {
      try {
        enterAnimRef.current.cancel();
      } catch {
        // Ignore
      }
      enterAnimRef.current = null;
    }

    if (isReducedMotion() || !exiting) return;

    const outgoingId = exiting;
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setExiting((prev) => (prev === outgoingId ? null : prev));
    }, SWITCH_MS);

    const outEl = panelRefs.current[outgoingId];
    if (outEl && typeof outEl.animate === 'function') {
      const anim = outEl.animate(
        [
          { opacity: 1 },
          { opacity: 0 },
        ],
        {
          duration: SWITCH_MS,
          easing: 'linear',
          fill: 'forwards',
        },
      );
      exitAnimRef.current = anim;
      anim.onfinish = () => {
        if (exitAnimRef.current === anim) {
          exitAnimRef.current = null;
        }
        setExiting((prev) => (prev === outgoingId ? null : prev));
      };
    }

    const inEl = panelRefs.current[current];
    if (inEl && typeof inEl.animate === 'function') {
      const anim = inEl.animate(
        [
          { opacity: 0 },
          { opacity: 1 },
        ],
        {
          duration: SWITCH_MS,
          easing: 'linear',
          fill: 'none',
        },
      );
      enterAnimRef.current = anim;
      anim.onfinish = () => {
        if (enterAnimRef.current === anim) {
          enterAnimRef.current = null;
        }
        inEl.classList.remove('is-entering');
      };
    }
  }, [current, exiting]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const renderStationContent = (station: StationId, isExiting: boolean) => {
    if (station === 'engine') return <EngineStation />;
    if (station === 'brief') return <BriefStation />;
    if (station === 'inbox') return <InboxStation />;
    if (station === 'life') return <LifeStation />;
    if (station === 'school') return <SchoolStationHost isExiting={isExiting} />;
    if (station === 'fitness') return <FitnessStation isExiting={isExiting} />;
    if (station === 'money') return <MoneyStation isExiting={isExiting} />;
    if (station === 'knowledge') return <KnowledgeStation isExiting={isExiting} />;
    return <SettingsStation isExiting={isExiting} />;
  };

  const renderPanel = (station: StationId, isExiting: boolean) => {
    const isEngine = station === 'engine';
    const panelId = isEngine ? `panel-${activeEngineTab}` : `panel-${station}`;
    const v4Panel = isEngine ? activeEngineTab : station;
    const labelledBy = isEngine ? `tab-btn-${activeEngineTab}` : `domain-btn-${station}`;
    const baseClasses = isEngine
      ? `v4-tab-panel ${styles.enginePanel}`
      : `v4-tab-panel veta-pillar-panel v4-scroll-panel ${styles.pillarPanel}`;
    const stateClasses = isExiting
      ? `is-exiting ${styles.panelExiting}`
      : `is-active ${exiting ? 'is-entering' : ''} ${styles.panelActive}`;

    return (
      <section
        key={`${station}-${isExiting ? 'exit' : 'active'}`}
        ref={(el) => {
          panelRefs.current[station] = el;
        }}
        id={panelId}
        className={`${baseClasses} ${stateClasses}`.trim()}
        data-v4-panel={v4Panel}
        data-veta-pillar={isEngine || station === 'settings' ? undefined : station}
        role="tabpanel"
        aria-labelledby={labelledBy}
        hidden={covered}
        aria-hidden={isExiting || covered ? 'true' : 'false'}
        inert={isExiting || covered ? true : undefined}
      >
        {P6B_STATIONS.has(station) ? (
          <div className={styles.host}>{renderStationContent(station, isExiting)}</div>
        ) : (
          <StationWindow
            station={station as SubTabStation}
            shellClassName={
              station === 'life' ? `${lifeStyles.lifeShell} life-shell` : undefined
            }
          >
            {renderStationContent(station, isExiting)}
          </StationWindow>
        )}
      </section>
    );
  };

  return (
    <>
      {exiting && exiting !== current && renderPanel(exiting, true)}
      {renderPanel(current, false)}
    </>
  );
}
