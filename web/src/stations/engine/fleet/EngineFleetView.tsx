import { useEffect, useMemo, useState } from 'react';
import { resolveStationReadState, type StationReadState } from '../../../components/StationReadout';
import { Btn, Panel } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { HARNESS_TOTAL_COUNT, harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { HARNESS_SAMPLE } from '../overview/overviewSample';
import styles from './EngineFleetView.module.css';
import { G09FleetRoster } from './G09FleetRoster';
import { FleetHistoryCharts } from './parts/FleetHistoryCharts';
import { FleetInspector } from './parts/FleetInspector';
import { FleetOrbit } from './parts/FleetOrbit';
import { FleetPostureStrip } from './parts/FleetPostureStrip';
import { FleetTable } from './parts/FleetTable';

const PROVENANCE = {
  local: 'Example data · Not live / Not probed',
  denied: 'Denied · simulated example',
  empty: 'Empty · simulated example',
  unavailable: 'Unavailable · no read transport',
} as const;

export function EngineFleetView({ readState }: { readState?: StationReadState } = {}) {
  const map = useEngineMap();
  const { liveHarnessNames } = useEngine();
  // readState prop is the source state; URL ?readState is a test scenario seam only, not authorization.
  const resolved = resolveStationReadState(readState, 'local');
  const isLocal = resolved === 'local';
  const state = resolved === 'denied' || resolved === 'empty' || isLocal ? resolved : 'unavailable';
  // One-shot intent restores the selected-harness control view for Overview/Map handoffs.
  const [view, setView] = useState<'read-only' | 'baseline'>(() =>
    map.fleetControlRequested ? 'baseline' : 'read-only',
  );
  const control = isLocal && view === 'baseline';
  const isCards = control && map.fleetView === 'cards';

  // Details stay open from 1600px; below that they open on choosing and lie over the work area.
  const [open, setOpen] = useState(() => window.innerWidth >= 1600 || map.fleetControlRequested);

  useEffect(() => {
    if (map.fleetControlRequested) map.consumeFleetControl();
  }, [map]);

  useEffect(() => {
    let wide = window.innerWidth >= 1600;
    const onResize = () => {
      if (wide === window.innerWidth >= 1600) return;
      wide = !wide;
      setOpen(wide);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const harnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, map.overrides)),
    [map.overrides, liveHarnessNames],
  );
  const filtered = useMemo(
    () =>
      harnesses.filter((h) => {
        if (map.fleetFilter === 'mapped') return h.mapped;
        if (map.fleetFilter === 'local') return !h.mapped && h.cluster !== 'unavailable';
        if (map.fleetFilter === 'brand') return Boolean(h.brandSvg);
        return true;
      }),
    [harnesses, map.fleetFilter],
  );

  useEffect(() => {
    if (filtered.length > 0 && !filtered.some((h) => h.id === map.selectedHarnessId)) {
      map.selectHarness(filtered[0]!.id);
    }
  }, [filtered, map]);

  const focusChosenRow = () =>
    document
      .querySelector<HTMLElement>(`#fleet-table-wrap tr[data-fleet-harness="${map.selectedHarnessId}"] button`)
      ?.focus();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || window.innerWidth >= 1600 || !open) return;
      event.stopPropagation();
      setOpen(false);
      focusChosenRow();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const choose = (id: string) => {
    map.selectHarness(id);
    setOpen(true);
  };
  const working = harnesses.filter((h) => h.holoStatus === 'working').length;

  return (
    <>
      <EnginePageHeading
        title="Fleet"
        facts={
          <>
            <span data-testid="g09-provenance" role="status" aria-live="polite">
              {PROVENANCE[state]}
            </span>
            {isLocal ? ` · ${HARNESS_TOTAL_COUNT} harnesses · ${working} working` : null}
          </>
        }
        sources={[
          {
            id: 'fleet',
            name: 'Fleet telemetry',
            tone: isLocal || state === 'empty' ? 'idle' : 'fail',
            state: isLocal ? 'Not probed' : PROVENANCE[state],
            detail: 'A fixed sample. No read transport exists in this build.',
          },
        ]}
        actions={
          control ? (
            <Btn data-testid="fleet-view-readonly" onClick={() => setView('read-only')}>
              Read-only roster
            </Btn>
          ) : isLocal ? (
            <Btn data-testid="fleet-view-baseline" onClick={() => setView('baseline')}>
              Control view
            </Btn>
          ) : null
        }
      />
      <div
        className={styles.body}
        data-mode={control ? 'control' : 'read'}
        data-fleet-view={isCards ? 'cards' : 'table'}
      >
        <div className={styles.work}>
          {isLocal ? (
            <>
              <FleetPostureStrip allHarnesses={harnesses} />
              {control ? null : (
                <Panel className={styles.orbit} aria-label="Fleet orbit by machine">
                  <FleetOrbit
                    harnesses={harnesses.map((h) => {
                      const facts = HARNESS_SAMPLE[h.id];
                      return {
                        id: h.id,
                        name: h.name,
                        machine: facts?.machine ?? 'Cloud',
                        signedIn: facts?.signedIn ?? false,
                        share: facts?.used == null ? null : facts.used / facts.limit,
                        state: h.holoLabel || 'Idle',
                      };
                    })}
                    selectedId={map.selectedHarnessId}
                    onSelect={choose}
                  />
                </Panel>
              )}
              <FleetTable
                harnesses={filtered}
                selectedHarnessId={map.selectedHarnessId}
                fleetFilter={map.fleetFilter}
                onFilterChange={map.setFleetFilter}
                onSelectHarness={choose}
                cards={
                  control
                    ? {
                        view: map.fleetView,
                        onViewChange: map.setFleetView,
                        simState: map.fleetSimState,
                        onSimStateChange: map.setFleetSimState,
                      }
                    : undefined
                }
              />
              <FleetHistoryCharts
                allHarnesses={harnesses}
                selectedHarnessId={map.selectedHarnessId}
                hidden={isCards}
              />
            </>
          ) : null}
          {control ? null : <G09FleetRoster readState={resolved} />}
        </div>
        {isLocal ? (
          <FleetInspector
            open={open}
            control={control}
            onToggle={() => {
              setOpen((value) => !value);
              if (open) focusChosenRow();
            }}
          />
        ) : null}
      </div>
    </>
  );
}
