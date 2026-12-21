import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ENGINE_STATUSBAR_METRICS } from '../data/engine';
import { LEDGER_UNAVAILABLE_LABEL, type LedgerReadResult } from '../ledger/ledgerContract';
import { useLedger, type LedgerReadStatus } from '../ledger/ledgerStore';
import {
  ENGINE_TAB_LABELS,
  ENGINE_TAB_ORDER,
  STATIONS,
  type EngineTabId,
  type StationId,
} from '../data/shell';
import { useStation } from './useStation';
import styles from './EngineChrome.module.css';

function formatEngineClock(now: Date): string {
  return now.toLocaleTimeString('en-GB', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatMenuClock(now: Date) {
  return {
    iso: now.toISOString(),
    date: now.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    time: now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

function formatLedgerStamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

function formatLedgerAge(now: Date, iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const diffSec = Math.max(0, Math.floor((now.getTime() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

function formatLedgerFooter(
  status: LedgerReadStatus,
  result: LedgerReadResult | null,
  now: Date,
): string {
  if (
    (status === 'live' || status === 'cached') &&
    result &&
    (result.state === 'live' || result.state === 'cached')
  ) {
    const active = result.runs.filter((run) => run.state === 'running').length;
    const queued = result.runs.filter((run) => run.state === 'queued').length;
    const prefix = status === 'cached' ? 'Cached' : 'Live';
    const activeLabel = active === 1 ? '1 active run' : `${active} active runs`;
    return `${prefix} · ${activeLabel} · Queue ${queued} · as of ${formatLedgerStamp(
      result.fetched_at,
    )} · ${formatLedgerAge(now, result.fetched_at)}`;
  }
  if (status === 'loading') return 'Checking · Engine ledger';
  if (status === 'idle') return 'Unprobed · Engine ledger';
  if (status === 'denied') return 'Access denied';
  return LEDGER_UNAVAILABLE_LABEL;
}

function EngineTabIcon({ tab }: { tab: EngineTabId }) {
  if (tab === 'orbital') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c4 4 4 14 0 18M12 3c-4 4-4 14 0 18" />
      </svg>
    );
  }
  if (tab === 'pipelines') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="5" cy="5" r="2" />
        <circle cx="19" cy="5" r="2" />
        <circle cx="12" cy="19" r="2" />
        <path d="M5 7v3h14V7M12 10v7" />
      </svg>
    );
  }
  if (tab === 'fleet') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="7" r="3" />
        <circle cx="5" cy="9" r="2" />
        <circle cx="19" cy="9" r="2" />
        <path d="M7 20v-2a5 5 0 0 1 10 0v2zM2 19v-2a3 3 0 0 1 3-3M22 19v-2a3 3 0 0 0-3-3" />
      </svg>
    );
  }
  if (tab === 'plan') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5" />
      </svg>
    );
  }
  if (tab === 'overview') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20V11h4v9M10 20V4h4v16M16 20v-6h4v6M3 20h18" />
      </svg>
    );
  }
  if (tab === 'approval') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5" />
        <path d="M15 3v4h4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </svg>
  );
}

function StationRailIcon({ id }: { id: StationId }) {
  if (id === 'life') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 11 L12 4 L20 11 V20 H4 Z M9 20 V14 H15 V20" />
      </svg>
    );
  }
  if (id === 'school') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 10 L12 5 L21 10 L12 15 Z M7 12.5 V17 C7 18.5 17 18.5 17 17 V12.5" />
      </svg>
    );
  }
  if (id === 'fitness') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    );
  }
  if (id === 'money') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 17 L9 12 L13 15 L20 7 M16 7 H20 V11" />
      </svg>
    );
  }
  if (id === 'knowledge') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 6 H12 V19 H5 Z M12 6 H19 V19 H12 Z" />
      </svg>
    );
  }
  if (id === 'engine') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-24 12 12)" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6l1.4 1.4 M17 17l1.4 1.4 M18.4 5.6 17 7 M7 17l-1.4 1.4" />
    </svg>
  );
}

