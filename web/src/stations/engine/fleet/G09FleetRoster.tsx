import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { Btn, Empty, KeyValue, Meta, Panel, Row, RowList, StateChip, type Tone } from '../../../components/kit/kit';
import { useStation } from '../../../shell';
import styles from './G09FleetRoster.module.css';

export interface G09FleetRosterProps {
  /** Read state override for tests and the gallery. Shipped route default shows the labelled example roster. */
  readState?: StationReadState;
}

interface ExampleAttempt {
  id: string;
  number: string;
  name: string;
  family: string;
  host: string;
  version: string;
  stateWord: string;
  stateTone: Tone;
  gateWord: string;
  gateWhy: string;
  gateTone: Tone;
  updateWord: string;
  updateTone: Tone;
  quotaWindow: string;
}

// Anonymized G09 example fixtures. No host, state, gate or update is a live claim.
const EXAMPLE_ATTEMPTS: readonly ExampleAttempt[] = [
  {
    id: 'attempt-01',
    number: '01',
    name: 'Attempt 01',
    family: 'Claude',
    host: 'Example host · Mac',
    version: 'v4.6',
    stateWord: 'Working',
    stateTone: 'ok',
    gateWord: 'Clear',
    gateWhy: 'No block',
    gateTone: 'ok',
    updateWord: 'Current',
    updateTone: 'ok',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-02',
    number: '02',
    name: 'Attempt 02',
    family: 'DeepSeek',
    host: 'Example host · Rig',
    version: 'v3.2',
    stateWord: 'Idle',
    stateTone: 'idle',
    gateWord: 'Clear',
    gateWhy: 'No block',
    gateTone: 'ok',
    updateWord: 'Current',
    updateTone: 'ok',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-03',
    number: '03',
    name: 'Attempt 03',
    family: 'OpenCode',
    host: 'Example host · Mac',
    version: 'v0.9',
    stateWord: 'Attention',
    stateTone: 'wait',
    gateWord: 'Needs approval',
    gateWhy: 'Host policy · owner approval',
    gateTone: 'wait',
    updateWord: 'Deferred',
    updateTone: 'wait',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-04',
    number: '04',
    name: 'Attempt 04',
    family: 'Gemini',
    host: 'Example host · Rig',
    version: 'v2.5',
    stateWord: 'Working',
    stateTone: 'ok',
    gateWord: 'Quota window',
    gateWhy: '14:00–18:00',
    gateTone: 'wait',
    updateWord: 'Update available',
    updateTone: 'wait',
    quotaWindow: '14:00–18:00',
  },
  {
    id: 'attempt-05',
    number: '05',
    name: 'Attempt 05',
    family: 'Codex',
    host: 'Example host · Rig',
    version: 'v1.8',
    stateWord: 'Offline',
    stateTone: 'idle',
    gateWord: 'No route',
    gateWhy: 'Host unreachable',
    gateTone: 'idle',
    updateWord: 'Deferred',
    updateTone: 'wait',
    quotaWindow: 'Not probed',
  },
];

const READ_REASON = 'Disabled · no read transport exists in this build.';

function stateCopy(state: StationDataState): { heading: string; body: string; source: string } {
  if (state === 'denied') {
    return {
      heading: 'Access denied',
      body: 'Simulated example denied state. No read transport exists in this build, so no host denied this read. No attempts are shown, and no cached data is kept.',
      source: 'Example fixture · no source connected · Simulated denied · no read transport',
    };
  }
  if (state === 'empty') {
    return {
      heading: 'Empty',
      body: 'Simulated example empty state. No read transport exists in this build, so no roster read returned. Zero attempts are listed and no placeholder rows are shown.',
      source: 'Example fixture · no source connected · Simulated empty · no read transport',
    };
  }
  return {
    heading: 'Unavailable',
    body: 'Fleet telemetry is not reachable from this host. No read transport exists in this build. No attempts are listed.',
    source: 'Fleet telemetry · Unavailable · not connected',
  };
}

