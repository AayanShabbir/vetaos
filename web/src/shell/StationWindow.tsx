import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import chamferStyles from '../components/chamfer.module.css';
import {
  STATION_WINDOW_TABS,
  type AppleStationId,
  type StationId,
  type SubTabStation,
  type WindowTabStation,
} from '../data/shell';
import { useStation } from './useStation';
import styles from './StationWindow.module.css';

function isWindowTabStation(id: AppleStationId): id is WindowTabStation {
  return id === 'life' || id === 'school' || id === 'fitness' || id === 'money';
}

export interface StationWindowProps {
  station: AppleStationId;
  shellClassName?: string;
  children?: ReactNode;
}

export function StationWindow({ station, shellClassName, children }: StationWindowProps) {
  const { activeEngineTab, activeSubTabs, selectSubTab } = useStation();
  const activeSubTab = activeSubTabs[station as SubTabStation];
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicatorMeasured, setIndicatorMeasured] = useState(false);

  const tabConfig = isWindowTabStation(station) ? STATION_WINDOW_TABS[station] : null;

  useLayoutEffect(() => {
    if (!tabConfig) return;
    const activeIdx = tabConfig.tabs.findIndex((t) => t.id === activeSubTab);
    const btn = tabRefs.current[activeIdx >= 0 ? activeIdx : 0];
    const ind = indicatorRef.current;
    if (!btn || !ind) return;

    const w = btn.offsetWidth;
    const h = btn.offsetHeight;
    const x = btn.offsetLeft;
    const y = btn.offsetTop;

    if (w > 0 && h > 0) {
      ind.style.width = `${w}px`;
      ind.style.height = `${h}px`;
      ind.style.transform = `translate(${x}px, ${y}px)`;
      setIndicatorMeasured(true);
    }
  }, [tabConfig, activeSubTab]);

  // Planet stations (Life, School, Fitness, Money, Knowledge, Settings) draw their own tabs in the list header, so the top tablist is off.
  const isPlanet =
    station === 'life' ||
    station === 'school' ||
    station === 'fitness' ||
    station === 'money' ||
    station === 'knowledge' ||
    station === 'settings';
  const isHud = isPlanet;
  const planet =
    station === 'life'
      ? 'earth'
      : station === 'school'
        ? 'mars'
        : station === 'fitness'
          ? 'venus'
          : station === 'money'
            ? 'jupiter'
            : station === 'knowledge'
              ? 'saturn'
              : station === 'settings'
                ? 'mercury'
                : undefined;
  const showTabs = Boolean(tabConfig) && !isPlanet;
  const isMap = (station as StationId) === 'engine' && activeEngineTab === 'orbital';

  return (
    <div
      className={`veta-station-window liquid-glass ${styles.vetaStationWindow} ${
        isHud ? `${chamferStyles.chamfer} ${chamferStyles.chXl} ${styles.lifeFrame}` : ''
      }`.trim()}
      data-hud={isHud ? 'on' : undefined}
      data-planet={planet}
      data-station={isPlanet ? station : isMap ? 'engine-map' : undefined}
    >
      {showTabs && tabConfig && (
        <div
          className={`veta-station-tabs liquid-glass motion-segmented ${styles.vetaStationTabs} ${
            isHud ? `${chamferStyles.chamfer} ${chamferStyles.chSm}` : ''
          }`.trim()}
          role="tablist"
          aria-label={tabConfig.ariaLabel}
        >
          <span
            ref={indicatorRef}
            className={`motion-indicator ${styles.motionIndicator} ${
              isHud ? chamferStyles.chamfer : ''
            }`.trim()}
            style={isHud ? ({ '--cut': '4px' } as CSSProperties) : undefined}
            aria-hidden="true"
          />
          {tabConfig.tabs.map((tab, idx) => {
            const isSelected = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                className={`veta-station-tab ${styles.vetaStationTab} ${
                  !indicatorMeasured ? styles.vetaStationTabFallbackActive : ''
                }`}
                data-testid={`${station}-tab-${tab.id}`}
                aria-selected={isSelected}
                onClick={() => selectSubTab(station, tab.id)}
              >
                <span
                  data-testid={`menubar-word-${tab.id}`}
                  aria-pressed={isSelected ? 'true' : 'false'}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div
        className={`veta-pillar-shell ${styles.vetaPillarShell} ${shellClassName ?? ''}`.trim()}
        data-pane={activeSubTab}
      >
        {children}
      </div>
    </div>
  );
}
