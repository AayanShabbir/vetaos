import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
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
import {
  clearKnowledgeAnchor,
  focusKnowledgeAnchor,
  useKnowledgeSelection,
} from './knowledgeSelection';
import { resolveKnowledgeScope } from './knowledgeScope';
import styles from './KnowledgeStation.module.css';

export interface KnowledgeStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
  /** Selected workspace name. Unknown (default) withholds example rows. */
  selectedWorkspace?: string | null;
  /** Requested source workspace for the Olympus scope. */
  sourceWorkspace?: string;
}

type KnowledgePaneId = 'search' | 'graph' | 'outline' | 'properties';

const SOURCE = 'Savant Olympus';
const UNAVAILABLE = 'Unavailable · Olympus read port not built';
const SOURCE_WORKSPACE = 'Veta OS';
const EXAMPLE_STATUS = 'Example data · Not live / Not probed';
const NO_TRANSPORT_NOTE = 'No read transport exists in this build. State is unchanged.';

interface KnowledgeItem {
  id: string;
  label: string;
  readerTitle: string;
  body: string;
  meta?: string;
  group?: string;
}

const TABS: readonly { id: KnowledgePaneId; label: string }[] = [
  { id: 'search', label: 'Search' },
  { id: 'graph', label: 'Graph' },
  { id: 'outline', label: 'Outline' },
  { id: 'properties', label: 'Properties' },
];

const PANES: Record<KnowledgePaneId, { title: string; description: string; noun: string }> = {
  search: {
    title: 'Search',
    description: 'Search example notes from the Savant Olympus read port.',
    noun: 'search results',
  },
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

const SEARCH_GROUPS: readonly { type: string; titles: readonly string[] }[] = [
  { type: 'Decision', titles: ['Keep notes in Obsidian', 'Cap the graph at 30 nodes'] },
  { type: 'Project', titles: ['Coastal estuary study', 'Estuary sensor log'] },
  { type: 'Note', titles: ['Sediment budget notes', 'Estuary field data'] },
];

const GRAPH_LABELS: readonly string[] = [
  'Summary',
  'Estuary',
  'Field data',
  'Sediment budget',
  'Method',
  'Tidal gauge',
  'Soil',
  'Lab report',
  'Open questions',
  'Links',
  'Coast',
  'Estuary sensor log',
  'Coastal estuary study',
  'Sample site',
  'Core sample',
  'Grain size',
  'Organic matter',
  'Lab method',
  'Tide table',
  'Weather log',
  'Field notes',
  'Data dictionary',
];

const OUTLINE_SECTIONS: readonly string[] = [
  'Summary',
  'Field data',
  'Sediment budget',
  'Method',
  'Open questions',
  'Links',
];

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const GRAPH_ITEMS: readonly KnowledgeItem[] = GRAPH_LABELS.map((label) => ({
  id: `node-${slug(label)}`,
  label,
  readerTitle: label === 'Sediment budget' ? 'Sediment budget notes' : label,
  body: `Example graph node: ${label}. 22 of 30 nodes shown. Example data for layout only. Never accepted as live.`,
  meta: 'Example node',
}));

const OUTLINE_ITEMS: readonly KnowledgeItem[] = OUTLINE_SECTIONS.map((label) => ({
  id: `section-${slug(label)}`,
  label,
  readerTitle: 'Sediment budget notes',
  body: `Example section: ${label}. Fixture content for layout only. Never accepted as live.`,
  meta: 'Example note',
}));

// Fixture override for tests and the gallery. It is a scope filter, not authorization: no live data exists in this build.
function resolveWorkspaceProp(prop: string | null | undefined): string | null {
  if (prop !== undefined) return prop;
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('workspace');
    if (raw && raw.trim()) return raw;
  }
  return null;
}

