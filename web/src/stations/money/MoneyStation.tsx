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
import styles from './MoneyStation.module.css';

export interface MoneyStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type MoneyPaneId = 'stocks' | 'budget' | 'paper';

const SOURCE = 'Alpaca paper (unverified)';
const EXAMPLE_SOURCE = 'Example fixture · no source connected';
const EXAMPLE_STATUS = 'Example data · Not live / Not probed';
const NO_TRANSPORT_NOTE = 'No read transport exists in this build. State is unchanged.';

const TABS: readonly { id: MoneyPaneId; label: string }[] = [
  { id: 'stocks', label: 'Stocks' },
  { id: 'budget', label: 'Budget' },
  { id: 'paper', label: 'Paper' },
];

const PANES: Record<MoneyPaneId, { title: string; description: string; noun: string }> = {
  stocks: {
    title: 'Watchlist',
    description: 'Symbols and quotes from the paper account.',
    noun: 'quotes',
  },
  budget: {
    title: 'Budget',
    description: 'Spending categories from the paper account.',
    noun: 'budget rows',
  },
  paper: {
    title: 'Paper portfolio',
    description: 'Positions and cash in the Alpaca paper account.',
    noun: 'positions',
  },
};

/** Anonymized watchlist fixtures. No tickers, prices, balances, or live reads. */
const WATCHLIST: readonly { id: string; index: string; title: string }[] = [
  { id: 'broad-index', index: '01', title: 'Broad market index fund' },
  { id: 'technology', index: '02', title: 'Technology sector fund' },
  { id: 'treasury', index: '03', title: 'Short-term Treasury fund' },
  { id: 'dividend', index: '04', title: 'Dividend income fund' },
];

function normalizeMoneyPane(raw: string | undefined): MoneyPaneId {
  const value = (raw ?? '').toLowerCase();
  if (value === 'budget') return 'budget';
  if (value === 'paper' || value === 'papertrade') return 'paper';
  return 'stocks';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Simulated example denied state. No read transport exists in this build, so no broker denied this read. No watchlist, budget, or paper portfolio is shown, and no cached fallback is shown.';
  }
  if (state === 'empty') {
    return `Simulated example empty state. No read transport exists in this build, so no broker returned data. No ${noun} are shown.`;
  }
  return 'Alpaca paper (unverified) is not connected in this build. This station is read only and makes no trades.';
}

