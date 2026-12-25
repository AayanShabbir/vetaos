import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ActionButton } from '../actions/ActionButton';
import { pressAction, registerActions, type NamedAction } from '../actions/namedActions';
import { ENGINE_TAB_LABELS, STATIONS, type EngineTabId } from '../data/shell';
import { EngineTabIcon, type FrameActions } from './EngineChrome';
import styles from './EngineSidebar.module.css';
import { useStation } from './useStation';

export const SIDEBAR_GROUPS: ReadonlyArray<{ label: string; tabs: readonly EngineTabId[] }> = [
  { label: 'Work', tabs: ['overview', 'plan', 'pipelines', 'approval', 'stream', 'github'] },
  { label: 'Machines', tabs: ['orbital', 'fleet', 'system'] },
];
const FLAT_TABS = SIDEBAR_GROUPS.flatMap((group) => group.tabs);
const SIDE_KEY = 'veta.engine.sidebar';

function readNarrow(): boolean {
  const stored = window.localStorage?.getItem(SIDE_KEY);
  return stored ? stored === 'narrow' : window.innerWidth < 1280;
}

export function EngineSidebar({ actions }: { actions: FrameActions }) {
  const { activeEngineTab, athenaOpen, previousStation } = useStation();
  const [narrow, setNarrow] = useState(readNarrow);
  const [clock, setClock] = useState(() => new Date());
  const tabRefs = useRef(new Map<EngineTabId, HTMLButtonElement>());
  const prevLabel = STATIONS.find((s) => s.id === previousStation)?.label ?? 'Life';

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.engineSide = narrow ? 'narrow' : 'wide';
    return () => {
      delete document.documentElement.dataset.engineSide;
    };
  }, [narrow]);

  const toggle: NamedAction = useMemo(
    () => ({
      name: 'shell.sidebar',
      label: () => 'Narrow or widen the sidebar',
      run: () =>
        setNarrow((was) => {
          window.localStorage?.setItem(SIDE_KEY, was ? 'wide' : 'narrow');
          return !was;
        }),
    }),
    [],
  );

  useEffect(() => registerActions([toggle]), [toggle]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: EngineTabId) => {
    const at = FLAT_TABS.indexOf(tab);
    const count = FLAT_TABS.length;
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? FLAT_TABS[(at + 1) % count]
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? FLAT_TABS[(at - 1 + count) % count]
          : event.key === 'Home'
            ? FLAT_TABS[0]
            : event.key === 'End'
              ? FLAT_TABS[count - 1]
              : event.key === 'Enter' || event.key === ' '
                ? tab
                : undefined;
    if (!next) return;
    event.preventDefault();
    pressAction(actions.openTab.name, next);
    tabRefs.current.get(next)?.focus();
  };

  return (
    <div id="prism-dock-wrap" className={styles.side} data-hud="on" data-space="engine">
      <ActionButton
        id="engine-back"
        className={styles.item}
        data-testid="engine-back"
        aria-label={`Back to ${prevLabel}`}
        action={actions.back}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 6 9 12l6 6" />
        </svg>
        <span id="engine-back-label" className={styles.label}>
          {prevLabel}
        </span>
        <kbd className={`engine-back-esc ${styles.kbd}`}>Esc</kbd>
      </ActionButton>

      <nav
        id="prism-dock"
        className={styles.nav}
        role="tablist"
        aria-label="VetaOS Engine Sectors"
        aria-orientation="vertical"
      >
        {SIDEBAR_GROUPS.map((group) => (
          <div key={group.label} role="presentation" className={styles.group}>
            <span className={styles.groupLabel} aria-hidden="true">
              {group.label}
            </span>
            {group.tabs.map((tab) => {
              const active = activeEngineTab === tab;
              const label = ENGINE_TAB_LABELS[tab];
              return (
                <ActionButton
                  key={tab}
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab, el);
                    else tabRefs.current.delete(tab);
                  }}
                  id={`tab-btn-${tab}`}
                  className={`dock-tab ${styles.item} ${active ? `is-active ${styles.on}` : ''}`}
                  role="tab"
                  data-v4-tab={tab}
                  data-tab={tab}
                  data-testid={`engine-tab-${tab}`}
                  aria-controls={`panel-${tab}`}
                  aria-selected={active}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                  title={narrow ? label : undefined}
                  tabIndex={active ? 0 : -1}
                  action={actions.openTab}
                  arg={tab}
                  onKeyDown={(e) => onKeyDown(e, tab)}
                >
                  <EngineTabIcon tab={tab} />
                  <span className={styles.label}>{tab === 'approval' ? 'Approval' : label}</span>
                </ActionButton>
              );
            })}
          </div>
        ))}
      </nav>

      <div className={styles.foot}>
        <ActionButton
          id="command-palette-trigger"
          className={styles.item}
          aria-haspopup="dialog"
          aria-controls="command-palette"
          aria-label="Search"
          data-testid="menubar-search"
          action={actions.search}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6" />
            <path d="m16 16 4 4" />
          </svg>
          <span className={styles.label}>Search</span>
        </ActionButton>
        <ActionButton
          id="btn-veta-ai-toggle"
          className={styles.item}
          aria-expanded={athenaOpen}
          aria-controls="veta-ai-drawer"
          aria-label="Veta"
          data-testid="menubar-athena"
          action={actions.veta}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 4 12 9l5 2-5 2-2 5-2-5-5-2 5-2zM18 15l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
          </svg>
          <span className={styles.label}>Veta</span>
        </ActionButton>
        <ActionButton
          className={styles.item}
          aria-pressed={narrow}
          aria-label={narrow ? 'Widen the sidebar' : 'Narrow the sidebar'}
          data-testid="sidebar-toggle"
          action={toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={narrow ? 'M9 6l6 6-6 6' : 'M15 6 9 12l6 6'} />
            <path d="M4 4v16" />
          </svg>
          <span className={styles.label}>Collapse</span>
        </ActionButton>
        <time
          id="engine-status-clock"
          className={styles.clock}
          aria-label="Local time"
          dateTime={clock.toISOString()}
        >
          {clock.toLocaleTimeString('en-GB', { hour12: false })}
        </time>
        <span id="veta-station-name" className="sr-only">
          Engine
        </span>
        <span id="v4-active-tab-name" className="sr-only">
          {ENGINE_TAB_LABELS[activeEngineTab]}
        </span>
      </div>
    </div>
  );
}
