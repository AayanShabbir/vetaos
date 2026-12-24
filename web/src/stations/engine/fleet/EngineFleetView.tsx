import { useEffect, useMemo } from 'react';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { Btn, Empty, Meta, Panel, type DiagnosticSource } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { HARNESS_TOTAL_COUNT, harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { useGitHub } from '../github/useGitHub';
import styles from './EngineFleetView.module.css';
import {
  engineServiceReading,
  githubServiceReading,
  knowledgeServiceReading,
  ledgerServiceReading,
} from './fleetOverview';
import { FleetInspector } from './parts/FleetInspector';
import { FleetKnowledge } from './parts/FleetKnowledge';
import { FleetMachines } from './parts/FleetMachines';
import { FleetRuns } from './parts/FleetRuns';
import { FleetServices, type ServiceEntry } from './parts/FleetServices';
import { FleetTable } from './parts/FleetTable';

const PROVENANCE = {
  local: 'Example data · Not live / Not probed',
  denied: 'Denied · simulated example',
  empty: 'Empty · simulated example',
  unavailable: 'Unavailable · no read transport',
} as const;

const STATE_COPY = {
  denied: {
    heading: 'Access denied',
    body: 'Simulated example denied state. No read transport exists in this build, so no host denied this read. No fleet data is shown, and no cached data is kept.',
    source: 'Example fixture · no source connected · Simulated denied · no read transport',
  },
  empty: {
    heading: 'Empty',
    body: 'Simulated example empty state. No read transport exists in this build, so no fleet read returned. No placeholder rows are shown.',
    source: 'Example fixture · no source connected · Simulated empty · no read transport',
  },
  unavailable: {
    heading: 'Unavailable',
    body: 'Fleet telemetry is not reachable from this host. No read transport exists in this build. No fleet data is shown.',
    source: 'Fleet telemetry · Unavailable · not connected',
  },
} as const;

export function EngineFleetView({ readState }: { readState?: StationReadState } = {}) {
  const map = useEngineMap();
  const { liveHarnessNames, workspaceReadStatus, liveWorkspaces, liveFetchedAt, refreshLiveWorkspaces } =
    useEngine();
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const github = useGitHub();
  const { selectEngineTab, selectSubTab, selectStation } = useStation();
  // readState prop is the source state; URL ?readState is a test scenario seam only, not authorization.
  const resolved = resolveStationReadState(readState, 'local');
  const isLocal = resolved === 'local';
  const state: StationDataState = isLocal ? 'unavailable' : resolved;

  // Overview hands off the chosen harness with the one-shot control flag; the overview keeps the choice.
  useEffect(() => {
    if (map.fleetControlRequested) map.consumeFleetControl();
  }, [map]);

  const harnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, map.overrides)),
    [map.overrides, liveHarnessNames],
  );
  const working = harnesses.filter((h) => h.holoStatus === 'working').length;

  const knowledgeReading = knowledgeServiceReading(workspaceReadStatus, liveWorkspaces, liveFetchedAt);
  const ledgerReading = ledgerServiceReading(ledgerReadStatus, ledgerResult);
  const githubReading = githubServiceReading(github);
  const engineReading = engineServiceReading();

  const services: readonly ServiceEntry[] = [
    { id: 'knowledge', name: 'Savant knowledge store', reading: knowledgeReading },
    { id: 'engine', name: 'Engine', reading: engineReading },
    { id: 'ledger', name: 'Run ledger', reading: ledgerReading },
    { id: 'github', name: 'GitHub bridge', reading: githubReading },
  ];

  const sources: readonly DiagnosticSource[] = [
    {
      id: 'fleet',
      name: 'Fleet telemetry',
      tone: isLocal || state === 'empty' ? 'idle' : 'fail',
      state: isLocal ? 'Not probed' : PROVENANCE[state],
      detail: 'A fixed sample. No read transport exists in this build.',
    },
    ...(isLocal
      ? [
          {
            id: 'knowledge',
            name: 'Savant knowledge store',
            tone: knowledgeReading.tone,
            state: knowledgeReading.word,
            detail: knowledgeReading.detail,
            reread: () => void refreshLiveWorkspaces(),
          },
          {
            id: 'github',
            name: 'GitHub bridge',
            tone: githubReading.tone,
            state: githubReading.word,
            detail: githubReading.detail,
          },
        ]
      : []),
  ];

  const readAll = () => {
    void refreshLiveWorkspaces();
    void refreshLedger();
    github.refresh();
  };

  const stateInfo = isLocal ? null : STATE_COPY[state];

  return (
    <>
      <EnginePageHeading
        title="Fleet"
        facts={
          <>
            <span data-testid="g09-provenance" role="status" aria-live="polite">
              {isLocal ? PROVENANCE.local : PROVENANCE[state]}
            </span>
            {isLocal ? ` · ${HARNESS_TOTAL_COUNT} harnesses · ${working} working` : null}
          </>
        }
        sources={sources}
      />
      {isLocal ? (
        <div className={styles.body} data-testid="g09-fleet">
          <FleetMachines harnesses={harnesses} />
          <FleetTable
            harnesses={harnesses}
            selectedHarnessId={map.selectedHarnessId}
            onSelectHarness={map.selectHarness}
          />
          <div className={styles.lower}>
            <FleetServices entries={services} onRead={readAll} />
            <FleetRuns ledgerStatus={ledgerReadStatus} ledgerResult={ledgerResult} />
          </div>
          <div className={styles.detailCol}>
            <FleetInspector />
            <FleetKnowledge
              status={workspaceReadStatus}
              workspaces={liveWorkspaces}
              fetchedAt={liveFetchedAt}
              onRead={() => void refreshLiveWorkspaces()}
            />
            <Panel className={styles.dorm} data-testid="fleet-dorm" title="Dorm" meta="No source">
              <p className={styles.dormText}>
                The dorm has no source yet. Nothing is read here, and no camera tile is shown.
              </p>
            </Panel>
          </div>
        </div>
      ) : stateInfo ? (
        <div className={styles.stateBody} data-testid="g09-fleet">
          <Panel className={styles.statePanel} title="Fleet">
            <div data-testid="g09-state" data-state={state} role={state === 'denied' ? undefined : 'status'}>
              <Empty title={stateInfo.heading} error={state === 'denied'}>
                <p>{stateInfo.body}</p>
                <Meta>{stateInfo.source}</Meta>
              </Empty>
            </div>
            {state === 'denied' ? (
              <Btn
                data-testid="g09-open-connections"
                onClick={() => {
                  selectSubTab('settings', 'connections');
                  selectStation('settings');
                }}
              >
                Open Connections
              </Btn>
            ) : null}
            {state === 'unavailable' ? (
              <Btn data-testid="g09-open-system" onClick={() => selectEngineTab('system')}>
                Open System
              </Btn>
            ) : null}
          </Panel>
        </div>
      ) : null}
    </>
  );
}