function normalizeKnowledgePane(raw: string | undefined): KnowledgePaneId {
  const value = (raw ?? '').toLowerCase();
  if (value === 'search' || value === 'outline' || value === 'properties') return value;
  return 'graph';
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

/** Knowledge on Saturn: honest Olympus shell with a read-only Example slice gated by workspace scope. */
export function KnowledgeStation({
  isExiting,
  readState,
  selectedWorkspace,
  sourceWorkspace = SOURCE_WORKSPACE,
}: KnowledgeStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const { selectedId: anchorSelectionId } = useKnowledgeSelection();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeKnowledgePane(activeSubTabs.knowledge);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel = stationStateLabel(
    state === 'unavailable' ? 'unavailable' : state,
    UNAVAILABLE,
  );
  const isLocal = resolved === 'local';
  const workspace = resolveWorkspaceProp(selectedWorkspace);
  const scope = resolveKnowledgeScope(workspace, sourceWorkspace);
  const showExamples = isLocal && scope === 'match';

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [recheckNote, setRecheckNote] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selectionKey = `${resolved}:${pane}:${scope}:${workspace ?? ''}`;
  const [selectionResolved, setSelectionResolved] = useState(selectionKey);

  // Reset on read-state, tab or scope change so hidden rows never retain selection or capture Escape.
  if (selectionResolved !== selectionKey) {
    setSelectionResolved(selectionKey);
    setSelectedId(null);
    setPanelOpen(false);
    setSearchQuery('');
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

  const query = searchQuery.trim().toLowerCase();
  const searchItems: KnowledgeItem[] = SEARCH_GROUPS.flatMap((group) =>
    group.titles
      .filter((title) => !query || title.toLowerCase().includes(query))
      .map((title) => ({
        id: `result-${slug(title)}`,
        label: title,
        readerTitle: title,
        body: `Example ${group.type.toLowerCase()} result: ${title}. Fixture content for layout only. Never accepted as live.`,
        group: group.type,
      })),
  );
  const filteredGroups = SEARCH_GROUPS.filter((group) =>
    searchItems.some((item) => item.group === group.type),
  );

  const currentItems =
    pane === 'search'
      ? searchItems
      : pane === 'graph'
        ? GRAPH_ITEMS
        : pane === 'outline'
          ? OUTLINE_ITEMS
          : [];
  const selected = showExamples
    ? (currentItems.find((item) => item.id === selectedId) ?? null)
    : null;

  useEffect(() => {
    if (isExiting) return;
    focusKnowledgeAnchor(anchorSelectionId);
  }, [isExiting, anchorSelectionId]);

  useEffect(() => {
    if (isExiting) return;
    document.querySelector<HTMLElement>('[data-testid="knowledge-back"]')?.focus();
  }, [isExiting]);

  useEffect(() => () => clearKnowledgeAnchor(), []);

  useEffect(() => {
    if (!showExamples || !panelOpen || !selectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [showExamples, panelOpen, selectedId]);

  const handleItemKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
    items: readonly KnowledgeItem[],
  ) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = items.length - 1;
      if (last < 0) return;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = items[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const item = items[index];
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
        data-testid="knowledge-route-connections"
        onClick={openConnections}
      >
        Settings, Connections
      </button>
    </p>
  );

  const obsidianNote = (
    <p data-testid="knowledge-obsidian-note">Notes live in Obsidian. VetaOS stores no notes.</p>
  );

  const renderItem = (item: KnowledgeItem, index: number, items: readonly KnowledgeItem[]) => {
    const isSelected = selectedId === item.id;
    const tabStop = isSelected || (!selectedId && index === 0);
    return (
      <li key={item.id}>
        <button
          type="button"
          ref={(element) => {
            rowRefs.current[item.id] = element;
          }}
          className={`${styles.rowBtn} ${isSelected ? styles.rowSelected : ''}`}
          data-testid={`knowledge-item-${item.id}`}
          tabIndex={tabStop ? 0 : -1}
          aria-current={isSelected ? 'true' : undefined}
          onClick={() => {
            setSelectedId(item.id);
            setPanelOpen(true);
          }}
          onKeyDown={(event) => handleItemKeyDown(event, index, items)}
        >
          <span className={styles.rowChip}>Example</span>
          <span className={styles.rowTitle}>{item.label}</span>
          {item.meta ? <span className={styles.rowMeta}>{item.meta}</span> : null}
        </button>
      </li>
    );
  };

  const localPanels = (
    <>
      {pane === 'search' ? (
        <section className={styles.panel} data-testid="knowledge-search-panel" aria-label="Search">
          <form
            className={styles.searchForm}
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
            }}
          >
            <input
              className={styles.searchInput}
              data-testid="knowledge-search-input"
              type="search"
              value={searchQuery}
              aria-label="Search knowledge"
              placeholder="Search example notes"
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <button type="submit" className={styles.secondaryBtn} data-testid="knowledge-search-button">
              Search
            </button>
          </form>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Results</h3>
            <span className={styles.chip}>Example results</span>
          </div>
          <p className={styles.bodyCopy} data-testid="knowledge-search-provenance">
            Example results are fixture content for layout only. Never accepted as live.
          </p>
          {searchItems.length === 0 ? (
            <p className={styles.bodyCopy} data-testid="knowledge-search-empty">
              No example results match this query.
            </p>
          ) : (
            <div data-testid="knowledge-search-results">
              {filteredGroups.map((group) => (
                <section key={group.type} aria-label={group.type}>
                  <h4 className={styles.groupTitle}>{group.type}</h4>
                  <ul className={styles.rows}>
                    {searchItems
                      .filter((item) => item.group === group.type)
                      .map((item) => renderItem(item, searchItems.indexOf(item), searchItems))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {pane === 'graph' ? (
        <section className={styles.panel} data-testid="knowledge-graph-nodes" aria-label="Example graph">
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Example graph</h3>
            <span className={styles.chip} data-testid="knowledge-graph-cap">
              22 of 30 nodes
            </span>
          </div>
          <p className={styles.bodyCopy}>Example graph · cap 30 nodes · Example data.</p>
          <ul className={styles.rows} aria-label="Example graph nodes">
            {GRAPH_ITEMS.map((item, index) => renderItem(item, index, GRAPH_ITEMS))}
          </ul>
        </section>
      ) : null}

      {pane === 'outline' ? (
        <section className={styles.panel} data-testid="knowledge-outline-panel">
          <h3 className={styles.panelTitle}>Sediment budget notes</h3>
          <p className={styles.bodyCopy}>Example note · 6 sections · Example data</p>
          <ul className={styles.rows} data-testid="knowledge-outline-sections">
            {OUTLINE_ITEMS.map((item, index) => renderItem(item, index, OUTLINE_ITEMS))}
          </ul>
        </section>
      ) : null}

      {pane === 'properties' ? (
        <section className={styles.panel} data-testid="knowledge-properties-panel">
          <dl className={styles.kv}>
            <div className={styles.kvRow}>
              <dt>Type</dt>
              <dd>Example note</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>Source</dt>
              <dd>{SOURCE} · post-X1 target</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>Links</dt>
              <dd>2 links · Example data</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>Updated</dt>
              <dd>Example clock 13:40</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>Scope</dt>
              <dd>{sourceWorkspace}</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>Graph</dt>
              <dd>22 of 30 nodes</dd>
            </div>
          </dl>
          <p className={styles.bodyCopy}>Read-only properties. Example data.</p>
        </section>
      ) : null}

      {selected && panelOpen && pane !== 'properties' ? (
        <aside
          className={styles.reader}
          aria-labelledby="knowledge-reader-title"
          data-testid="knowledge-reader"
        >
          <p className={styles.eyebrow}>Reader</p>
          <h3 id="knowledge-reader-title" className={styles.readerTitle}>
            {selected.readerTitle}
          </h3>
          <p className={styles.readerMeta}>Example data · post-X1 target · read only</p>
          <p className={styles.bodyCopy}>{selected.body}</p>
          <div className={styles.decisionRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              data-testid="knowledge-reader-close"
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
  );

  if (isLocal && !showExamples) {
    const mismatch = scope === 'mismatch';
    const selectedName = (workspace ?? '').trim();
    const chipWord = mismatch ? 'Workspace mismatch' : 'Workspace unknown';
    const reason = mismatch ? 'Wrong workspace' : 'Workspace unknown';
    const heading = mismatch ? 'Workspace mismatch' : 'Workspace not confirmed';
    const copy = mismatch
      ? `Selected workspace ${selectedName} does not match requested source workspace ${sourceWorkspace}. Results are withheld.`
      : `No selected workspace is confirmed for the ${sourceWorkspace} source scope. Results are withheld.`;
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
          <section
            className={styles.sourcePanel}
            data-testid="knowledge-source-panel"
            aria-label="Source"
          >
            <p className={styles.eyebrow}>Source</p>
            <h3 className={styles.panelTitle}>{SOURCE}</h3>
            <dl className={styles.kv}>
              <div className={styles.kvRow}>
                <dt>Last sync</dt>
                <dd>UNKNOWN</dd>
              </div>
              <div className={styles.kvRow}>
                <dt>Reason</dt>
                <dd>{reason}</dd>
              </div>
              <div className={styles.kvRow}>
                <dt>Route</dt>
                <dd>{routeRow}</dd>
              </div>
            </dl>
            <SourceLabel
              source={SOURCE}
              stateLabel={`${chipWord} · Results withheld`}
              region={pane}
              testId={`knowledge-${pane}-source`}
              age={null}
            />
          </section>
          <div className={styles.withheld} role="alert" data-testid="knowledge-scope-withheld">
            <p className={styles.chipRow}>
              <span className={styles.chip}>
                <span aria-hidden="true">▲</span> {chipWord}
              </span>
              <span className={styles.chip}>
                <span aria-hidden="true">▲</span> {reason}
              </span>
              <span className={styles.chip}>
                <span aria-hidden="true">▲</span> Results withheld
              </span>
            </p>
            <h3 className={styles.readerTitle}>{heading}</h3>
            <p className={styles.bodyCopy}>{copy}</p>
            <p className={styles.bodyCopy} data-testid="knowledge-withheld-meta">
              Rows shown: none · Counts shown: none.
            </p>
            <div className={styles.decisionRow}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="knowledge-change-scope"
                onClick={openConnections}
              >
                Change scope
              </button>
              <p className={styles.actionScope}>
                Opens Workspace scope in Settings, Connections. It does not change access.
              </p>
            </div>
          </div>
          {obsidianNote}
        </StationRegion>
      </StationPage>
    );
  }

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
        {showExamples ? (
          <>
            <section
              className={styles.sourcePanel}
              data-testid="knowledge-source-panel"
              aria-label="Source"
            >
              <div className={styles.panelHead}>
                <div>
                  <p className={styles.eyebrow}>Source</p>
                  <h3 className={styles.panelTitle}>{SOURCE}</h3>
                </div>
                <span className={styles.chip}>Example data</span>
              </div>
              <p className={styles.stateLine}>
                <span aria-hidden="true">◇</span> {EXAMPLE_STATUS}
              </p>
              <dl className={styles.kv}>
                <div className={styles.kvRow}>
                  <dt>Last sync</dt>
                  <dd>Not probed</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Reason</dt>
                  <dd>X1 not live</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Scope</dt>
                  <dd>{sourceWorkspace}</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Route</dt>
                  <dd>{routeRow}</dd>
                </div>
              </dl>
              <SourceLabel
                source={SOURCE}
                stateLabel={EXAMPLE_STATUS}
                region={pane}
                testId={`knowledge-${pane}-source`}
                age={null}
              />
            </section>
            <div className={styles.decisionRow}>
              <button
                type="button"
                className={styles.secondaryBtn}
                data-testid="knowledge-recheck-olympus"
                onClick={() => setRecheckNote(NO_TRANSPORT_NOTE)}
              >
                Recheck Olympus
              </button>
              <p className={styles.actionScope}>
                No read transport exists in this build. Nothing is written to Olympus.
              </p>
              {recheckNote ? (
                <p className={styles.actionScope} role="status" data-testid="knowledge-recheck-note">
                  {recheckNote}
                </p>
              ) : null}
            </div>
            {localPanels}
            {obsidianNote}
          </>
        ) : (
          <>
            <StationStateView
              state={state}
              source={SOURCE}
              stateLabel={stateLabel}
              region={pane}
              testId={`knowledge-${pane}-state`}
              body={stateBody(state, meta.noun)}
            />
            {state === 'denied' ? (
              <p className={styles.bodyCopy} data-testid="knowledge-denied-cleared">
                No rows or cached fragments are shown.
              </p>
            ) : null}
            {routeRow}
            <div className={styles.decisionRow}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="knowledge-open-connections"
                onClick={openConnections}
              >
                Open Connections
              </button>
              <p className={styles.actionScope} data-testid="knowledge-scope-caption">
                {state === 'denied'
                  ? 'Opening Connections shows the access route. It does not change Olympus permissions.'
                  : 'Opening Connections shows the Olympus read route. Nothing installs on mount.'}
              </p>
            </div>
            {obsidianNote}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
