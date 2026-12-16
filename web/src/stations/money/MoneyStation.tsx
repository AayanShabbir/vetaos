import { useMemo } from 'react';
import {
  StationPage,
  StationRegion,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';

export interface MoneyStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type MoneyPaneId = 'stocks' | 'budget' | 'paper';

const SOURCE = 'Alpaca paper (unverified)';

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

function normalizeMoneyPane(raw: string | undefined): MoneyPaneId {
  const value = (raw ?? '').toLowerCase();
  if (value === 'budget') return 'budget';
  if (value === 'paper' || value === 'papertrade') return 'paper';
  return 'stocks';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Alpaca paper (unverified) denied this read. No watchlist, budget, or paper portfolio is shown, and no cached fallback is used.';
  }
  if (state === 'empty') {
    return `Alpaca paper (unverified) returned no ${noun}.`;
  }
  return 'Alpaca paper (unverified) is not connected in this build. This station is read only and makes no trades.';
}

/** Money on Jupiter: read-only station shell with honest unavailable, empty, and denied states. */
export function MoneyStation({ readState }: MoneyStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeMoneyPane(activeSubTabs.money);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel = stationStateLabel(state === 'unavailable' ? 'unavailable' : state);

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
      <StationRegion title={meta.title} description={meta.description}>
        <StationStateView
          state={state}
          source={SOURCE}
          stateLabel={stateLabel}
          region={pane}
          testId={`money-${pane}-state`}
          body={stateBody(state, meta.noun)}
        />
      </StationRegion>
    </StationPage>
  );
}
