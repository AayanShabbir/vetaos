import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  SourceLabel,
  StationPage,
  StationRegion,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';
import styles from './FitnessStation.module.css';

export interface FitnessStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type FitnessPaneId = 'summary' | 'workouts' | 'trends';

const SOURCE = 'Hevy / MyFitnessPal / Fitdays';

const TABS: readonly { id: FitnessPaneId; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'workouts', label: 'Workouts' },
  { id: 'trends', label: 'Trends' },
];

const PANES: Record<FitnessPaneId, { title: string; description: string; noun: string }> = {
  summary: {
    title: 'Today',
    description: 'Training load, nutrition targets, and body metrics for today.',
    noun: 'daily summary records',
  },
  workouts: {
    title: 'Workouts',
    description: 'Workout history and routines from Hevy.',
    noun: 'workouts',
  },
  trends: {
    title: 'Trends',
    description: 'Weight and body-composition trends from Fitdays and MyFitnessPal.',
    noun: 'trend points',
  },
};

/** Source rows only. The build has no read probe, so every provider stays unverified. */
const PROVIDERS: readonly { id: string; tag: string }[] = [
  { id: 'hevy', tag: 'Hevy · Workouts' },
  { id: 'myfitnesspal', tag: 'MyFitnessPal · Nutrition' },
  { id: 'fitdays', tag: 'Fitdays · Body metrics' },
];

function normalizeFitnessPane(raw: string | undefined): FitnessPaneId {
  const value = (raw ?? '').toLowerCase();
  return value === 'workouts' || value === 'trends' ? value : 'summary';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Hevy / MyFitnessPal / Fitdays denied this read. No training, nutrition, or body metrics are shown, and no cached fallback is shown.';
  }
  if (state === 'empty') {
    return `Hevy / MyFitnessPal / Fitdays returned no ${noun}.`;
  }
  return 'Hevy / MyFitnessPal / Fitdays is not connected in this build. No training, nutrition, or body metrics are shown.';
}

