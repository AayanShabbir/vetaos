import type { KeyboardEvent } from 'react';
import { HarnessOrb } from '../../../../components/HarnessOrb';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import {
  matchesCluster,
  resolveHarness,
  useEngineMap,
  type ClusterFilter,
} from '../../../../data/engineMapStore';
import {
  HARNESS_MAPPED_COUNT,
  HARNESS_PROVENANCE,
  HARNESS_UNMAPPED_COUNT,
  harnessRecords,
} from '../../../../data/engineProvenance';
import { useEngine } from '../../../../data/engineStore';
import { useStation } from '../../../../shell/useStation';
import styles from '../EngineMapView.module.css';

const FILTERS: { id: ClusterFilter; label: string }[] = [
  { id: 'all', label: `All · ${HARNESS_PROVENANCE.length}` },
  { id: 'mapped', label: `Mapped · ${HARNESS_PROVENANCE.filter((h) => h.mapped).length}` },
  { id: 'local', label: `Local · ${HARNESS_PROVENANCE.filter((h) => h.cluster === 'local').length}` },
];

function specFor(id: string) {
  return HARNESS_SPECS.find((item) => item.id === id);
}

function statusClass(status: string): string {
  if (status === 'working') return styles.isWorking ?? '';
  if (status === 'offline') return styles.isOffline ?? '';
  if (status === 'idle' || status === 'attention') return styles.isIdle ?? '';
  return '';
}