export function EngineChrome() {
  const {
    activeDomain,
    activeEngineTab,
    athenaOpen,
    previousStation,
    selectEngineTab,
    selectStation,
    leaveEngine,
    toggleAthena,
    openCommandPalette,
  } = useStation();
  const isEngine = activeDomain === 'engine';
  const prevLabel = STATIONS.find((s) => s.id === previousStation)?.label ?? 'Life';
  const stationMeta = STATIONS.find((s) => s.id === activeDomain) ?? STATIONS[0]!;
  const activeTabLabel = isEngine ? ENGINE_TAB_LABELS[activeEngineTab] : stationMeta.label;

  const [clock, setClock] = useState(() => new Date());
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isEngine && ledgerReadStatus === 'idle') {
      void refreshLedger();
    }
  }, [isEngine, ledgerReadStatus, refreshLedger]);

  const menuClock = formatMenuClock(clock);
  const engineClock = formatEngineClock(clock);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % ENGINE_TAB_ORDER.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + ENGINE_TAB_ORDER.length) % ENGINE_TAB_ORDER.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = ENGINE_TAB_ORDER.length - 1;
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const currentTab = ENGINE_TAB_ORDER[idx];
      if (currentTab) selectEngineTab(currentTab);
      return;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = ENGINE_TAB_ORDER[nextIdx];
      if (targetTab) selectEngineTab(targetTab);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <>
      <button
        id="engine-back"
        className={`chamfer ch-sm ${styles.engineBack}`}
        type="button"
        data-shell-chrome="engine"
        data-hud="on"
        data-planet={activeDomain === 'life' ? 'earth' : undefined}
        data-space={isEngine ? 'engine' : 'apple'}
        data-testid="engine-back"
        aria-label={`Back to ${prevLabel}`}
        onClick={leaveEngine}
      >
        <svg
          className={`engine-back-arrow ${styles.engineBackArrow}`}
          width="12"
          height="12"
          viewBox="0 0 12 12"
          aria-hidden="true"
        >
          <path
            d="M7.5 2.5 L3.5 6 L7.5 9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span id="engine-back-label" className={styles.engineBackLabel}>
          {prevLabel}
        </span>
        <kbd className={`engine-back-esc ${styles.engineBackEsc}`}>Esc</kbd>
      </button>

      <div
        id="prism-dock-wrap"
        className={`prism-dock-wrap ${styles.prismDockWrap}`}
        data-hud="on"
        data-planet={activeDomain === 'life' ? 'earth' : undefined}
        data-space={isEngine ? 'engine' : 'apple'}
      >
        {isEngine ? (
          <nav
            id="prism-dock"
            className={`prism-dock v4-liquid-glass ${styles.prismDock}`}
            role="tablist"
            aria-label="VetaOS Engine Sectors"
            aria-orientation="vertical"
          >
            {ENGINE_TAB_ORDER.map((tab, idx) => {
              const active = activeEngineTab === tab;
              const label = ENGINE_TAB_LABELS[tab];
              return (
                <button
                  key={tab}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`tab-btn-${tab}`}
                  className={`dock-tab ${active ? `is-active ${styles.dockTabActive}` : ''} ${styles.dockTab}`}
                  type="button"
                  role="tab"
                  data-v4-tab={tab}
                  data-tab={tab}
                  data-testid={`engine-tab-${tab}`}
                  aria-controls={`panel-${tab}`}
                  aria-selected={active}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                  title={label}
                  tabIndex={active ? 0 : -1}
                  onClick={() => selectEngineTab(tab)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  <EngineTabIcon tab={tab} />
                  <span className="sr-only">{label}</span>
                </button>
              );
            })}
          </nav>
        ) : (
          <nav
            id="prism-dock"
            className={`prism-dock v4-liquid-glass ${styles.prismDock}`}
            role="navigation"
            aria-label="Stations"
          >
            {STATIONS.map((station) => {
              const active = activeDomain === station.id;
              return (
                <button
                  key={station.id}
                  id={`domain-btn-${station.id}`}
                  className={`dock-tab ${active ? `is-active ${styles.dockTabActive}` : ''} ${styles.dockTab}`}
                  type="button"
                  data-veta-domain={station.id}
                  data-testid={`dock-${station.id}`}
                  data-label={station.label}
                  aria-label={station.label}
                  aria-current={active ? 'page' : 'false'}
                  title={station.label}
                  onClick={() => selectStation(station.id)}
                >
                  <StationRailIcon id={station.id} />
                  <span className="sr-only">{station.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <footer
        id="engine-statusbar"
        className={`engine-statusbar v4-liquid-glass ${styles.engineStatusbar}`}
        data-hud="on"
        data-planet={activeDomain === 'life' ? 'earth' : undefined}
        data-space={isEngine ? 'engine' : 'apple'}
        role="contentinfo"
        aria-label="Engine status"
      >
        <div className={styles.statusZone}>
          <span className={styles.zoneLabel}>Ledger</span>
          <span id="status-ledger" data-testid="status-ledger" data-ledger-state={ledgerReadStatus}>
            {formatLedgerFooter(ledgerReadStatus, ledgerResult, clock)}
          </span>
        </div>
        <div className={styles.statusZone}>
          <span className={styles.zoneLabel}>Operations</span>
        <span>
          {ENGINE_STATUSBAR_METRICS.rigName}{' '}
          <i className={`status-dot is-green ${styles.statusDot} ${styles.connectionDot}`} aria-hidden="true">
            ●
          </i>
        </span>
        <span id="status-harnesses">
          Harnesses {ENGINE_STATUSBAR_METRICS.totalHarnesses} ·{' '}
          {ENGINE_STATUSBAR_METRICS.mappedHarnesses} mapped
        </span>
        <span className={styles.footerStation}>
          <span id="veta-station-name" className={styles.footerLabel}>
            {stationMeta.label}
          </span>
          <span id="veta-status" className={styles.statusDot} title="Ready" aria-label="Ready">
            ●
          </span>
        </span>
        </div>
        <div className={`${styles.statusZone} ${styles.statusZoneRight}`}>
          <span className={styles.zoneLabel}>Local</span>
          <span className={styles.footerClock}>
            <time id="veta-date" dateTime={menuClock.iso}>
              {menuClock.date}
            </time>
            <time id="engine-status-clock" className="tabular-nums" aria-label="Local time" dateTime={menuClock.iso}>
              {engineClock}
            </time>
          </span>
        <span className={styles.footerActions}>
          <button
            id="btn-veta-ai-toggle"
            className={styles.footerBtn}
            type="button"
            aria-expanded={athenaOpen}
            aria-controls="veta-ai-drawer"
            aria-label="Veta"
            data-testid="menubar-athena"
            onClick={toggleAthena}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M6 1.5 7.3 5 11 6.3 7.3 7.6 6 11.5 4.7 7.6 1 6.3 4.7 5 6 1.5ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            id="command-palette-trigger"
            className={styles.footerBtn}
            type="button"
            aria-haspopup="dialog"
            aria-controls="command-palette"
            aria-label="Search"
            data-testid="menubar-search"
            onClick={openCommandPalette}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" />
              <path d="m10.5 10.5 3.5 3.5" />
            </svg>
          </button>
        </span>
        </div>
        <span id="v4-active-tab-name" className="sr-only">
          {activeTabLabel}
        </span>
      </footer>
    </>
  );
}
