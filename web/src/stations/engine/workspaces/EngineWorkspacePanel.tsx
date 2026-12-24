import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Btn, KeyValue, Row, RowList, Segments, StateChip, type Tone } from '../../../components/kit/kit';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { useStation } from '../../../shell/useStation';
import type { Workspace } from '../../../workspace/readContract';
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

function formatAgeLabel(iso: string | null): string {
  if (!iso) return 'unknown age';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function rowTone(status: string): Tone {
  return status.toLowerCase() === 'open' ? 'ok' : 'idle';
}

function statusWord(status: string): string {
  return status.toLowerCase() === 'open' ? 'Open' : 'Closed';
}

export function EngineWorkspacePanel() {
  const panelRef = useRef<HTMLElement | null>(null);
  const { leaveWorkspaceToEarth, selectEngineTab } = useStation();
  const {
    workspaceSourceMode,
    workspaceReadStatus,
    liveWorkspaces,
    liveFetchedAt,
    selectedLiveWorkspaceId,
    selectedWorkspaceId,
    workspaces: previewWorkspaces,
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
    ? selectedLiveWorkspaceId ?? items[0]?.workspace_id ?? null
    : selectedWorkspaceId ?? items[0]?.workspace_id ?? null;

  const selectedItem = items.find((w) => w.workspace_id === activeId) ?? items[0] ?? null;
  const previewMeta = !isLiveMode && selectedItem
    ? previewWorkspaces.find((w) => w.workspace_id === selectedItem.workspace_id) ?? null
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
  let ageText = `Fixture as of ${formatUtcStamp(DEMO_SNAPSHOT.fetched_at)}`;

  if (isLiveMode) {
    if (isLoading) {
      statusTone = 'idle';
      statusText = 'Checking workspaces…';
      ageText = 'Requesting read-only snapshot';
    } else if (workspaceReadStatus === 'live') {
      statusTone = 'ok';
      statusText = 'Live · Savant snapshot';
      ageText = `Confirmed ${formatUtcStamp(liveFetchedAt)} (${formatAgeLabel(liveFetchedAt)})`;
    } else if (workspaceReadStatus === 'cached') {
      statusTone = 'wait';
      statusText = 'Cached snapshot';
      ageText = `As of ${formatUtcStamp(liveFetchedAt)} · ${formatAgeLabel(liveFetchedAt)}`;
    } else if (isDenied) {
      statusTone = 'fail';
      statusText = 'Access denied';
      ageText = 'Cached and previous workspaces suppressed';
    } else if (isUnavailable) {
      statusTone = 'fail';
      statusText = 'Unavailable';
      ageText = 'Snapshot bridge unreachable';
    } else {
      statusTone = 'idle';
      statusText = 'Ready to read';
      ageText = 'No live snapshot requested yet';
    }
  }

  const sourceText = !isLiveMode
    ? 'Simulated preview (sample fixture, not live)'
    : workspaceReadStatus === 'cached'
      ? `Cached · as of ${formatUtcStamp(liveFetchedAt)}`
      : `Live · confirmed ${formatUtcStamp(liveFetchedAt)}`;

  return (
    <section
      ref={panelRef}
      id="engine-workspace-panel"
      className={styles.panel}
      data-testid="engine-workspace-panel"
      aria-label="Engine workspace"
      tabIndex={-1}
    >
      <div className={styles.topBar}>
        <Btn
          id="workspace-back-to-earth"
          className={styles.backBtn}
          data-testid="workspace-back-to-earth"
          aria-label="Back to Earth"
          onClick={leaveWorkspaceToEarth}
        >
          <span aria-hidden="true">←</span>
          <span>Back to Earth</span>
        </Btn>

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
      </div>

      <header className={styles.header}>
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
            {ageText}
          </span>
        </div>
      </header>

      <div className={styles.scrollBody}>
        {isLoading ? (
          <div className={styles.loadingBlock}>
            <h2 className={styles.stateHeading}>Reading Savant workspace snapshot</h2>
            <p className={styles.stateCopy}>
              Verifying read-only contract and snapshot freshness.
            </p>
          </div>
        ) : null}

        {isDenied ? (
          <div className={styles.stateCard} role="alert">
            <h2 className={styles.stateHeading}>Workspace access denied</h2>
            <p className={styles.stateCopy}>
              Access to Engine workspaces was denied. Cached and previous workspace details are
              hidden. Check your local Savant grant in Settings → Harnesses.
            </p>
            <div className={styles.stateActions}>
              <Btn
                className={styles.primaryBtn}
                data-testid="workspace-retry"
                onClick={() => {
                  void refreshLiveWorkspaces();
                }}
              >
                Retry
              </Btn>
            </div>
          </div>
        ) : null}

        {isUnavailable ? (
          <div className={styles.stateCard} role="alert">
            <h2 className={styles.stateHeading}>Workspaces unavailable</h2>
            <p className={styles.stateCopy}>
              The local snapshot bridge did not return a valid read-only workspace snapshot. No
              live data was loaded.
            </p>
            <div className={styles.stateActions}>
              <Btn
                className={styles.primaryBtn}
                data-testid="workspace-retry"
                onClick={() => {
                  void refreshLiveWorkspaces();
                }}
              >
                Retry
              </Btn>
              <Btn
                data-testid="workspace-use-preview"
                onClick={() => setWorkspaceSourceMode('preview')}
              >
                Open simulated preview
              </Btn>
            </div>
          </div>
        ) : null}

        {!isLoading && !isDenied && !isUnavailable ? (
          items.length === 0 ? (
            <div className={styles.stateCard}>
              <h2 className={styles.stateHeading}>No workspaces yet</h2>
              <p className={styles.stateCopy}>
                The read-only snapshot returned zero workspaces.
              </p>
              <div className={styles.stateActions}>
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
          ) : (
            <>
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

              {selectedItem ? (
                <article
                  className={styles.detailCard}
                  data-testid="workspace-detail"
                  aria-label="Selected workspace details"
                >
                  <h2 className={styles.detailHeading}>{selectedItem.name}</h2>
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
                    ]}
                  />
                  {previewMeta?.description ? (
                    <p className={styles.detailDescription}>{previewMeta.description}</p>
                  ) : null}
                  {!isLiveMode ? (
                    <div className={styles.stateActions}>
                      <Btn
                        data-testid="workspace-open-pipelines"
                        onClick={() => {
                          jumpToPipelineWorkspace(selectedItem.workspace_id);
                          selectEngineTab('pipelines');
                        }}
                      >
                        Open topology in Pipelines →
                      </Btn>
                    </div>
                  ) : null}
                </article>
              ) : null}
            </>
          )
        ) : null}
      </div>
    </section>
  );
}
