import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { pressAction, registerActions, type NamedAction } from '../../actions/namedActions';
import { BigNumber, Panel, Spark, Truth, whole, type Source } from '../../components/deck';
import { Btn, DataTable, Meta, Segments, StateChip } from '../../components/kit/kit';
import {
  SourceLabel,
  StationPage,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';
import { BudgetLadder, SubscriptionRadar } from './Budget';
import { EquityHero } from './EquityHero';
import { MovedToday, Treemap } from './Holdings';
import { limitVerdict, monthEnd, moved } from './model';
import { MonthHero } from './MonthHero';
import {
  BUDGET,
  CASH,
  MONTH,
  POSITIONS,
  SPENT_BY_DAY,
  SUBSCRIPTIONS,
  UNIT,
  sampleEquity,
} from './sample';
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

const RANGES = ['30', '60', '120'] as const;
type Range = (typeof RANGES)[number];

const HELD = POSITIONS.reduce((sum, item) => sum + item.value, CASH);
const EQUITY = sampleEquity(
  Math.round(HELD - POSITIONS.reduce((sum, item) => sum + moved(item), 0)),
  HELD,
);
const MONTH_END = monthEnd(BUDGET, MONTH.day, MONTH.days);

const SAMPLE: Source = { state: 'sample', asOf: null };

interface LedgerRow {
  id: string;
  label: string;
  about: string;
  value: number;
  /** Null where a move has no meaning, as for cash. */
  today: number | null;
  since: number | null;
}

const YESTERDAY = EQUITY[EQUITY.length - 2]!;

/** The positions, then cash and the sum, so that the shares add up to the whole account. */
const LEDGER: readonly LedgerRow[] = [
  ...POSITIONS,
  { id: 'cash', label: 'CASH', about: 'Not invested', value: CASH, today: null, since: null },
  {
    id: 'all',
    label: 'ALL',
    about: 'The whole account',
    value: HELD,
    today: (HELD / YESTERDAY - 1) * 100,
    since: null,
  },
];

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

function stateBody(state: StationDataState): string {
  if (state === 'denied') {
    return 'Simulated example denied state. No read transport exists in this build, so no broker denied this read.';
  }
  if (state === 'empty') {
    return 'Simulated example empty state. No read transport exists in this build, so no broker returned data.';
  }
  return 'Not connected in this build. Read only, no trades. Every figure below is made up. No cached values are shown.';
}

/** Money: the account line, what is held, what moved and where the month ends. Read only. */
export function MoneyStation({ readState }: MoneyStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeMoneyPane(activeSubTabs.money);
  const isLocal = resolved === 'local' && pane === 'stocks';
  const stateLabel =
    state === 'denied'
      ? 'Simulated denied · no read transport'
      : state === 'empty'
        ? 'Simulated empty · no read transport'
        : stationStateLabel(state);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [position, setPosition] = useState<string | null>(null);
  const [range, setRange] = useState<Range>('120');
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
    setPosition(null);
    setRecheckNote(null);
  }

  const actions = useMemo(() => {
    const openConnections: NamedAction = {
      name: 'money.openConnections',
      label: () => 'Open Settings, Connections',
      run: () => {
        selectSubTab('settings', 'connections');
        selectStation('settings');
      },
    };
    const recheck: NamedAction = {
      name: 'money.recheck',
      label: () => 'Check the paper account again',
      run: () => setRecheckNote(NO_TRANSPORT_NOTE),
    };
    const point: NamedAction = {
      name: 'money.point',
      label: (id) => `Show the position ${id}, or let it go`,
      blocked: (id) => (POSITIONS.some((item) => item.id === id) ? null : `no position "${id}"`),
      run: (id) => setPosition((old) => (old === id ? null : id)),
    };
    const show: NamedAction = {
      name: 'money.range',
      label: (count) => `Show the last ${count} sessions`,
      blocked: (count) => (RANGES.some((item) => item === count) ? null : `no range "${count}"`),
      run: (count) => setRange(count as Range),
    };
    return { openConnections, recheck, point, show };
  }, [selectStation, selectSubTab]);

  useEffect(() => registerActions(Object.values(actions)), [actions]);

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

  const known = state === 'unavailable';
  const source: Source = known
    ? SAMPLE
    : {
        state: 'unknown',
        asOf: null,
        reason:
          state === 'denied' ? 'the read was denied (simulated)' : 'nothing came back (simulated)',
      };
  const positions = known ? POSITIONS : null;
  const budget = known ? BUDGET : null;

  const routeButton = (
    <Btn
      variant="quiet"
      className={styles.route}
      data-testid="money-route-connections"
      action={actions.openConnections}
    >
      Settings, Connections
    </Btn>
  );

  const isRecheck = isLocal || state === 'empty';
  const caption = isLocal
    ? 'Example fixture · no source connected. No order can be placed here.'
    : 'No order can be placed here.';

  const decision = (
    <div className={styles.decision}>
      {isRecheck ? (
        <Btn data-testid="money-recheck-paper" action={actions.recheck}>
          Recheck Alpaca paper
        </Btn>
      ) : (
        <Btn data-testid="money-open-connections" action={actions.openConnections}>
          Open Connections
        </Btn>
      )}
      <p className={styles.caption} data-testid="money-scope-caption">
        {caption}
      </p>
      {recheckNote ? (
        <p className={styles.caption} role="status" data-testid="money-recheck-note">
          {recheckNote}
        </p>
      ) : null}
    </div>
  );

  const link = isLocal ? (
    <>
      <section className={styles.fixture} data-testid="money-source-panel" aria-label="Source">
        <div>
          <SourceLabel
            source={EXAMPLE_SOURCE}
            stateLabel={EXAMPLE_STATUS}
            region={pane}
            testId={`money-${pane}-source`}
            age={null}
          />
          <p className={styles.accountLine} data-testid="money-account-line">
            <span>Example paper account · Read only</span>
            <span>{EXAMPLE_SOURCE}</span>
          </p>
        </div>
        <div>
          <p>{EXAMPLE_STATUS}</p>
          <p className={styles.caption}>Every figure on this screen is made up.</p>
        </div>
        <dl className={styles.facts}>
          <div>
            <dt>Price origin</dt>
            <dd>UNKNOWN</dd>
          </div>
          <div>
            <dt>Cutoff</dt>
            <dd>UNKNOWN</dd>
          </div>
          <div>
            <dt>Route</dt>
            <dd>{routeButton}</dd>
          </div>
        </dl>
      </section>
      {decision}
    </>
  ) : (
    <>
      <div className={styles.linkState}>
        <StationStateView
          state={state}
          source={known ? SOURCE : EXAMPLE_SOURCE}
          stateLabel={stateLabel}
          region={pane}
          testId={`money-${pane}-state`}
          body={stateBody(state)}
        />
        {state === 'denied' ? (
          <p className={styles.caption} data-testid="money-denied-note">
            Simulated example denied state. No rows shown. No cached fallback. Connections cannot
            restore access.
          </p>
        ) : null}
      </div>
      <div className={styles.linkSide}>
        <Truth source={{ state: 'unknown', asOf: null, reason: 'never read' }} />
        {/* Elsewhere the main button already goes there. */}
        {isRecheck ? routeButton : null}
        {decision}
      </div>
    </>
  );

  const heldPanel = (hero?: boolean) => (
    <Panel title="Positions" source={source} hero={hero} className={styles.held}>
      <Treemap positions={positions} cash={CASH} chosen={position} action={actions.point} />
    </Panel>
  );
  const movedPanel = (
    <Panel title="What moved today" source={source} className={styles.moved}>
      <MovedToday positions={positions} chosen={position} />
    </Panel>
  );
  const subscriptionPanel = (
    <Panel title="Subscriptions" source={source} className={styles.subscriptions}>
      <SubscriptionRadar items={known ? SUBSCRIPTIONS : null} />
    </Panel>
  );
  const ladder = <BudgetLadder rows={budget} day={MONTH.day} days={MONTH.days} />;

  return (
    <div className={styles.ground}>
      <StationPage
        station="money"
        title="Money"
        lede="Watchlist, budget, and paper portfolio. Read only."
        tabs={TABS}
        activeTab={pane}
        onSelectTab={(id) => selectSubTab('money', id)}
        readState={resolved}
      >
        <div className={styles.deck} data-pane={pane} data-list={isLocal || undefined}>
          <div className={styles.link} data-state={state}>
            {link}
          </div>
          {pane === 'stocks' ? (
            <>
              <Panel title="Equity" source={source} hero className={styles.lead}>
                <EquityHero
                  source={source}
                  values={known ? EQUITY : null}
                  range={Number(range)}
                  controls={
                    <Segments
                      label="Sessions"
                      ariaLabel="Sessions in view"
                      options={RANGES.map((value) => ({ value, label: value }))}
                      value={range}
                      onSelect={(value) => pressAction(actions.show.name, value)}
                    />
                  }
                />
              </Panel>
              {heldPanel()}
              {selected && panelOpen ? null : movedPanel}
              <Panel title="Budget by category" source={source} className={styles.budget}>
                <div className={styles.month}>
                  <MonthFigure known={known} />
                  {ladder}
                </div>
              </Panel>
              {isLocal ? null : subscriptionPanel}
              {isLocal ? (
                <Panel title="Watchlist" source={SAMPLE} className={styles.watch}>
                  <ul
                    className={styles.rows}
                    data-testid="money-watchlist"
                    aria-label="Example watchlist"
                  >
                    {WATCHLIST.map((item, index) => {
                      const isSelected = selectedId === item.id;
                      const tabStop = isSelected || (!selectedId && index === 0);
                      return (
                        <li key={item.id} data-testid={`money-row-${item.id}`}>
                          <Btn
                            ref={(element) => {
                              rowRefs.current[item.id] = element;
                            }}
                            className={styles.row}
                            tabIndex={tabStop ? 0 : -1}
                            aria-current={isSelected ? 'true' : undefined}
                            onClick={() => {
                              setSelectedId(item.id);
                              setPanelOpen(true);
                            }}
                            onKeyDown={(event) => handleRowKeyDown(event, index)}
                          >
                            <span className={styles.rowIndex}>{item.index}</span>
                            <span className={styles.rowTitle}>{item.title}</span>
                            <span className={styles.rowMeta}>Example</span>
                            <span aria-hidden="true">›</span>
                          </Btn>
                        </li>
                      );
                    })}
                  </ul>
                  <p className={styles.cue} data-testid="money-watchlist-cue">
                    {WATCHLIST.length} of {WATCHLIST.length} shown. No price was read for any of
                    them.
                  </p>
                </Panel>
              ) : null}
              {selected && panelOpen ? (
                <Panel
                  title="Selected row"
                  source={{
                    state: 'unknown',
                    asOf: null,
                    reason: 'no price was read for this row',
                  }}
                  focused
                  className={styles.inspector}
                  data-testid="money-inspector"
                >
                  <div className={styles.inspectorHead}>
                    <h3 className={styles.inspectorTitle}>{selected.title}</h3>
                    <Btn data-testid="money-inspector-close" onClick={closeDetails}>
                      Close details
                    </Btn>
                  </div>
                  <dl className={styles.facts}>
                    <div>
                      <dt>Provenance</dt>
                      <dd>Example data</dd>
                    </div>
                    <div>
                      <dt>Price time</dt>
                      <dd>Not probed</dd>
                    </div>
                    <div>
                      <dt>Price origin</dt>
                      <dd>UNKNOWN</dd>
                    </div>
                    <div>
                      <dt>Cutoff</dt>
                      <dd>UNKNOWN</dd>
                    </div>
                  </dl>
                  <p className={styles.caption}>
                    Read only · No order can be placed here. Order path: None. This station cannot
                    place orders. Esc closes details.
                  </p>
                </Panel>
              ) : null}
            </>
          ) : null}
          {pane === 'budget' ? (
            <>
              <Panel title="This month" source={source} hero className={styles.lead}>
                <MonthHero
                  source={source}
                  spentByDay={known ? SPENT_BY_DAY : null}
                  days={MONTH.days}
                  month={known ? MONTH_END : null}
                />
              </Panel>
              <Panel title="Budget by category" source={source} className={styles.budget}>
                {ladder}
              </Panel>
              {subscriptionPanel}
            </>
          ) : null}
          {pane === 'paper' ? (
            <>
              {heldPanel(true)}
              {movedPanel}
              <Panel title="Account" source={source} className={styles.account}>
                <BigNumber
                  label="Equity now"
                  value={known ? HELD : null}
                  unit={UNIT}
                  change={
                    known ? { by: HELD - YESTERDAY, over: 'since the last close' } : undefined
                  }
                />
                <Spark
                  label={known ? `Last ${EQUITY.length} sessions` : 'Sessions'}
                  values={known ? EQUITY : []}
                  height={72}
                />
              </Panel>
              <Panel title="Ledger" source={source} className={styles.ledger}>
                {positions ? (
                  <DataTable
                    label="Positions"
                    rows={LEDGER}
                    rowKey={(row) => row.id}
                    rowProps={(row) => ({ 'data-row': row.id })}
                    columns={[
                      { key: 'name', label: 'Name', render: (row) => <span>{row.label}</span> },
                      {
                        key: 'about',
                        label: 'What it is',
                        render: (row) => <Meta>{row.about}</Meta>,
                      },
                      { key: 'value', label: UNIT, render: (row) => whole(row.value) },
                      {
                        key: 'share',
                        label: 'Share',
                        render: (row) => `${((row.value / HELD) * 100).toFixed(1)}%`,
                      },
                      { key: 'today', label: 'Today', render: (row) => signedPercent(row.today) },
                      {
                        key: 'since',
                        label: 'Since bought',
                        render: (row) => signedPercent(row.since),
                      },
                    ]}
                  />
                ) : (
                  <Meta>No rows shown.</Meta>
                )}
              </Panel>
            </>
          ) : null}
        </div>
      </StationPage>
    </div>
  );
}

const signedPercent = (value: number | null) =>
  value === null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;

function MonthFigure({ known }: { known: boolean }) {
  const month = known ? MONTH_END : null;
  const verdict = month ? limitVerdict(month) : null;
  return (
    <div className={styles.monthFigure}>
      <BigNumber
        label="At this pace the month ends at"
        value={month ? Math.round(month.end) : null}
        unit={UNIT}
      />
      {verdict ? <StateChip tone={verdict.tone}>{verdict.word}</StateChip> : null}
      {month ? (
        <Meta>
          {whole(month.spent)} of {whole(month.limit)} spent by day {MONTH.day}. Flexible spending
          goes on at {whole(month.daily)} a day; fixed bills count once.
        </Meta>
      ) : null}
    </div>
  );
}
