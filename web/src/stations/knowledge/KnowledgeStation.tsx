import { useEffect, useState, type ReactNode } from 'react';
import { ActionButton } from '../../actions/ActionButton';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Panel, type Source } from '../../components/deck';
import { Btn, KeyValue, Meta } from '../../components/kit/kit';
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
import { KnowledgeDeck, type KnowledgePane } from './KnowledgeDeck';
import { resolveKnowledgeScope } from './knowledgeScope';
import { clearTrail } from './knowledgeSelection';
import { ReadRoute } from './parts/ReadRoute';
import { ESTUARY_VAULT, SAMPLE_VAULT } from './sampleVault';
import { useWide } from '../engine/shared/useWide';
import type { Change, Vault } from './vault';
import styles from './KnowledgeStation.module.css';

export interface KnowledgeStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
  /** Selected workspace name. Unknown (default) withholds every row, of the examples and of the hub. */
  selectedWorkspace?: string | null;
  /** Requested source workspace for the Olympus scope. */
  sourceWorkspace?: string;
  /**
   * What the hub read from Savant and Trilium. Without it the screen shows its sample. It is withheld
   * like the examples until `selectedWorkspace` is the source workspace.
   */
  vault?: Vault;
  /** Sends one confirmed change through the hub. */
  onWrite?: (change: Change) => Promise<void>;
}

const SOURCE = 'Savant Olympus';
const UNAVAILABLE = 'Unavailable · Olympus read port not built';
const SOURCE_WORKSPACE = 'Veta OS';
const EXAMPLE_STATUS = 'Example data · Not live / Not probed';
const NO_TRANSPORT_NOTE = 'No read transport exists in this build. State is unchanged.';

const TABS: readonly { id: KnowledgePane; label: string }[] = [
  { id: 'search', label: 'Search' },
  { id: 'graph', label: 'Graph' },
  { id: 'outline', label: 'Outline' },
  { id: 'properties', label: 'Properties' },
];

const NOUNS: Record<KnowledgePane, string> = {
  search: 'search results',
  graph: 'graph nodes',
  outline: 'outline rows',
  properties: 'properties',
};

// URL readState is a test scenario seam only; it cannot enable the local example slice.
function resolveKnowledgeReadState(prop?: StationReadState): StationReadState {
  if (prop) return prop;
  const fromUrl = resolveStationReadState();
  return fromUrl === 'local' ? 'unavailable' : fromUrl;
}

function normalizeKnowledgePane(raw: string | undefined): KnowledgePane {
  const value = (raw ?? '').toLowerCase();
  if (value === 'search' || value === 'outline' || value === 'properties') return value;
  return 'graph';
}

const unknown = (reason: string): Source => ({ state: 'unknown', asOf: null, reason });