/** Fitness on Venus: read-only fitness station shell with honest unavailable, empty, and denied states. */
export function FitnessStation({ readState }: FitnessStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState);
  const pane = normalizeFitnessPane(activeSubTabs.fitness);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const isLocal = resolved === 'local';
  const state: StationDataState = isLocal ? 'unavailable' : resolved;
  const stateLabel = stationStateLabel(state);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected = isLocal ? (PROVIDERS.find((item) => item.id === selectedId) ?? null) : null;

  // Reset on read-state change so denial or unavailable leaves no retained selection or inspector.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setSelectedId(null);
    setPanelOpen(false);
  }

  const openConnections = () => {
    selectSubTab('settings', 'connections');
    selectStation('settings');
  };

  const closeDetails = () => {
    setPanelOpen(false);
    if (selectedId) rowRefs.current[selectedId]?.focus();
  };

  useEffect(() => {
    if (!panelOpen || !selectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [panelOpen, selectedId]);

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = PROVIDERS.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = PROVIDERS[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const item = PROVIDERS[index];
      if (!item) return;
      setSelectedId(item.id);
      setPanelOpen(true);
    }
  };

  const routeRow = (
    <p className={styles.routeLine}>
      <span className={styles.routeLabel}>Route</span>{' '}
      <button
        type="button"
        className={styles.routeBtn}
        data-testid="fitness-route-connections"
        onClick={openConnections}
      >
        Settings, Connections
      </button>
    </p>
  );

  const decision = (caption: string) => (
    <div className={styles.decisionRow}>
      <button
        type="button"
        className={styles.primaryBtn}
        data-testid="fitness-open-connections"
        onClick={openConnections}
      >
        Open Connections
      </button>
      <p className={styles.actionScope} data-testid="fitness-scope-caption">
        {caption}
      </p>
    </div>
  );

  return (
    <StationPage
      station="fitness"
      title="Fitness"
      lede="Training, nutrition, and body metrics. Read only."
      tabs={tabs}
      activeTab={pane}
      onSelectTab={(id) => selectSubTab('fitness', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        {isLocal ? (
          <>
            <SourceLabel
              source={SOURCE}
              stateLabel="Unverified · not probed"
              region={pane}
              testId={`fitness-${pane}-source`}
            />
            <section className={styles.briefPanel} data-testid="fitness-brief" aria-label="Brief">
              <p className={styles.eyebrow}>Source</p>
              <h3 className={styles.panelTitle}>No source has been probed</h3>
              <p className={styles.bodyCopy}>
                Nothing is shown as today&apos;s training, nutrition, or body metrics. No training
                rings, targets, or readings are drawn until a read succeeds.
              </p>
            </section>
            <p className={styles.rowsProvenance} data-testid="fitness-sources-provenance">
              Sources: Example data
            </p>
            <ul
              className={styles.rows}
              data-testid="fitness-source-rows"
              aria-label="Example sources"
            >
              {PROVIDERS.map((item, index) => {
                const isSelected = selectedId === item.id;
                const tabStop = isSelected || (!selectedId && index === 0);
                return (
                  <li key={item.id} className={styles.row} data-testid={`fitness-row-${item.id}`}>
                    <button
                      type="button"
                      ref={(element) => {
                        rowRefs.current[item.id] = element;
                      }}
                      className={styles.rowBtn}
                      tabIndex={tabStop ? 0 : -1}
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => {
                        setSelectedId(item.id);
                        setPanelOpen(true);
                      }}
                      onKeyDown={(event) => handleRowKeyDown(event, index)}
                    >
                      <span className={styles.rowChip}>Example</span>
                      <span className={styles.rowTitle}>{item.tag}</span>
                      <span className={styles.rowState}>
                        <span aria-hidden="true">◇</span> Unverified
                      </span>
                      <span className={styles.rowMeta}>Last sync not probed</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {decision('Opening Connections shows the existing route. It never changes access.')}
            {selected && panelOpen ? (
              <aside
                className={styles.inspector}
                aria-labelledby="fitness-inspector-title"
                data-testid="fitness-inspector"
              >
                <p className={styles.eyebrow}>Selected source</p>
                <h3 id="fitness-inspector-title" className={styles.inspectorTitle}>
                  {selected.tag}
                </h3>
                <dl className={styles.kv}>
                  <div className={styles.kvRow}>
                    <dt>State</dt>
                    <dd>
                      <span aria-hidden="true">◇</span> Unverified
                    </dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Last sync</dt>
                    <dd>Not probed</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Reason</dt>
                    <dd>Not probed</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Freshness cutoff</dt>
                    <dd>UNKNOWN</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Route</dt>
                    <dd>
                      <button
                        type="button"
                        className={styles.routeBtn}
                        data-testid="fitness-inspector-route-connections"
                        onClick={openConnections}
                      >
                        Settings, Connections
                      </button>
                    </dd>
                  </div>
                </dl>
                <p className={styles.bodyCopy}>
                  What stays empty: no training, nutrition, or body metrics are shown until a read
                  succeeds. Source status is Example data, not a provider read.
                </p>
                <div className={styles.decisionRow}>
                  <button type="button" className={styles.secondaryBtn} onClick={closeDetails}>
                    Close details
                  </button>
                  <p className={styles.actionScope}>
                    Esc closes details. Focus stays on the selected row.
                  </p>
                </div>
              </aside>
            ) : null}
          </>
        ) : (
          <>
            <StationStateView
              state={state}
              source={SOURCE}
              stateLabel={stateLabel}
              region={pane}
              testId={`fitness-${pane}-state`}
              body={stateBody(state, meta.noun)}
            />
            {state === 'denied' ? (
              <p className={styles.bodyCopy} data-testid="fitness-denied-cleared">
                Access denied. No rows shown. No cached fallback.
              </p>
            ) : null}
            {routeRow}
            {state === 'denied'
              ? decision('Opening Connections shows the access route. It does not restore access.')
              : state === 'unavailable'
                ? decision(
                    'Opening Connections shows the existing route. It never changes access.',
                  )
                : null}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