export function HarnessDock() {
  const map = useEngineMap();
  const { openEngineWorkspace } = useStation();
  const query = map.harnessSearch.trim().toLowerCase();
  const { liveHarnessNames } = useEngine();
  const rows = harnessRecords(liveHarnessNames).filter((item) => {
    const harness = resolveHarness(item.id, map.overrides);
    if (!matchesCluster(harness, map.clusterFilter)) return false;
    if (!query) return true;
    return (
      harness.name.toLowerCase().includes(query) ||
      harness.role.toLowerCase().includes(query) ||
      harness.shortRole.toLowerCase().includes(query) ||
      harness.location.toLowerCase().includes(query) ||
      harness.locationChip.toLowerCase().includes(query) ||
      harness.gateState.toLowerCase().includes(query)
    );
  });

  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#harness-dock-list .harness-row-btn'),
    );
    const idx = buttons.findIndex((button) => button.dataset.harnessId === id);
    if (idx < 0) return;
    const focusAt = (next: number) => {
      const button = buttons[next];
      button?.focus();
      const nextId = button?.dataset.harnessId;
      if (nextId) map.selectHarness(nextId);
    };
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt((idx + 1) % buttons.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt((idx - 1 + buttons.length) % buttons.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAt(buttons.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      map.selectHarness(id);
    }
  };

  return (
    <aside
      id="harness-dock"
      className={`harness-dock ${styles.harnessDock} ${styles.glass} ${styles.island}`}
      data-collapsed={map.dockCollapsed ? 'true' : 'false'}
      aria-label="Agent harnesses roster"
    >
      <header className={styles.panelHeader}>
        <div className={styles.headingGroup}>
          <h2 className={styles.panelTitle}>
            Harnesses · <span id="dock-count">{rows.length}</span>
          </h2>
          <p className={styles.panelMeta}>{`${HARNESS_MAPPED_COUNT} mapped · ${HARNESS_UNMAPPED_COUNT} unmapped`}</p>
        </div>
        <button
          id="btn-toggle-dock"
          className={`${styles.ghostBtn} ${styles.toggleBtn} ${styles.toggleDock}`}
          type="button"
          aria-expanded={!map.dockCollapsed}
          aria-controls="harness-dock-body"
          aria-label={map.dockCollapsed ? 'Expand harness roster' : 'Collapse harness roster'}
          title={map.dockCollapsed ? 'Expand roster' : 'Collapse roster'}
          onClick={map.toggleDock}
        >
          {map.dockCollapsed ? 'Show' : 'Hide'}
        </button>
      </header>
      <div className={styles.workspaceEntryRow}>
        <button
          id="btn-earth-open-workspace"
          type="button"
          className={styles.workspaceEntryBtn}
          data-testid="earth-open-workspace"
          aria-label="Open Engine workspace"
          onClick={() => openEngineWorkspace('[data-testid="earth-open-workspace"]')}
        >
          <span>Engine workspace</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      <div id="harness-dock-body" className={styles.panelBody}>
        <div id="orbital-cluster-filters" className={styles.clusterFilters} role="group" aria-label="Filter harness cluster">
          {FILTERS.map((filter) => (
            <button
              key={filter.id}
              className={`${styles.pillBtn} ${map.clusterFilter === filter.id ? styles.isActive : ''}`}
              type="button"
              data-orbital-cluster={filter.id}
              aria-pressed={map.clusterFilter === filter.id}
              onClick={() => map.setClusterFilter(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className={styles.searchWrap}>
          <label className="sr-only" htmlFor="harness-search">
            Filter harnesses
          </label>
          <div className={styles.searchField}>
            <svg className={styles.searchIcon} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M10.7 10.7L14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              id="harness-search"
              className={styles.searchInput}
              type="search"
              placeholder="Filter harnesses or cities…"
              autoComplete="off"
              value={map.harnessSearch}
              onChange={(event) => map.setHarnessSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                if (map.harnessSearch) {
                  event.preventDefault();
                  map.clearSearch();
                } else {
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
        </div>
        <div className={styles.scrollArea} id="dock-scroll-area">
          <ul id="harness-dock-list" className={styles.harnessList} role="listbox" aria-label="Configured and unmapped harnesses">
            {rows.filter((item) => resolveHarness(item.id, map.overrides).cluster !== 'unavailable').map((item) => {
              const harness = resolveHarness(item.id, map.overrides);
              const spec = specFor(harness.id);
              const selected = harness.id === map.selectedHarnessId;
              return (
                <li key={harness.id} className={styles.harnessItem} role="presentation">
                  <button
                    type="button"
                    className={`harness-row-btn ${styles.rowBtn}`}
                    role="option"
                    data-testid={`harness-row-${harness.id}`}
                    data-harness-id={harness.id}
                    data-harness={harness.id}
                    data-role={harness.roleClass}
                    aria-selected={selected ? 'true' : 'false'}
                    onClick={() => map.selectHarness(harness.id)}
                    onKeyDown={(event) => onRowKey(event, harness.id)}
                  >
                    {spec ? <HarnessOrb harness={spec} status={harness.holoStatus} size={32} /> : null}
                    <span className={styles.rowContent}>
                      <span className={styles.rowTop}>
                        <span className={styles.rowName}>{harness.name}</span>
                        <span
                          className={`${styles.statusGlyph} ${statusClass(harness.holoStatus)}`}
                          title={`${harness.name}: ${harness.holoLabel}`}
                          aria-label={harness.holoLabel}
                        >
                          {`● ${harness.sampleLatency}`}
                        </span>
                      </span>
                      <span className={styles.rowRole}>{`${harness.shortRole} · ${harness.locationChip}`}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.some((item) => resolveHarness(item.id, map.overrides).cluster === 'unavailable') ? (
            <ul id="harness-dock-unavailable" className={styles.harnessList} aria-label="Unavailable harnesses">
              {rows
                .map((item) => resolveHarness(item.id, map.overrides))
                .filter((harness) => harness.cluster === 'unavailable')
                .map((harness) => (
                  <li key={harness.id} className={styles.harnessItem} data-harness-id={harness.id} aria-disabled="true">
                    <span className={styles.rowName}>{harness.name}</span>
                  </li>
                ))}
            </ul>
          ) : null}
          <div id="dock-empty" className={styles.empty} hidden={rows.length > 0}>
            <p>No harness matches that filter.</p>
            <button id="dock-clear-filter" className={styles.ghostBtn} type="button" onClick={map.clearSearch}>
              Clear filter
            </button>
          </div>
        </div>
        <div className={styles.scrollFade} id="dock-scroll-fade" aria-hidden="true" hidden />
      </div>
    </aside>
  );
}
