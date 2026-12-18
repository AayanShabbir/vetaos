import { useEffect, useMemo } from 'react';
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
import {
  clearKnowledgeAnchor,
  focusKnowledgeAnchor,
  useKnowledgeSelection,
} from './knowledgeSelection';

export interface KnowledgeStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type KnowledgePaneId = 'graph' | 'outline' | 'properties';

const SOURCE = 'Savant Olympus';
const UNAVAILABLE = 'Unavailable · Olympus read port not built';

const TABS: readonly { id: KnowledgePaneId; label: string }[] = [
  { id: 'graph', label: 'Graph' },
  { id: 'outline', label: 'Outline' },
  { id: 'properties', label: 'Properties' },
];

const PANES: Record<KnowledgePaneId, { title: string; description: string; noun: string }> = {
  graph: {
    title: 'Olympus graph',
    description: 'Neighbours and links from the Savant Olympus read port.',
    noun: 'graph nodes',
  },
  outline: {
    title: 'Outline',
    description: 'Document outline from the Savant Olympus read port.',
    noun: 'outline rows',
  },
  properties: {
    title: 'Properties',
    description: 'Document properties from the Savant Olympus read port.',
    noun: 'properties',
  },
};

function normalizeKnowledgePane(raw: string | undefined): KnowledgePaneId {
  const value = (raw ?? '').toLowerCase();
  return value === 'outline' || value === 'properties' ? value : 'graph';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Savant Olympus denied this read. No graph, outline, or properties are shown, and no cached knowledge is used.';
  }
  if (state === 'empty') {
    return `Savant Olympus returned no ${noun}.`;
  }
  return 'The Savant Olympus read port is not built. No graph, outline, or properties are shown, and no mock knowledge is presented as real.';
}

/** Knowledge on Saturn: honest Olympus shell; the Savant Olympus read port is not built in B7. */
export function KnowledgeStation({ isExiting, readState }: KnowledgeStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const { selectedId } = useKnowledgeSelection();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeKnowledgePane(activeSubTabs.knowledge);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel = stationStateLabel(
    state === 'unavailable' ? 'unavailable' : state,
    UNAVAILABLE,
  );

  useEffect(() => {
    if (isExiting) return;
    focusKnowledgeAnchor(selectedId);
  }, [isExiting, selectedId]);

  useEffect(() => {
    if (isExiting) return;
    document.querySelector<HTMLElement>('[data-testid="knowledge-back"]')?.focus();
  }, [isExiting]);

  useEffect(() => () => clearKnowledgeAnchor(), []);

  return (
    <StationPage
      station="knowledge"
      title="Knowledge"
      lede="Direct Savant Olympus view. Read only. Notes live in Obsidian."
      tabs={tabs}
      activeTab={pane}
      onSelectTab={(id) => selectSubTab('knowledge', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        <StationStateView
          state={state}
          source={SOURCE}
          stateLabel={stateLabel}
          region={pane}
          testId={`knowledge-${pane}-state`}
          body={stateBody(state, meta.noun)}
        />
        <p data-testid="knowledge-obsidian-note">Notes live in Obsidian. VetaOS stores no notes.</p>
      </StationRegion>
    </StationPage>
  );
}
