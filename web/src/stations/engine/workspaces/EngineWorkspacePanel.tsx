import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Panel, Wire, type Source, type WireEdge, type WireNode } from '../../../components/deck';
import { ageText } from '../../../components/deck/format';
import { useNow } from '../../../components/deck/hooks';
import {
  Btn,
  KeyValue,
  Row,
  RowList,
  Segments,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';
import { useStation } from '../../../shell/useStation';
import type { Workspace } from '../../../workspace/readContract';
import { RunLog } from '../pipelines/parts/RunLog';
import { RunTimeline } from '../pipelines/parts/RunTimeline';
import { fmtDuration } from '../pipelines/parts/runTimelineModel';
import { headlineAt } from '../pipelines/run/headline';
import { PHASE } from '../pipelines/run/phases';
import { buildRun, criticalPath, finalPhase } from '../pipelines/run/runModel';
import { useWide } from '../shared/useWide';
import styles from './EngineWorkspacePanel.module.css';

function formatUtcStamp(iso: string | null): string {
  if (!iso) return 'Unavailable';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

const NO_TASKS: readonly SavantTask[] = [];

function rowTone(status: string): Tone {
  return status.toLowerCase() === 'open' ? 'ok' : 'idle';
}

function statusWord(status: string): string {
  return status.toLowerCase() === 'open' ? 'Open' : 'Closed';
}

/** The shared clock can be a second behind, so the time is read when the text is drawn. */
function agoText(iso: string | null): string {
  const age = ageText(iso, Date.now());
  return age ? `${age} ago` : 'age not known';
}

/** The age of a snapshot. It counts on by itself, like the age in the panel title. */
function Age({ iso }: { iso: string | null }) {
  useNow();
  return <>{agoText(iso)}</>;
}

/** How long the store itself calls a snapshot live. */
const LIVE_MS = 60_000;

/** True once a snapshot is too old to be called live. One timer, at that moment, and none after it. */
function useExpired(fetchedAt: string | null, watched: boolean): boolean {
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (!watched || !fetchedAt) return;
    const left = Date.parse(fetchedAt) + LIVE_MS - Date.now();
    const id = window.setTimeout(() => setExpired(fetchedAt), Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [fetchedAt, watched]);
  return watched && expired !== null && expired === fetchedAt;
}

export function EngineWorkspacePanel() {
  const panelRef = useRef<HTMLElement | null>(null);
  const { leaveWorkspaceToMap, selectEngineTab } = useStation();
  const {
    workspaceSourceMode,
    workspaceReadStatus,
    liveWorkspaces,
    liveFetchedAt,
    selectedLiveWorkspaceId,
    selectedWorkspaceId,
    workspaces: previewWorkspaces,
    activeWorkspace,
    allWorkspaceTasks,
    setWorkspaceSourceMode,
    refreshLiveWorkspaces,
    selectLiveWorkspace,
    selectWorkspace,
    jumpToPipelineWorkspace,
  } = useEngine();

  // Opening the workspace moves keyboard focus into the view instead of dropping it on <body>.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const isLiveMode = workspaceSourceMode === 'live';
  const expired = useExpired(liveFetchedAt, isLiveMode && workspaceReadStatus === 'live');
  const readStatus = expired ? 'cached' : workspaceReadStatus;
  const isLoading = isLiveMode && workspaceReadStatus === 'loading';
  const isDenied = isLiveMode && workspaceReadStatus === 'denied';
  const isUnavailable = isLiveMode && workspaceReadStatus === 'unavailable';
  const hasLiveSnapshot =
    isLiveMode && (workspaceReadStatus === 'live' || workspaceReadStatus === 'cached');

  const items: ReadonlyArray<Workspace> = useMemo(() => {
    if (!isLiveMode) {
      return previewWorkspaces;
    }
    if (hasLiveSnapshot) {
      return liveWorkspaces;
    }
    return [];
  }, [hasLiveSnapshot, isLiveMode, liveWorkspaces, previewWorkspaces]);

  const activeId = isLiveMode
    ? (selectedLiveWorkspaceId ?? items[0]?.workspace_id ?? null)
    : (selectedWorkspaceId ?? items[0]?.workspace_id ?? null);

  const selectedItem = items.find((w) => w.workspace_id === activeId) ?? items[0] ?? null;
  const previewMeta =
    !isLiveMode && selectedItem
      ? (previewWorkspaces.find((w) => w.workspace_id === selectedItem.workspace_id) ?? null)
      : null;

  const handleSelectItem = (id: string) => {
    if (isLiveMode) {
      selectLiveWorkspace(id);
    } else {
      selectWorkspace(id);
    }
  };

  const handleRowKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (items.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % items.length;
    else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = items.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = items[nextIdx];
      if (target) {
        handleSelectItem(target.workspace_id);
        document
          .querySelector<HTMLButtonElement>(
            `[data-testid="workspace-item-${CSS.escape(target.workspace_id)}"]`,
          )
          ?.focus();
      }
    }
  };

  let statusTone: Tone = 'idle';
  let statusText = 'Simulated preview · Sample fixture';
  let ageLine = `Fixture as of ${formatUtcStamp(DEMO_SNAPSHOT.fetched_at)}`;

  if (isLiveMode) {
    if (isLoading) {
      statusTone = 'idle';
      statusText = 'Checking workspaces…';
      ageLine = 'Requesting read-only snapshot';
    } else if (readStatus === 'live') {
      statusTone = 'ok';
      statusText = 'Live · Savant snapshot';
      ageLine = `Confirmed ${formatUtcStamp(liveFetchedAt)}`;
    } else if (readStatus === 'cached') {
      statusTone = 'idle';
      statusText = 'Cached snapshot';
      ageLine = `As of ${formatUtcStamp(liveFetchedAt)}`;
    } else if (isDenied) {
      statusTone = 'wait';
      statusText = 'Access denied';
      ageLine = 'Cached and previous workspaces suppressed';
    } else if (isUnavailable) {
      statusTone = 'idle';
      statusText = 'Unavailable';
      ageLine = 'Snapshot bridge unreachable';
    } else {
      statusTone = 'idle';
      statusText = 'Ready to read';
      ageLine = 'No live snapshot requested yet';
    }
  }

  const sourceText = !isLiveMode
    ? 'Simulated preview (sample fixture, not live)'
    : readStatus === 'cached'
      ? `Cached · as of ${formatUtcStamp(liveFetchedAt)}`
      : `Live · confirmed ${formatUtcStamp(liveFetchedAt)}`;

  const source: Source = !isLiveMode
    ? { state: 'sample', asOf: null }
    : readStatus === 'live'
      ? { state: 'live', asOf: liveFetchedAt }
      : readStatus === 'cached'
        ? { state: 'stale', asOf: liveFetchedAt }
        : { state: 'unknown', asOf: null, reason: statusText };

  const wide = useWide();
  // The store holds tasks for its sample workspaces only. The live snapshot has names and states.
  const known = previewMeta !== null && activeWorkspace?.workspace_id === previewMeta.workspace_id;
  const tasks = known ? allWorkspaceTasks : NO_TASKS;
  const run = useMemo(() => buildRun(tasks), [tasks]);
  const path = useMemo(() => criticalPath(run), [run]);
  const headline = useMemo(() => headlineAt(run, null), [run]);
  const nodes = useMemo<WireNode[]>(
    () =>
      tasks.map((task) => {
        const { tone, word } = PHASE[finalPhase(task)];
        return { id: String(task.task_id), label: task.title, signal: { tone, word } };
      }),
    [tasks],
  );
  const edges = useMemo<WireEdge[]>(
    () =>
      tasks.flatMap((task) =>
        task.depends_on.map((from) => ({
          id: `${from}>${task.task_id}`,
          from: String(from),
          to: String(task.task_id),
        })),
      ),
    [tasks],
  );
  const everyId = useMemo(() => new Set(nodes.map((node) => node.id)), [nodes]);
  const nameOf = (id: string) => run.rows.get(id)?.task.title ?? id;
  const openTask = (taskId: string | null) => {
    if (!selectedItem) return;
    jumpToPipelineWorkspace(selectedItem.workspace_id, taskId);
    selectEngineTab('pipelines');
  };

  const problem = isDenied
    ? {
        title: 'Workspace access denied',
        text: 'Access to Engine workspaces was denied. Cached and previous workspace details are hidden. Check your local Savant grant in Settings → Harnesses.',
      }
    : isUnavailable
      ? {
          title: 'Workspaces unavailable',
          text: 'The local snapshot bridge did not return a valid read-only workspace snapshot. No live data was loaded.',
        }
      : null;

  const facts = selectedItem ? (
    <KeyValue
      rows={[
        ['ID', <span className={styles.workspaceId}>{selectedItem.workspace_id}</span>],
        [
          'Status',
          <StateChip tone={rowTone(selectedItem.status)}>
            {statusWord(selectedItem.status)}
          </StateChip>,
        ],
        ['Source', sourceText],
        ...(nodes.length
          ? ([
              ['Tasks', headline.counts],
              ...(path.ids.length > 1
                ? ([
                    [
                      'Critical path',
                      `${fmtDuration(path.work)} of work, ${fmtDuration(path.waited)} of waiting`,
                    ],
                  ] as const)
                : []),
            ] as const)
          : []),
      ]}
    />
  ) : null;

  return (
    <section
      ref={panelRef}
      id="engine-workspace-panel"
      className={styles.panel}
      data-testid="engine-workspace-panel"
      aria-label="Engine workspace"
      tabIndex={-1}
    >
      <header className={styles.topBar}>
        <Btn
          id="workspace-back-to-earth"
          className={styles.backBtn}
          data-testid="workspace-back-to-earth"
          aria-label="Back to Topology"
          onClick={leaveWorkspaceToMap}
        >
          <span aria-hidden="true">←</span>
          <span>Back to Topology</span>
        </Btn>
        <Segments
          ariaLabel="Workspace data source"
          kind="tab"
          value={isLiveMode ? 'live' : 'preview'}
          onSelect={(mode) => setWorkspaceSourceMode(mode)}
          options={[
            { value: 'preview', label: 'Simulated preview', testId: 'workspace-mode-preview' },
            { value: 'live', label: 'Live snapshot', testId: 'workspace-mode-live' },
          ]}
        />
        {isLiveMode ? (
          <Btn
            id="workspace-refresh"
            data-testid="workspace-refresh"
            disabled={isLoading}
            onClick={() => {
              void refreshLiveWorkspaces();
            }}
          >
            Refresh
          </Btn>
        ) : null}
        <div
          className={styles.statusRegion}
          data-testid="workspace-status-region"
          role="status"
          aria-live="polite"
          aria-busy={isLoading ? 'true' : 'false'}
        >
          <StateChip tone={statusTone} data-testid="workspace-status-badge">
            {statusText}
          </StateChip>
          <span className={styles.ageStamp} data-testid="workspace-age-stamp">
            {ageLine}
            {readStatus === 'live' || readStatus === 'cached' ? (
              isLiveMode ? (
                <>
                  {' '}
                  · <Age iso={liveFetchedAt} />
                </>
              ) : null
            ) : null}
          </span>
        </div>
      </header>

      {isLoading || problem || items.length === 0 ? (
        <Panel title="Workspaces" source={source} className={styles.alone}>
          {isLoading ? (
            <div className={styles.message}>
              <h2>Reading Savant workspace snapshot</h2>
              <p>Checking the read-only contract and the age of the snapshot.</p>
            </div>
          ) : problem ? (
            <div className={styles.message} role="alert">
              <h2>{problem.title}</h2>
              <p>{problem.text}</p>
              <div className={styles.buttons}>
                <Btn
                  className={styles.primaryBtn}
                  data-testid="workspace-retry"
                  onClick={() => {
                    void refreshLiveWorkspaces();
                  }}
                >
                  Retry
                </Btn>
                {isUnavailable ? (
                  <Btn
                    data-testid="workspace-use-preview"
                    onClick={() => setWorkspaceSourceMode('preview')}
                  >
                    Open simulated preview
                  </Btn>
                ) : null}
              </div>
            </div>
          ) : (
            <div className={styles.message}>
              <h2>No workspaces yet</h2>
              <p>The read-only snapshot returned zero workspaces.</p>
              <div className={styles.buttons}>
                <Btn
                  className={styles.primaryBtn}
                  onClick={() => {
                    void refreshLiveWorkspaces();
                  }}
                >
                  Refresh
                </Btn>
              </div>
            </div>
          )}
        </Panel>
      ) : (
        <div className={styles.columns}>
          <Panel title="Workspaces" source={source} className={styles.list}>
            <RowList role="listbox" aria-label="Engine workspaces list">
              {items.map((ws, idx) => {
                const selected = selectedItem?.workspace_id === ws.workspace_id;
                return (
                  <li key={ws.workspace_id} role="presentation">
                    <Row
                      role="option"
                      data-testid={`workspace-item-${ws.workspace_id}`}
                      aria-selected={selected}
                      selected={selected}
                      title={ws.name}
                      meta={ws.workspace_id}
                      trailing={
                        <StateChip tone={rowTone(ws.status)}>{statusWord(ws.status)}</StateChip>
                      }
                      onClick={() => handleSelectItem(ws.workspace_id)}
                      onKeyDown={(e) => handleRowKeyDown(e, idx)}
                    />
                  </li>
                );
              })}
            </RowList>
          </Panel>

          {selectedItem ? (
            <Panel
              title="Inside the workspace"
              hero
              source={
                isLiveMode
                  ? {
                      state: 'unknown',
                      asOf: null,
                      reason: 'The live snapshot holds names and states, not tasks',
                    }
                  : source
              }
              className={styles.inside}
            >
              <article
                className={styles.detail}
                data-testid="workspace-detail"
                aria-label="Selected workspace details"
              >
                <div className={styles.lead}>
                  <div>
                    <h2>{selectedItem.name}</h2>
                    <p>{previewMeta?.description || 'What happens inside is not known here.'}</p>
                  </div>
                  {!isLiveMode ? (
                    <Btn data-testid="workspace-open-pipelines" onClick={() => openTask(null)}>
                      Open topology in Pipelines →
                    </Btn>
                  ) : null}
                </div>
                {nodes.length ? (
                  <>
                    <p className={styles.answer}>{headline.text}</p>
                    <div className={styles.graph}>
                      <Wire
                        label="Tasks and what they wait for"
                        nodes={nodes}
                        edges={edges}
                        onPick={openTask}
                      />
                      <div className={styles.lanes}>
                        <RunTimeline
                          run={run}
                          shownIds={everyId}
                          now={run.end}
                          past={false}
                          selectedId={null}
                          onSelect={openTask}
                          laneHeight={wide ? 88 : 40}
                        />
                        {facts}
                      </div>
                    </div>
                  </>
                ) : isLiveMode ? null : (
                  <p className={styles.answer}>No task is recorded in this workspace</p>
                )}
                {nodes.length ? null : facts}
              </article>
            </Panel>
          ) : null}

          {wide && nodes.length ? (
            <Panel title="Log" source={source} className={styles.log}>
              <RunLog run={run} at={null} selectedId={null} nameOf={nameOf} />
            </Panel>
          ) : null}
        </div>
      )}
    </section>
  );
}
