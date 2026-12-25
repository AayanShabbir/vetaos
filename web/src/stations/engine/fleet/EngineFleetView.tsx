import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { Btn, Segments, StateChip, type DiagnosticSource } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { HARNESS_TOTAL_COUNT, harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { useGitHub } from '../github/useGitHub';
import { useWide } from '../shared/useWide';
import styles from './EngineFleetView.module.css';
import {
  engineServiceReading,
  githubServiceReading,
  knowledgeServiceReading,
  ledgerServiceReading,
} from './fleetOverview';
import { isRank, rackUnit, RANKS, rankUnits, rivalOf, type RankBy } from './fleetRack';
import { FleetBays } from './parts/FleetBays';
import { FleetCompare } from './parts/FleetCompare';
import { FleetInspector } from './parts/FleetInspector';
import { FleetKnowledge } from './parts/FleetKnowledge';
import { FleetMachines } from './parts/FleetMachines';
import { FleetRuns } from './parts/FleetRuns';
import { FleetSample } from './parts/FleetSample';
import { FleetServices, type ServiceEntry } from './parts/FleetServices';
import { FleetTable } from './parts/FleetTable';
import { FleetTools } from './parts/FleetTools';
import { unknown } from './parts/harnessBits';
import { usePast } from './usePast';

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
    body: 'Simulated example empty state. No read transport exists in this build, so no fleet read returned. The rack below is dark: names come from the roster, and no sample values are shown.',
    source: 'Example fixture · no source connected · Simulated empty · no read transport',
  },
  unavailable: {
    heading: 'Unavailable',
    body: 'Fleet telemetry is not reachable from this host. No read transport exists in this build. No fleet data is shown.',
    source: 'Fleet telemetry · Unavailable · not connected',
  },
} as const;

/** After this a service reading is old. It is the age the workspace store itself allows. */
const SERVICE_MAX_AGE_MS = 60_000;

type DockTab = 'runs' | 'machines' | 'services' | 'knowledge' | 'load' | 'rig';

/** The oldest of the reads that answered, so the badge never claims more than the weakest one. */
function servicesSource(entries: readonly ServiceEntry[], reads: readonly (Source | null)[]): Source {
  const known = reads.filter((read) => read !== null);
  if (!known.length) {
    // A bridge that is present is not an answer, so it earns no LIVE.
    const refused = entries.some((entry) => entry.reading.word === 'Down' || entry.reading.word === 'Denied');
    return unknown(refused ? 'No service gave a reading. The lines say why.' : 'No service has answered a read yet.');
  }
  const times = known.flatMap((read) => (read.asOf ? [read.asOf] : []));
  return {
    state: known.some((read) => read.state === 'stale') ? 'stale' : 'live',
    asOf: times.sort((x, y) => Date.parse(x) - Date.parse(y))[0] ?? null,
    reason: known.length === reads.length ? undefined : 'Counts only for the services that answered a read.',
  };
}

