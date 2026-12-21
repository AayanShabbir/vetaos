import { useEffect, useRef, useState } from 'react';
import { type AppleStationId, type StationId } from '../data/shell';
import { EngineStation } from '../stations/engine';
import { FitnessStation } from '../stations/fitness';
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

const P6B_STATIONS: ReadonlySet<StationId> = new Set([
  'school',
  'fitness',
  'money',
  'knowledge',
  'settings',
]);

export function StationSwitcher() {
  const { activeDomain, activeEngineTab } = useStation();
  const reducedMotion = isReducedMotion();

  const [current, setCurrent] = useState<StationId>(activeDomain);
  const [exiting, setExiting] = useState<StationId | null>(null);

  if (activeDomain !== current) {
    const prev = current;
    setCurrent(activeDomain);
    setExiting(reducedMotion ? null : prev);
  }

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
    }, 160);

    const outEl = panelRefs.current[outgoingId];
    if (outEl && typeof outEl.animate === 'function') {
      const anim = outEl.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.97)' },
        ],
        {
          duration: 160,
          easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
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
          { opacity: 0, transform: 'scale(1.03)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        {
          duration: 260,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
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
        aria-hidden={isExiting ? 'true' : 'false'}
        inert={isExiting ? true : undefined}
      >
        {P6B_STATIONS.has(station) ? (
          <div className={styles.p6bHost}>{renderStationContent(station, isExiting)}</div>
        ) : (
          <StationWindow
            station={station as AppleStationId}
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
