import { useEffect, useMemo, useState } from 'react';
import { ActionButton } from '../actions/ActionButton';
import { registerActions, type NamedAction } from '../actions/namedActions';
import { useLedger } from '../ledger/ledgerStore';
import { EngineSidebar } from './EngineSidebar';
import { formatLedgerFooter } from './ledgerStatusLine';
import { SEARCH_KEY } from './searchKey';
import {
  ENGINE_TAB_LABELS,
  ENGINE_TAB_ORDER,
  STATIONS,
  type EngineTabId,
  type StationId,
} from '../data/shell';
import { useStation } from './useStation';
import { wayBack } from './veta/keys';
import { VETA_PLACE, VetaRailEntry } from './veta/VetaRailEntry';
import styles from './EngineChrome.module.css';

/** The time, once a second. It rests while the page is hidden, or while nothing on the screen needs it. */
export function useClock(on = true): Date {
  const [now, setNow] = useState(() => new Date());
  const [wasOn, setWasOn] = useState(on);
  if (wasOn !== on) {
    // Back after a rest: the old time must not be shown, not even for a second.
    setWasOn(on);
    setNow(new Date());
  }
  useEffect(() => {
    if (!on) return;
    let id: number | undefined;
    const tick = () => setNow(new Date());
    const start = () => {
      window.clearInterval(id);
      id = document.hidden ? undefined : window.setInterval(tick, 1000);
    };
    const onSight = () => {
      if (!document.hidden) tick();
      start();
    };
    start();
    document.addEventListener('visibilitychange', onSight);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onSight);
    };
  }, [on]);
  return now;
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

export function EngineTabIcon({ tab }: { tab: EngineTabId }) {
  if (tab === 'orbital') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 9h6v6H9zM3 3h4v4H3zM17 3h4v4h-4zM3 17h4v4H3zM17 17h4v4h-4zM7 7l2 2M17 7l-2 2M7 17l2-2M17 17l-2-2" />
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
  if (tab === 'stream') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 5h7M14 5h7M3 10h12M19 10h2M3 15h4M11 15h10M3 20h9M16 20h5" />
      </svg>
    );
  }
  if (tab === 'github') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 3h4v4H4zM4 17h4v4H4zM16 17h4v4h-4zM6 7v10M18 17V9l-4-4h-3M13 2l-3 3 3 3" />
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

const stationById = (id: string) => STATIONS.find((station) => station.id === id);
const tabById = (id: string) => ENGINE_TAB_ORDER.find((tab) => tab === id);

/** The frame's buttons by name, so Veta can press what a person can press. */
export type FrameActions = ReturnType<typeof useFrameActions>;

function useFrameActions() {
  const { activeDomain, onVeta, vetaScreen, previousStation, selectEngineTab, selectStation, leaveEngine, leaveVeta, toggleAthena, openCommandPalette } =
    useStation();
  const isEngine = activeDomain === 'engine' && !onVeta;
  const actions = useMemo(() => {
    const openTab: NamedAction = {
      name: 'engine.openTab',
      label: (id) => `Open ${ENGINE_TAB_LABELS[id as EngineTabId] ?? 'this tab'}`,
      blocked: (id) => (tabById(id) ? null : 'There is no such tab'),
      run: (id) => selectEngineTab(id as EngineTabId),
    };
    const openStation: NamedAction = {
      name: 'station.open',
      label: (id) => `Open ${stationById(id)?.label ?? 'this station'}`,
      blocked: (id) => (stationById(id) ? null : 'There is no such station'),
      run: (id) => selectStation(id as StationId),
    };
    const back: NamedAction = {
      name: 'shell.back',
      label: () => `Back to ${onVeta ? wayBack(vetaScreen) : (stationById(previousStation)?.label ?? 'Life')}`,
      run: onVeta ? leaveVeta : leaveEngine,
    };
    const veta: NamedAction = { name: 'veta.toggle', label: () => 'Open or close Veta', run: toggleAthena };
    const search: NamedAction = { name: 'shell.search', label: () => 'Search', run: openCommandPalette };
    return { openTab, openStation, back, veta, search };
  }, [leaveEngine, leaveVeta, onVeta, openCommandPalette, previousStation, selectEngineTab, selectStation, toggleAthena, vetaScreen]);

  useEffect(() => {
    const { openTab, openStation, ...always } = actions;
    return registerActions([isEngine ? openTab : openStation, ...Object.values(always)]);
  }, [actions, isEngine]);
  return actions;
}