/** Money on Jupiter: read-only station shell with honest unavailable, empty, and denied states. */
export function MoneyStation({ readState }: MoneyStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeMoneyPane(activeSubTabs.money);
  const isLocal = resolved === 'local' && pane === 'stocks';
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel =
    state === 'denied'
      ? 'Simulated denied · no read transport'
      : state === 'empty'
        ? 'Simulated empty · no read transport'
        : stationStateLabel(state);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const selectionKey = `${resolved}:${pane}`;
  const [selectionResolved, setSelectionResolved] = useState(selectionKey);
  const [recheckNote, setRecheckNote] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected = isLocal ? (WATCHLIST.find((item) => item.id === selectedId) ?? null) : null;

  // Reset on read-state or tab change so a hidden inspector never retains selection or captures Escape.
  if (selectionResolved !== selectionKey) {
    setSelectionResolved(selectionKey);
    setSelectedId(null);
    setPanelOpen(false);
    setRecheckNote(null);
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
    if (!isLocal || !panelOpen || !selectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [isLocal, panelOpen, selectedId]);

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = WATCHLIST.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = WATCHLIST[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const item = WATCHLIST[index];
      if (!item) return;
      setSelectedId(item.id);
      setPanelOpen(true);
    }
  };

  const routeButton = (
    <button
      type="button"
      className={styles.routeBtn}
      data-testid="money-route-connections"
      onClick={openConnections}
    >
      Settings, Connections
    </button>
  );

  const routeRow = (
    <p className={styles.routeLine}>
      <span className={styles.routeLabel}>Route</span> {routeButton}
    </p>
  );

  const isRecheck = isLocal || state === 'empty';
  const caption = isLocal
    ? 'Example fixture · no source connected. No order can be placed here.'
    : state === 'denied'
      ? 'No order can be placed here. Opening Connections shows the access route. It does not restore access.'
      : state === 'empty'
        ? 'Simulated example empty state. No read transport exists in this build. No order can be placed here.'
        : 'Alpaca paper (unverified) is not connected in this build. No order can be placed here.';

  const decision = (
    <div className={styles.decisionRow}>
      {isRecheck ? (
        <button
          type="button"
          className={styles.secondaryBtn}
          data-testid="money-recheck-paper"
          onClick={() => setRecheckNote(NO_TRANSPORT_NOTE)}
        >
          Recheck Alpaca paper
        </button>
      ) : (
        <button
          type="button"
          className={styles.primaryBtn}
          data-testid="money-open-connections"
          onClick={openConnections}
        >
          Open Connections
        </button>
      )}
      <p className={styles.actionScope} data-testid="money-scope-caption">
        {caption}
      </p>
      {recheckNote ? (
        <p className={styles.actionScope} role="status" data-testid="money-recheck-note">
          {recheckNote}
        </p>
      ) : null}
    </div>
  );

  return (
    <StationPage
      station="money"
      title="Money"
      lede="Watchlist, budget, and paper portfolio. Read only."
      tabs={tabs}
      activeTab={pane}
      onSelectTab={(id) => selectSubTab('money', id)}
      readState={resolved}
    >
      <StationRegion
        title={meta.title}
        description={
          isLocal
            ? 'Example fixture watchlist · no source connected.'
            : state === 'empty'
              ? 'Simulated empty state · no read transport.'
              : meta.description
        }
      >
        {isLocal ? (
          <>
            <section
              className={styles.sourcePanel}
              data-testid="money-source-panel"
              aria-label="Source"
            >
              <div className={styles.sourceTop}>
                <div>
                  <p className={styles.eyebrow}>Source</p>
                  <h3 className={styles.panelTitle}>{EXAMPLE_SOURCE}</h3>
                </div>
                <span className={styles.rowChip}>Example data</span>
              </div>
              <p className={styles.stateLine}>
                <span className={styles.statusDot} aria-hidden="true" />
                {EXAMPLE_STATUS}
              </p>
              <p className={styles.accountLine} data-testid="money-account-line">
                <span>Example paper account · Read only</span>
                <span>{EXAMPLE_SOURCE}</span>
              </p>
              <p className={styles.bodyCopy}>
                These watchlist rows and the account line are an example fixture. No source is
                connected in this build, and no balance or equity is shown.
              </p>
              <dl className={styles.kv}>
                <div className={styles.kvRow}>
                  <dt>Price origin</dt>
                  <dd>UNKNOWN</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Cutoff</dt>
                  <dd>UNKNOWN</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Route</dt>
                  <dd>{routeButton}</dd>
                </div>
              </dl>
              <SourceLabel
                source={EXAMPLE_SOURCE}
                stateLabel={EXAMPLE_STATUS}
                region={pane}
                testId={`money-${pane}-source`}
                age={null}
              />
            </section>
            {decision}
            <p className={styles.rowsProvenance}>Sources: Example data</p>
            <div className={styles.listHead}>
              <span className={styles.listTitle}>Watchlist</span>
              <span className={styles.listCue} data-testid="money-watchlist-cue">
                Scroll for 1 more
              </span>
            </div>
            <ul className={styles.rows} data-testid="money-watchlist" aria-label="Example watchlist">
              {WATCHLIST.map((item, index) => {
                const isSelected = selectedId === item.id;
                const tabStop = isSelected || (!selectedId && index === 0);
                return (
                  <li key={item.id} className={styles.row} data-testid={`money-row-${item.id}`}>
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
                      <span className={styles.rowIndex}>{item.index}</span>
                      <span className={styles.rowChip}>Example</span>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowMeta}>Not probed</span>
                      <span className={styles.rowGo} aria-hidden="true">
                        ›
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {selected && panelOpen ? (
              <aside
                className={styles.inspector}
                aria-labelledby="money-inspector-title"
                data-testid="money-inspector"
              >
                <p className={styles.eyebrow}>Selected row</p>
                <h3 id="money-inspector-title" className={styles.inspectorTitle}>
                  {selected.title}
                </h3>
                <p className={styles.bodyCopy}>Read only · No order can be placed here.</p>
                <dl className={styles.kv}>
                  <div className={styles.kvRow}>
                    <dt>Provenance</dt>
                    <dd>Example data</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Price time</dt>
                    <dd>Not probed</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Price origin</dt>
                    <dd>UNKNOWN</dd>
                  </div>
                  <div className={styles.kvRow}>
                    <dt>Cutoff</dt>
                    <dd>UNKNOWN</dd>
                  </div>
                </dl>
                <p className={styles.bodyCopy}>
                  Order path: None. This station cannot place orders.
                </p>
                <p className={styles.bodyCopy}>
                  Selection updates this inspector only.
                </p>
                <div className={styles.decisionRow}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    data-testid="money-inspector-close"
                    onClick={closeDetails}
                  >
                    Close details
                  </button>
                  <p className={styles.actionScope}>
                    Esc closes details. Focus returns to the selected row.
                  </p>
                </div>
              </aside>
            ) : null}
          </>
        ) : (
          <>
            <StationStateView
              state={state}
              source={state === 'denied' || state === 'empty' ? EXAMPLE_SOURCE : SOURCE}
              stateLabel={stateLabel}
              region={pane}
              testId={`money-${pane}-state`}
              body={stateBody(state, meta.noun)}
            />
            {state === 'denied' ? (
              <p className={styles.bodyCopy} data-testid="money-denied-note">
                Simulated example denied state. No rows shown. No cached fallback.
              </p>
            ) : null}
            {routeRow}
            {decision}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
