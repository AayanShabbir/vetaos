import { useEffect, useMemo, useState } from 'react';
import { resolveStationReadState, type StationReadState } from '../../../components/StationReadout';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { HARNESS_TOTAL_COUNT, harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import styles from './EngineFleetView.module.css';
import { G09FleetRoster } from './G09FleetRoster';
import { FleetCardsGrid } from './parts/FleetCardsGrid';
import { FleetHistoryCharts } from './parts/FleetHistoryCharts';
import { FleetInspector } from './parts/FleetInspector';
import { FleetPostureStrip } from './parts/FleetPostureStrip';
import { FleetRoster } from './parts/FleetRoster';
import { FleetTable } from './parts/FleetTable';

function BaselineFleetView({ onShowReadOnly }: { onShowReadOnly: () => void }) {
  const map = useEngineMap();
  const { liveHarnessNames } = useEngine();

  const allHarnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, map.overrides)),
    [map.overrides, liveHarnessNames],
  );

  const filteredHarnesses = useMemo(
    () =>
      allHarnesses.filter((h) => {
        if (map.fleetFilter === 'mapped') return h.mapped;
        if (map.fleetFilter === 'local') return !h.mapped && h.cluster !== 'unavailable';
        if (map.fleetFilter === 'brand') return Boolean(h.brandSvg);
        return true;
      }),
    [allHarnesses, map.fleetFilter],
  );

  useEffect(() => {
    if (
      filteredHarnesses.length > 0 &&
      !filteredHarnesses.some((h) => h.id === map.selectedHarnessId)
    ) {
      map.selectHarness(filteredHarnesses[0]!.id);
    }
  }, [filteredHarnesses, map]);

  const isCards = map.fleetView === 'cards';

  return (
    <div
      className={`v4-fleet-layout ${styles.fleetLayout}`}
      data-fleet-view={map.fleetView}
    >
      <FleetRoster
        harnesses={filteredHarnesses}
        selectedHarnessId={map.selectedHarnessId}
        fleetFilter={map.fleetFilter}
        onFilterChange={map.setFleetFilter}
        onSelectHarness={map.selectHarness}
      />

      <div className={`fleet-center v4-liquid-glass hv-glass-island ${styles.fleetCenter} ${styles.glassIsland}`}>
        <header className={`v4-tab-masthead ${styles.masthead}`}>
          <div className={styles.mastCopy}>
            <h1 className={styles.mastTitle}>Agent fleet</h1>
            <p className={styles.mastSubtitle}>{HARNESS_TOTAL_COUNT} harnesses · control plane &amp; verification</p>
          </div>
          <div className={styles.mastMeta}>
            <button
              type="button"
              className={`obs-btn obs-btn-pill obs-btn-ghost ${styles.pillBtn}`}
              data-testid="fleet-view-readonly"
              onClick={onShowReadOnly}
            >
              Read-only roster
            </button>
            <div className={styles.modeSwitchGroup} role="group" aria-label="Fleet layout view">
              <button
                id="btn-fleet-view-table"
                className={`obs-btn obs-btn-pill ${styles.pillBtn} ${!isCards ? `is-active ${styles.isActive}` : ''}`}
                type="button"
                data-fleet-view="table"
                data-testid="fleet-view-table"
                aria-pressed={!isCards}
                onClick={() => map.setFleetView('table')}
              >
                Table
              </button>
              <button
                id="btn-fleet-view-cards"
                className={`obs-btn obs-btn-pill ${styles.pillBtn} ${isCards ? `is-active ${styles.isActive}` : ''}`}
                type="button"
                data-fleet-view="cards"
                data-testid="fleet-view-cards"
                aria-pressed={isCards}
                onClick={() => map.setFleetView('cards')}
              >
                Cards
              </button>
            </div>
            <span className={`v4-badge is-blue ${styles.badge} ${styles.badgeBlue}`}>
              {HARNESS_TOTAL_COUNT} Harnesses · Control Plane
            </span>
          </div>
        </header>

        <FleetPostureStrip allHarnesses={allHarnesses} />

        <FleetTable
          harnesses={filteredHarnesses}
          selectedHarnessId={map.selectedHarnessId}
          hidden={isCards}
          onSelectHarness={map.selectHarness}
        />

        <FleetHistoryCharts
          allHarnesses={allHarnesses}
          selectedHarnessId={map.selectedHarnessId}
          hidden={isCards}
        />

        <FleetCardsGrid
          harnesses={filteredHarnesses}
          selectedHarnessId={map.selectedHarnessId}
          simState={map.fleetSimState}
          hidden={!isCards}
          onSimStateChange={map.setFleetSimState}
          onSelectHarness={map.selectHarness}
        />
      </div>

      <FleetInspector />
    </div>
  );
}

export function EngineFleetView({ readState }: { readState?: StationReadState } = {}) {
  const map = useEngineMap();
  // readState prop is the source state; URL ?readState is a test scenario seam only, not authorization.
  const resolved = resolveStationReadState(readState, 'local');
  const canUseControl = resolved === 'local';
  // One-shot intent restores the selected-harness control inspector for Overview/Map handoffs.
  const [view, setView] = useState<'read-only' | 'baseline'>(() =>
    map.fleetControlRequested ? 'baseline' : 'read-only',
  );

  useEffect(() => {
    if (map.fleetControlRequested) map.consumeFleetControl();
  }, [map]);

  if (view === 'baseline' && canUseControl) {
    return (
      <BaselineFleetView
        onShowReadOnly={() => {
          setView('read-only');
        }}
      />
    );
  }
  return (
    <G09FleetRoster
      readState={resolved}
      onShowBaseline={() => {
        if (canUseControl) setView('baseline');
      }}
    />
  );
}