export function EngineChrome() {
  const actions = useFrameActions();
  const {
    activeDomain,
    athenaOpen,
    onVeta,
  } = useStation();
  const isEngine = activeDomain === 'engine' && !onVeta;
  const stationMeta = onVeta ? VETA_PLACE : STATIONS.find((s) => s.id === activeDomain) ?? STATIONS[0]!;
  const activeTabLabel = stationMeta.label;

  // The Engine's sidebar has its own clock.
  const clock = useClock(!isEngine);
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();

  useEffect(() => {
    if (isEngine && ledgerReadStatus === 'idle') {
      void refreshLedger();
    }
  }, [isEngine, ledgerReadStatus, refreshLedger]);

  const menuClock = formatMenuClock(clock);
  const engineClock = clock.toLocaleTimeString('en-GB', { hour12: false });

  if (isEngine) {
    return <EngineSidebar actions={actions} />;
  }

  return (
    <>
      <div
        id="prism-dock-wrap"
        className={`prism-dock-wrap ${styles.prismDockWrap}`}
        data-hud="on"
        data-space="apple"
      >
        <nav
          id="prism-dock"
          className={`prism-dock ${styles.prismDock}`}
          role="navigation"
          aria-label="Stations"
        >
          {STATIONS.map((station) => {
            const active = !onVeta && activeDomain === station.id;
            return (
              <ActionButton
                key={station.id}
                id={`domain-btn-${station.id}`}
                className={`dock-tab ${active ? `is-active ${styles.dockTabActive}` : ''} ${styles.dockTab}`}
                data-veta-domain={station.id}
                data-testid={`dock-${station.id}`}
                data-label={station.label}
                aria-label={station.label}
                aria-current={active ? 'page' : 'false'}
                title={station.label}
                action={actions.openStation}
                arg={station.id}
              >
                <StationRailIcon id={station.id} />
                <span className="sr-only">{station.label}</span>
              </ActionButton>
            );
          })}
          <VetaRailEntry />
        </nav>
      </div>

      <footer
        id="engine-statusbar"
        className={`engine-statusbar ${styles.engineStatusbar}`}
        data-hud="on"
        data-space="apple"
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
        <span className={styles.footerStation}>
          <span id="veta-station-name" className={styles.footerLabel}>
            {stationMeta.label}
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
          <ActionButton
            id="btn-veta-ai-toggle"
            className={styles.footerBtn}
            aria-expanded={athenaOpen}
            aria-controls="veta-ai-drawer"
            aria-label="Veta"
            data-testid="menubar-athena"
            action={actions.veta}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M6 1.5 7.3 5 11 6.3 7.3 7.6 6 11.5 4.7 7.6 1 6.3 4.7 5 6 1.5ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
              />
            </svg>
          </ActionButton>
          <ActionButton
            id="command-palette-trigger"
            className={styles.footerBtn}
            aria-haspopup="dialog"
            aria-controls="command-palette"
            aria-label="Search"
            data-testid="menubar-search"
            action={actions.search}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" />
              <path d="m10.5 10.5 3.5 3.5" />
            </svg>
            <kbd className={styles.footerKey}>{SEARCH_KEY}</kbd>
          </ActionButton>
        </span>
        </div>
        <span id="v4-active-tab-name" className="sr-only">
          {activeTabLabel}
        </span>
      </footer>
    </>
  );
}