export function EngineFleetView({ readState }: { readState?: StationReadState } = {}) {
  const map = useEngineMap();
  const engine = useEngine();
  const { liveHarnessNames, liveWorkspaces, liveFetchedAt, refreshLiveWorkspaces } = engine;
  // The workspace store checks the age once, when it reads. The ledger store keeps checking by itself.
  const oldWorkspaces = usePast(liveFetchedAt, SERVICE_MAX_AGE_MS);
  const workspaceReadStatus =
    engine.workspaceReadStatus === 'live' && oldWorkspaces ? 'cached' : engine.workspaceReadStatus;
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const github = useGitHub();
  const githubTime = 'fetchedAt' in github ? github.fetchedAt : null;
  const oldGitHub = usePast(githubTime, SERVICE_MAX_AGE_MS);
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

  const wide = useWide();
  const [by, setBy] = useState<RankBy>('accepted');
  const [wanted, setWanted] = useState<string | null>(null);
  const [tab, setTab] = useState<DockTab>('runs');
  const ranked = useMemo(
    () => rankUnits(harnesses.filter((h) => h.cluster !== 'unavailable').map(rackUnit), by),
    [harnesses, by],
  );
  const placeA = ranked.find((unit) => unit.id === map.selectedHarnessId) ?? null;
  const placeB = rivalOf(ranked, map.selectedHarnessId, wanted);

  const knowledgeReading = knowledgeServiceReading(workspaceReadStatus, liveWorkspaces, liveFetchedAt);
  const ledgerReading = ledgerServiceReading(ledgerReadStatus, ledgerResult);
  const githubReading = githubServiceReading(
    github.source === 'live' && oldGitHub ? { ...github, source: 'cached' } : github,
  );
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

  const read = (status: string, asOf: string | null | undefined): Source | null =>
    status === 'live' || status === 'cached' ? { state: status === 'live' ? 'live' : 'stale', asOf: asOf ?? null } : null;
  const ledgerTime = ledgerResult && 'fetched_at' in ledgerResult ? ledgerResult.fetched_at : null;
  const serviceSource = servicesSource(services, [
    read(workspaceReadStatus, liveFetchedAt),
    read(ledgerReadStatus, ledgerTime),
    read(github.source === 'live' && oldGitHub ? 'cached' : github.source, githubTime),
  ]);

  const { selectHarness, selectedHarnessId } = map;
  const refreshGitHub = github.refresh;
  const actions = useMemo(() => {
    const nameOf = (id: string) => ranked.find((unit) => unit.id === id)?.name;
    const inRack = (id: string) => (nameOf(id) ? null : `"${id}" is not in the rack`);
    return {
      choose: {
        name: 'fleet.choose',
        label: (id) => `Put ${nameOf(id) ?? id} in place A`,
        blocked: inRack,
        run: selectHarness,
      },
      compare: {
        name: 'fleet.compareWith',
        label: (id) => `Put ${nameOf(id) ?? id} in place B`,
        blocked: (id) => inRack(id) ?? (id === selectedHarnessId ? `${nameOf(id)} is already in place A` : null),
        run: setWanted,
      },
      swap: {
        name: 'fleet.swap',
        label: () => 'Swap places A and B',
        blocked: () => (placeA && placeB ? null : 'Two tools are needed'),
        run: () => {
          if (!placeA || !placeB) return;
          setWanted(placeA.id);
          selectHarness(placeB.id);
        },
      },
      rank: {
        name: 'fleet.rankBy',
        label: (value) => `Rank the tools by ${RANKS.find((rank) => rank.value === value)?.label.toLowerCase() ?? value}`,
        blocked: (value) => (isRank(value) ? null : `The rack cannot be ranked by "${value}"`),
        run: (value) => {
          if (isRank(value)) setBy(value);
        },
      },
      readServices: {
        name: 'fleet.readServices',
        label: () => 'Read the services again',
        run: () => {
          void refreshLiveWorkspaces();
          void refreshLedger();
          refreshGitHub();
        },
      },
      readKnowledge: {
        name: 'fleet.readKnowledge',
        label: () => 'Read the knowledge snapshot',
        run: () => void refreshLiveWorkspaces(),
      },
    } satisfies Record<string, NamedAction>;
  }, [ranked, selectedHarnessId, selectHarness, placeA, placeB, refreshLiveWorkspaces, refreshLedger, refreshGitHub]);

  const down = services.filter((entry) => entry.reading.tone === 'fail').length;
  const dock: readonly { id: DockTab; label: string; body: ReactNode }[] = [
    { id: 'runs', label: 'Runs', body: <FleetRuns ledgerStatus={ledgerReadStatus} ledgerResult={ledgerResult} /> },
    { id: 'machines', label: 'Machines', body: <FleetMachines harnesses={harnesses} /> },
    {
      id: 'services',
      label: down ? `Services · ${down} down` : 'Services',
      body: <FleetServices entries={services} source={serviceSource} readAction={actions.readServices} />,
    },
    {
      id: 'knowledge',
      label: 'Knowledge',
      body: (
        <FleetKnowledge
          status={workspaceReadStatus}
          workspaces={liveWorkspaces}
          fetchedAt={liveFetchedAt}
          readAction={actions.readKnowledge}
        />
      ),
    },
    // On an ultrawide window the rack itself has these columns.
    ...(wide ? [] : [{ id: 'load' as const, label: 'Load', body: <FleetSample harnesses={harnesses} /> }]),
    ...(window.vetaosDesktop?.dispatch ? [{ id: 'rig' as const, label: 'On the Rig', body: <FleetTools /> }] : []),
  ];
  const tabs = dock.map(({ id }) => id).join(' ');
  const showAction = useMemo<NamedAction>(
    () => ({
      name: 'fleet.show',
      label: (id) => `Show ${id} under the rack`,
      blocked: (id) => (tabs.split(' ').includes(id) ? null : `There is no "${id}" under the rack`),
      run: (id) => setTab(id as DockTab),
    }),
    [tabs],
  );

  useEffect(
    () => (isLocal ? registerActions([...Object.values(actions), showAction]) : undefined),
    [actions, showAction, isLocal],
  );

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
          <FleetTable
            harnesses={harnesses}
            selectedHarnessId={selectedHarnessId}
            onSelectHarness={selectHarness}
            by={by}
            rankAction={actions.rank}
            rivalId={placeB?.id}
            compareAction={actions.compare}
          />
          <div className={styles.side}>
            {placeA && placeB ? <FleetCompare a={placeA} b={placeB} units={ranked} swapAction={actions.swap} /> : null}
            <FleetInspector />
          </div>
          <div className={styles.dock}>
            {wide ? null : (
              <div className={styles.switch}>
                <Segments
                  kind="tab"
                  ariaLabel="Under the rack"
                  options={dock.map(({ id, label }) => ({ value: id, label, testId: `fleet-show-${id}` }))}
                  value={tab}
                  onSelect={(id) => pressAction(showAction.name, id)}
                />
              </div>
            )}
            <div className={styles.slots}>
              {dock.map(({ id, label, body }) => (
                <div
                  key={id}
                  className={styles.slot}
                  data-slot={id}
                  hidden={!wide && id !== tab}
                  {...(wide ? {} : { role: 'tabpanel', 'aria-label': label })}
                >
                  {body}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : stateInfo ? (
        <div className={styles.stateBody} data-testid="g09-fleet">
          <Panel
            hero
            className={styles.statePanel}
            title="Which tool should do this?"
            source={unknown(state === 'empty' ? 'The read came back empty.' : 'The fleet was not read.')}
          >
            <div
              className={styles.answer}
              data-testid="g09-state"
              data-state={state}
              role={state === 'denied' ? 'alert' : 'status'}
            >
              <p className={styles.answerName}>{stateInfo.heading}</p>
              <p className={styles.answerWhy}>
                <span>{stateInfo.body}</span>
                <span className={styles.stateSource}>
                  <StateChip tone={state === 'denied' ? 'fail' : 'idle'}>{state === 'denied' ? 'Denied' : 'No data'}</StateChip>
                  <span>{stateInfo.source}</span>
                </span>
              </p>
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
            </div>
            <FleetBays />
          </Panel>
        </div>
      ) : null}
    </>
  );
}
