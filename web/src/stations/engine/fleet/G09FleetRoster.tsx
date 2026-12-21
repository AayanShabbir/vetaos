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
import { useStation } from '../../../shell';
import styles from './G09FleetRoster.module.css';

export interface G09FleetRosterProps {
  /** Read state override for tests and the gallery. Shipped route default shows the labelled example roster. */
  readState?: StationReadState;
  onShowBaseline: () => void;
}

type Tone = 'live' | 'neutral' | 'warn' | 'danger';

interface ExampleAttempt {
  id: string;
  number: string;
  mark: string;
  name: string;
  family: string;
  host: string;
  version: string;
  stateWord: string;
  stateGlyph: string;
  stateTone: Tone;
  gateWord: string;
  gateGlyph: string;
  gateWhy: string;
  gateTone: Tone;
  updateWord: string;
  updateGlyph: string;
  updateTone: Tone;
  quotaWindow: string;
}

// Anonymized G09 example fixtures. No host, state, gate or update is a live claim.
const EXAMPLE_ATTEMPTS: readonly ExampleAttempt[] = [
  {
    id: 'attempt-01',
    number: '01',
    mark: 'CL',
    name: 'Attempt 01',
    family: 'Claude',
    host: 'Example host · Mac',
    version: 'v4.6',
    stateWord: 'Working',
    stateGlyph: '▥',
    stateTone: 'live',
    gateWord: 'Clear',
    gateGlyph: '●',
    gateWhy: 'No block',
    gateTone: 'live',
    updateWord: 'Current',
    updateGlyph: '●',
    updateTone: 'live',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-02',
    number: '02',
    mark: 'DS',
    name: 'Attempt 02',
    family: 'DeepSeek',
    host: 'Example host · Rig',
    version: 'v3.2',
    stateWord: 'Idle',
    stateGlyph: '○',
    stateTone: 'neutral',
    gateWord: 'Clear',
    gateGlyph: '●',
    gateWhy: 'No block',
    gateTone: 'live',
    updateWord: 'Current',
    updateGlyph: '●',
    updateTone: 'live',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-03',
    number: '03',
    mark: 'OC',
    name: 'Attempt 03',
    family: 'OpenCode',
    host: 'Example host · Mac',
    version: 'v0.9',
    stateWord: 'Attention',
    stateGlyph: '◇',
    stateTone: 'warn',
    gateWord: 'Needs approval',
    gateGlyph: '◇',
    gateWhy: 'Host policy · owner approval',
    gateTone: 'warn',
    updateWord: 'Deferred',
    updateGlyph: '◐',
    updateTone: 'warn',
    quotaWindow: 'Not probed',
  },
  {
    id: 'attempt-04',
    number: '04',
    mark: 'GM',
    name: 'Attempt 04',
    family: 'Gemini',
    host: 'Example host · Rig',
    version: 'v2.5',
    stateWord: 'Working',
    stateGlyph: '▥',
    stateTone: 'live',
    gateWord: 'Quota window',
    gateGlyph: '◐',
    gateWhy: '14:00–18:00',
    gateTone: 'warn',
    updateWord: 'Update available',
    updateGlyph: '◇',
    updateTone: 'warn',
    quotaWindow: '14:00–18:00',
  },
  {
    id: 'attempt-05',
    number: '05',
    mark: 'CX',
    name: 'Attempt 05',
    family: 'Codex',
    host: 'Example host · Rig',
    version: 'v1.8',
    stateWord: 'Offline',
    stateGlyph: '▬',
    stateTone: 'neutral',
    gateWord: 'No route',
    gateGlyph: '○',
    gateWhy: 'Host unreachable',
    gateTone: 'neutral',
    updateWord: 'Deferred',
    updateGlyph: '◐',
    updateTone: 'warn',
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

function toneClass(tone: Tone): string {
  if (tone === 'live') return styles.live ?? '';
  if (tone === 'warn') return styles.warn ?? '';
  if (tone === 'danger') return styles.danger ?? '';
  return styles.neutral ?? '';
}

/** G09 Engine fleet: read-only labelled example roster with honest local, empty, unavailable and denied states. */
export function G09FleetRoster({ readState, onShowBaseline }: G09FleetRosterProps) {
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
      { word: 'Working', glyph: '▥', count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Working').length },
      { word: 'Idle', glyph: '○', count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Idle').length },
      { word: 'Attention', glyph: '◇', count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Attention').length },
      { word: 'Offline', glyph: '▬', count: EXAMPLE_ATTEMPTS.filter((a) => a.stateWord === 'Offline').length },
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

  const provenance = isLocal
    ? 'Example data · Not live / Not probed'
    : dataState === 'denied'
      ? 'Denied · simulated example'
      : dataState === 'empty'
        ? 'Empty · simulated example'
        : 'Unavailable · no read transport';

  const stateInfo = isLocal ? null : stateCopy(dataState);

  const readControls = (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.plainBtn}
        data-testid="g09-read"
        disabled
      >
        Read fleet roster
      </button>
      <p className={styles.scopeText} data-testid="g09-read-reason">
        {READ_REASON}
      </p>
    </div>
  );

  return (
    <div className={styles.root} data-testid="g09-fleet">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Engine fleet · read-only · update state is status only</p>
          <h1 className={styles.title}>Fleet attempts</h1>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.chip} data-testid="g09-provenance" role="status" aria-live="polite">
            {provenance}
          </span>
          <span className={styles.chip}>Read-only</span>
          {isLocal ? (
            <button
              type="button"
              className={styles.switchBtn}
              data-testid="fleet-view-baseline"
              onClick={onShowBaseline}
            >
              Control view
            </button>
          ) : null}
        </div>
      </header>

      <p className={styles.route}>Route Engine › Fleet · Source Fleet telemetry</p>

      {isLocal && selected ? (
        <>
          {readControls}
          <div className={styles.body}>
            <section className={styles.rosterPanel} aria-label="Fleet attempts">
              <header className={styles.panelHead}>
                <div>
                  <h2 className={styles.panelTitle}>Fleet attempts</h2>
                  <p className={styles.metaLine}>5 example attempts · Example data</p>
                </div>
                <span className={styles.chip}>Example data</span>
              </header>

              <div className={styles.columns} aria-hidden="true">
                <span>State</span>
                <span>Attempt · family</span>
                <span>Host · version</span>
                <span>Gate · what blocks and why</span>
                <span>Update</span>
              </div>

              <ul className={styles.rows} aria-label="Example fleet attempts">
                {EXAMPLE_ATTEMPTS.map((item, index) => {
                  const isSelected = item.id === selected.id;
                  const tabStop = isSelected || (!selected && index === 0);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        ref={(element) => {
                          rowRefs.current[item.id] = element;
                        }}
                        className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                        data-testid={`g09-row-${item.number}`}
                        tabIndex={tabStop ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedId(item.id);
                          setInspectedId(item.id);
                        }}
                        onKeyDown={(event) => handleRowKeyDown(event, index)}
                      >
                        <span className={styles.cellState}>
                          <span className={`${styles.stateWord} ${toneClass(item.stateTone)}`}>
                            <span aria-hidden="true">{item.stateGlyph}</span> {item.stateWord}
                          </span>
                          <span className={styles.exampleTag}>Example data</span>
                        </span>
                        <span className={styles.cellAttempt}>
                          <span className={styles.markPad} aria-hidden="true">
                            {item.mark}
                          </span>
                          <span>
                            <span className={styles.rowName}>{item.name}</span>
                            <span className={styles.rowMeta}>{item.family}</span>
                          </span>
                        </span>
                        <span className={styles.cellHost}>
                          <span>{item.host}</span>
                          <span className={styles.rowMeta}>{item.version}</span>
                        </span>
                        <span className={styles.cellGate}>
                          <span className="sr-only">Gate: </span>
                          <span className={`${styles.stateWord} ${toneClass(item.gateTone)}`}>
                            <span aria-hidden="true">{item.gateGlyph}</span> {item.gateWord}
                          </span>
                          <span className={styles.rowMeta}>{item.gateWhy}</span>
                        </span>
                        <span className={styles.cellUpdate}>
                          <span className={`${styles.stateWord} ${toneClass(item.updateTone)}`}>
                            <span aria-hidden="true">{item.updateGlyph}</span> {item.updateWord}
                          </span>
                          <span className={styles.rowMeta}>status only</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className={styles.statusPanel} data-testid="g09-status" aria-label="Fleet status">
              <header className={styles.panelHead}>
                <div>
                  <h2 className={styles.panelTitle}>Fleet status</h2>
                  <p className={styles.metaLine}>Example data · counts derived from the example rows</p>
                </div>
              </header>
              <ul className={styles.postureList} aria-label="Fleet posture counts">
                {posture.map((item) => (
                  <li key={item.word} className={styles.postureCell}>
                    <span aria-hidden="true">{item.glyph}</span> {item.word} {item.count}
                  </li>
                ))}
              </ul>
              <dl className={styles.kv}>
                <div data-testid="g09-hardware">
                  <dt>Hardware · Example data</dt>
                  <dd>Example host · Rig · 6 GB VRAM</dd>
                </div>
                <div>
                  <dt>Models</dt>
                  <dd>No local model runtime</dd>
                </div>
                <div>
                  <dt>Last sync</dt>
                  <dd>Not probed</dd>
                </div>
                <div>
                  <dt>Freshness cutoff</dt>
                  <dd>UNKNOWN</dd>
                </div>
                <div>
                  <dt>Route</dt>
                  <dd>Engine · Fleet</dd>
                </div>
                <div>
                  <dt>Update</dt>
                  <dd>Status only</dd>
                </div>
              </dl>
              <p className={styles.note}>
                Read-only roster. Selecting a row opens details only; nothing writes or runs. Gate is a
                separate column. Word and shape carry every state.
              </p>
            </section>

            {inspected ? (
              <aside
                className={styles.inspector}
                aria-labelledby="g09-inspector-title"
                data-testid="g09-inspector"
              >
                <header className={styles.panelHead}>
                  <div>
                    <p className={styles.eyebrow}>Selected attempt</p>
                    <h2 id="g09-inspector-title" className={styles.panelTitle}>
                      {`${inspected.name} · ${inspected.family}`}
                    </h2>
                    <p className={styles.metaLine}>Example data · Not live / Not probed</p>
                  </div>
                </header>
                <dl className={styles.kv}>
                  <div>
                    <dt>Family</dt>
                    <dd>{inspected.family}</dd>
                  </div>
                  <div>
                    <dt>Host</dt>
                    <dd>{inspected.host}</dd>
                  </div>
                  <div>
                    <dt>Version</dt>
                    <dd>{inspected.version}</dd>
                  </div>
                  <div>
                    <dt>Quota window</dt>
                    <dd>{`Example · ${inspected.quotaWindow}`}</dd>
                  </div>
                  <div>
                    <dt>Gate · what blocks and why</dt>
                    <dd>
                      <span className={`${styles.stateWord} ${toneClass(inspected.gateTone)}`}>
                        <span aria-hidden="true">{inspected.gateGlyph}</span> {inspected.gateWord}
                      </span>
                      {` · ${inspected.gateWhy}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Update state</dt>
                    <dd>{`${inspected.updateWord} · status only`}</dd>
                  </div>
                </dl>
                <p className={styles.note}>
                  Update state is status only. No install, update or rollback control exists on this
                  screen.
                </p>
                <p className={styles.note}>
                  No approval control exists on this screen. Approval belongs to its own gate.
                </p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.plainBtn}
                    data-testid="g09-inspector-close"
                    onClick={closeInspector}
                  >
                    Close details
                  </button>
                  <p className={styles.scopeText}>
                    Esc closes details. Focus stays on the selected row.
                  </p>
                </div>
              </aside>
            ) : null}
          </div>
        </>
      ) : stateInfo ? (
        <>
          <div
            className={styles.stateCard}
            data-testid="g09-state"
            data-state={dataState}
            role={dataState === 'denied' ? 'alert' : 'status'}
          >
            <h2 className={styles.panelTitle}>{stateInfo.heading}</h2>
            <p className={styles.bodyCopy}>{stateInfo.body}</p>
            <p className={styles.metaLine}>{stateInfo.source}</p>
          </div>
          {dataState === 'denied' ? (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="g09-open-connections"
                onClick={openConnections}
              >
                Open Connections
              </button>
              <p className={styles.scopeText}>
                Opens Connections · no permission change.
              </p>
            </div>
          ) : dataState === 'unavailable' ? (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="g09-open-system"
                onClick={() => selectEngineTab('system')}
              >
                Open System
              </button>
              <p className={styles.scopeText}>Opens System · static snapshot only.</p>
            </div>
          ) : (
            readControls
          )}
        </>
      ) : null}
    </div>
  );
}