function syncTime({ asOf }: Source): string {
  const time = asOf === null ? NaN : Date.parse(asOf);
  return Number.isNaN(time)
    ? 'UNKNOWN'
    : `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Knowledge: the map of the notes, what they say about a question, and which ones need a look. */
export function KnowledgeStation({
  isExiting,
  readState,
  selectedWorkspace,
  sourceWorkspace = SOURCE_WORKSPACE,
  vault,
  onWrite,
}: KnowledgeStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const wide = useWide();
  const read = resolveKnowledgeReadState(readState);
  // A denied or empty read wins over notes that are still in memory.
  const refused = read === 'denied' || read === 'empty';
  const resolved = !vault || refused ? read : vault.notes.length ? 'local' : 'empty';
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeKnowledgePane(activeSubTabs.knowledge);
  const workspace = selectedWorkspace ?? null;
  const scope = resolveKnowledgeScope(workspace, sourceWorkspace);
  const isLocal = resolved === 'local';
  const withheld = (isLocal || (!!vault && !refused)) && scope !== 'match';
  const closed = state === 'denied' || state === 'empty' || withheld;
  const [rechecked, setRechecked] = useState(false);

  useEffect(() => {
    if (isExiting) return;
    document.querySelector<HTMLElement>('[data-testid="knowledge-back"]')?.focus();
  }, [isExiting]);

  // Nothing of a note stays behind when its source may no longer be read.
  useEffect(() => {
    if (closed) clearTrail();
  }, [closed]);

  const connections: NamedAction = {
    name: 'knowledge.openConnections',
    label: () => 'Open Settings, Connections',
    run: () => {
      selectSubTab('settings', 'connections');
      selectStation('settings');
    },
  };
  const recheck: NamedAction = {
    name: 'knowledge.recheck',
    label: () => 'Ask Savant Olympus again',
    blocked: () => (isLocal && !vault && !withheld ? null : NO_TRANSPORT_NOTE),
    run: () => setRechecked(true),
  };
  useEffect(() => (isExiting ? undefined : registerActions([connections, recheck])));

  const route = (
    <Btn variant="quiet" action={connections} data-testid="knowledge-route-connections">
      Settings, Connections
    </Btn>
  );
  const vaultNote = (
    <p className={styles.small} data-testid="knowledge-obsidian-note">
      Notes live in Trilium. VetaOS stores no notes.
    </p>
  );
  const label = (text: string, age?: null) => (
    <SourceLabel
      source={SOURCE}
      stateLabel={text}
      region={pane}
      testId={`knowledge-${pane}-source`}
      age={age}
    />
  );

  let body: ReactNode;
  if (closed) {
    const mismatch = scope === 'mismatch';
    const chipWord = mismatch ? 'Workspace mismatch' : 'Workspace unknown';
    const reason = mismatch ? 'Wrong workspace' : 'Workspace unknown';
    const truth = withheld
      ? unknown('results withheld until the workspace is right')
      : state === 'denied'
        ? unknown('Savant Olympus denied the read')
        : vault && !refused
          ? vault.source
          : unknown('Savant Olympus has nothing to show');
    // Zero only when the hub said so. In every other case there may be notes that cannot be seen here.
    const known = truth.state === 'unknown' ? 'UNKNOWN' : '0';
    body = (
      <div className={styles.closed}>
        <Panel hero title="Map of the notes" source={truth} className={styles.hero}>
          <ReadRoute stop={withheld ? 'withheld' : state === 'denied' ? 'denied' : 'empty'}>
            {withheld ? (
              <div role="alert" className={styles.withheld} data-testid="knowledge-scope-withheld">
                <p className={styles.chips}>
                  {[chipWord, reason, 'Results withheld'].map((text, i) => (
                    <span key={i}>
                      <span aria-hidden="true">◆</span> {text}
                    </span>
                  ))}
                </p>
                <h2>{mismatch ? 'Workspace mismatch' : 'Workspace not confirmed'}</h2>
                <p>
                  {mismatch
                    ? `Selected workspace ${(workspace ?? '').trim()} does not match requested source workspace ${sourceWorkspace}. Results are withheld.`
                    : `No selected workspace is confirmed for the ${sourceWorkspace} source scope. Results are withheld.`}
                </p>
                <p data-testid="knowledge-withheld-meta">Rows shown: none · Counts shown: none.</p>
                <Btn action={connections} data-testid="knowledge-change-scope">
                  Change scope
                </Btn>
                <p className={styles.small} data-testid="knowledge-change-scope-caption">
                  Opens Settings, Connections: a read-only source list with no workspace scope
                  control. It does not change access.
                </p>
              </div>
            ) : (
              <>
                <StationStateView
                  state={state}
                  source={SOURCE}
                  stateLabel={stationStateLabel(state, UNAVAILABLE)}
                  region={pane}
                  testId={`knowledge-${pane}-state`}
                  body={
                    state === 'denied'
                      ? 'Savant Olympus denied this read. No graph, outline, or properties are shown, and no cached knowledge is used.'
                      : `Savant Olympus returned no ${NOUNS[pane]}.`
                  }
                />
                {state === 'denied' ? (
                  <p data-testid="knowledge-denied-cleared">
                    No rows or cached fragments are shown.
                  </p>
                ) : null}
                <Btn action={connections} data-testid="knowledge-open-connections">
                  Open Connections
                </Btn>
                <p className={styles.small} data-testid="knowledge-scope-caption">
                  {state === 'denied'
                    ? 'Opening Connections shows the access route. It does not change Olympus permissions.'
                    : 'Opening Connections shows the Olympus read route. Nothing installs on mount.'}
                </p>
              </>
            )}
          </ReadRoute>
        </Panel>
        <Panel
          title="Source"
          source={truth}
          className={styles.fill}
          data-testid="knowledge-source-panel"
        >
          <KeyValue
            rows={[
              ['Read from', SOURCE],
              ['Last sync', vault && !refused && !withheld ? syncTime(vault.source) : 'UNKNOWN'],
              [
                'Reason',
                withheld ? reason : state === 'denied' ? 'Access denied' : 'Nothing returned',
              ],
              ['Route', route],
            ]}
          />
          <h3 className={styles.subject}>What this screen knows</h3>
          <KeyValue
            rows={['Notes', 'Links', 'To check', 'Decisions', 'Without links'].map(
              (name) => [name, known] as const,
            )}
          />
          {withheld ? label(`${chipWord} · Results withheld`, null) : null}
          {vaultNote}
        </Panel>
      </div>
    );
  } else if (isLocal) {
    const shown = vault ?? ESTUARY_VAULT;
    const sample = shown.source.state === 'sample';
    body = (
      <KnowledgeDeck
        key={`${shown.id}:${workspace ?? ''}`}
        vault={shown}
        pane={pane}
        wide={wide}
        live={!isExiting}
        onPane={(next) => selectSubTab('knowledge', next)}
        onWrite={onWrite}
        sourcePanel={
          <Panel
            title="Source"
            source={shown.source}
            className={styles.natural}
            data-testid="knowledge-source-panel"
          >
            <KeyValue
              rows={[
                ['Read from', sample ? SOURCE : 'Savant and Trilium, through the hub'],
                ['Last sync', sample ? 'Not probed' : syncTime(shown.source)],
                ...(sample ? ([['Reason', 'X1 not live']] as const) : []),
                ['Scope', sourceWorkspace],
                ['Route', route],
              ]}
            />
            {sample ? label(EXAMPLE_STATUS, null) : null}
            {sample ? (
              <div className={styles.line}>
                <Btn action={recheck} data-testid="knowledge-recheck-olympus">
                  Recheck Olympus
                </Btn>
                {rechecked ? (
                  <p role="status" className={styles.small} data-testid="knowledge-recheck-note">
                    {NO_TRANSPORT_NOTE}
                  </p>
                ) : (
                  <Meta>Nothing is written to Olympus.</Meta>
                )}
              </div>
            ) : null}
            {vaultNote}
          </Panel>
        }
      />
    );
  } else {
    body = (
      <KnowledgeDeck
        key={SAMPLE_VAULT.id}
        vault={SAMPLE_VAULT}
        pane={pane}
        wide={wide}
        live={!isExiting}
        onPane={(next) => selectSubTab('knowledge', next)}
        sourcePanel={
          <Panel
            title="Your notes"
            source={unknown('Olympus read port not built')}
            className={styles.natural}
          >
            <div
              role="status"
              className={styles.stateLine}
              data-testid={`knowledge-${pane}-state`}
              data-state={state}
            >
              <p className={styles.small}>The map is a sample. None of your notes was read.</p>
              {/* The badge and the reason over it say the same to the eye. */}
              <div className="sr-only">{label(UNAVAILABLE)}</div>
            </div>
            <div className={styles.line}>
              <Btn action={connections} data-testid="knowledge-open-connections">
                Open Connections
              </Btn>
              <p className={styles.small} data-testid="knowledge-scope-caption">
                Read route:{' '}
                <ActionButton
                  className={styles.inlineLink}
                  action={connections}
                  data-testid="knowledge-route-connections"
                >
                  Settings, Connections
                </ActionButton>
              </p>
            </div>
            {vaultNote}
          </Panel>
        }
      />
    );
  }

  return (
    <div className={styles.host}>
      <StationPage
        station="knowledge"
        title="Knowledge"
        lede="Savant and the Trilium vault, read through the hub."
        tabs={TABS}
        activeTab={pane}
        onSelectTab={(id) => selectSubTab('knowledge', id)}
        readState={resolved}
      >
        {body}
      </StationPage>
    </div>
  );
}