/** G09 Engine fleet: read-only labelled example attempts with honest local, empty, unavailable and denied states. */
export function G09FleetRoster({ readState }: G09FleetRosterProps) {
  const { selectEngineTab, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState, 'local');
  const isLocal = resolved === 'local';
  const dataState: StationDataState = isLocal ? 'unavailable' : resolved;
  const [selectedId, setSelectedId] = useState<string>(EXAMPLE_ATTEMPTS[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [selectionResolved, setSelectionResolved] = useState<StationReadState>(resolved);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Reset on read-state change so denial or unavailable leaves no retained selection or inspector.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setSelectedId(EXAMPLE_ATTEMPTS[0]!.id);
    setInspectedId(null);
  }

  const selected = isLocal
    ? (EXAMPLE_ATTEMPTS.find((item) => item.id === selectedId) ?? EXAMPLE_ATTEMPTS[0]!)
    : null;
  const inspected =
    isLocal && inspectedId
      ? (EXAMPLE_ATTEMPTS.find((item) => item.id === inspectedId) ?? null)
      : null;

  const posture = useMemo(
    () => [
      { word: 'Working', tone: 'ok' as Tone, count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Working').length },
      { word: 'Idle', tone: 'idle' as Tone, count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Idle').length },
      { word: 'Attention', tone: 'wait' as Tone, count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Attention').length },
      { word: 'Offline', tone: 'idle' as Tone, count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Offline').length },
    ],
    [],
  );

  useEffect(() => {
    if (!isLocal || !inspectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setInspectedId(null);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [isLocal, inspectedId, selectedId]);

  const openConnections = () => {
    selectSubTab('settings', 'connections');
    selectStation('settings');
  };

  const closeInspector = () => {
    setInspectedId(null);
    rowRefs.current[selectedId]?.focus();
  };

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = EXAMPLE_ATTEMPTS.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = EXAMPLE_ATTEMPTS[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      if (inspectedId) setInspectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const item = EXAMPLE_ATTEMPTS[index];
      if (!item) return;
      setSelectedId(item.id);
      setInspectedId(item.id);
    }
  };

  const stateInfo = isLocal ? null : stateCopy(dataState);

  const readControls = (
    <div className={styles.read}>
      <Btn data-testid="g09-read" disabled>
        Read fleet roster
      </Btn>
      <Meta>
        <span data-testid="g09-read-reason">{READ_REASON}</span>
      </Meta>
    </div>
  );

  return (
    <div className={styles.root} data-testid="g09-fleet">
      {isLocal && selected ? (
        <>
          <Panel
            className={styles.attempts}
            aria-label="Fleet attempts"
            title="Fleet attempts"
            meta={`${EXAMPLE_ATTEMPTS.length} example attempts · Gate · what blocks and why · Update`}
          >
            <RowList aria-label="Example fleet attempts">
              {EXAMPLE_ATTEMPTS.map((item, index) => {
                const isSelected = item.id === selected.id;
                return (
                  <li key={item.id}>
                    <Row
                      ref={(element) => {
                        rowRefs.current[item.id] = element;
                      }}
                      data-testid={`g09-row-${item.number}`}
                      tabIndex={isSelected ? 0 : -1}
                      aria-current={isSelected ? 'true' : undefined}
                      selected={isSelected}
                      onClick={() => {
                        setSelectedId(item.id);
                        setInspectedId(item.id);
                      }}
                      onKeyDown={(event) => handleRowKeyDown(event, index)}
                      title={`${item.name} · ${item.family}`}
                      trailing={<StateChip tone={item.updateTone}>{item.updateWord} · status only</StateChip>}
                      meta={
                        <>
                          <StateChip tone={item.stateTone}>{item.stateWord}</StateChip>
                          {` · Gate: ${item.gateWord} · ${item.gateWhy}`}
                        </>
                      }
                    />
                  </li>
                );
              })}
            </RowList>

          </Panel>

          <Panel className={styles.status} data-testid="g09-status" aria-label="Fleet status" title="Attempt status">
            <ul className={styles.posture} aria-label="Fleet posture counts">
              {posture.map((item) => (
                <li key={item.word}>
                  <StateChip tone={item.tone} boxed>
                    {item.word} {item.count}
                  </StateChip>
                </li>
              ))}
            </ul>
            <KeyValue
              rows={[
                ['Hardware', <span data-testid="g09-hardware">Example host · Rig · 6 GB VRAM</span>],
                ['Models', 'No local model runtime'],
                ['Last sync', 'Not probed'],
                ['Freshness cutoff', 'UNKNOWN'],
                ['Route', 'Engine · Fleet'],
                ['Update', 'Status only'],
              ]}
            />
            <Meta>Read-only. Selecting an attempt opens details only; nothing writes.</Meta>
            {readControls}
          </Panel>

          {inspected ? (
            <Panel
              className={styles.inspector}
              aria-labelledby="g09-inspector-title"
              data-testid="g09-inspector"
              title={<span id="g09-inspector-title">{`${inspected.name} · ${inspected.family}`}</span>}
              meta="Not live / Not probed"
              actions={
                <Btn variant="quiet" data-testid="g09-inspector-close" onClick={closeInspector}>
                  Close details
                </Btn>
              }
            >
              <KeyValue
                rows={[
                  ['Family', inspected.family],
                  ['Host', inspected.host],
                  ['Version', inspected.version],
                  ['Quota window', inspected.quotaWindow],
                  ['Gate · what blocks and why', `${inspected.gateWord} · ${inspected.gateWhy}`],
                  ['Update state', `${inspected.updateWord} · status only`],
                ]}
              />
              <Meta>Update state is status only. No install, update or rollback control exists on this screen.</Meta>
              <Meta>No approval control exists on this screen. Approval belongs to its own gate.</Meta>
              <Meta>Esc closes details. Focus stays on the selected row.</Meta>
            </Panel>
          ) : null}
        </>
      ) : stateInfo ? (
        <div
          className={styles.state}
          data-testid="g09-state"
          data-state={dataState}
          role={dataState === 'denied' ? undefined : 'status'}
        >
          <Panel className={styles.statePanel} title="Fleet attempts">
            <Empty title={stateInfo.heading} error={dataState === 'denied'}>
              <p>{stateInfo.body}</p>
              <Meta>{stateInfo.source}</Meta>
            </Empty>
            {dataState === 'denied' ? (
              <div className={styles.read}>
                <Btn data-testid="g09-open-connections" onClick={openConnections}>
                  Open Connections
                </Btn>
                <Meta>Opens Connections · no permission change.</Meta>
              </div>
            ) : dataState === 'unavailable' ? (
              <div className={styles.read}>
                <Btn data-testid="g09-open-system" onClick={() => selectEngineTab('system')}>
                  Open System
                </Btn>
                <Meta>Opens System · static snapshot only.</Meta>
              </div>
            ) : (
              readControls
            )}
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
