import { useEffect, useRef, useState } from 'react';
import { Btn, Empty, KeyValue, Panel, Row, RowList, SearchField, SectionTitle, Segments, StateChip } from '../../../components/kit/kit';
import { useEngine, type WorkspaceFilterScope } from '../../../data/engineStore';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';
import { RECENT_RUNS } from '../../../data/savant';
import styles from '../pipelines/EnginePipelinesView.module.css';

interface EngineWorkspacesViewProps {
  popoverOpen: boolean;
  onClosePopover: () => void;
  autoFocusSearch?: boolean;
}

const WORKSPACE_FILTERS: ReadonlyArray<{
  key: WorkspaceFilterScope;
  label: string;
  testId: string;
}> = [
  { key: 'open', label: 'Open', testId: 'pipeline-filter-open' },
  { key: 'edges', label: 'Edges', testId: 'pipeline-filter-edges' },
  { key: 'all', label: 'All', testId: 'pipeline-filter-all' },
];

const STATUS_FILTERS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'active', label: '● Active' },
  { key: 'blocked', label: '▲ Blocked' },
  { key: 'done', label: '✓ Done' },
];

const PRIORITY_FILTERS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
];

export function EngineWorkspacesView({
  popoverOpen,
  onClosePopover,
  autoFocusSearch = false,
}: EngineWorkspacesViewProps) {
  const {
    mode,
    workspaceFilter,
    statusFilters,
    priorityFilters,
    searchQuery,
    selectedWorkspaceId,
    filteredWorkspaces,
    setWorkspaceFilter,
    toggleStatusFilter,
    togglePriorityFilter,
    setSearchQuery,
    resetFilters,
    selectWorkspace,
    refresh,
  } = useEngine();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [nowMs] = useState(() => Date.now());

  useEffect(() => {
    if (popoverOpen || autoFocusSearch) {
      searchInputRef.current?.focus();
    }
  }, [popoverOpen, autoFocusSearch]);

  useEffect(() => {
    if (!popoverOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const trigger = document.getElementById('btn-workspace-picker');
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        (!trigger || !trigger.contains(target))
      ) {
        onClosePopover();
      }
    };
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, [popoverOpen, onClosePopover]);

  const selected = filteredWorkspaces.find((ws) => ws.workspace_id === selectedWorkspaceId);

  return (
    <>
      <Panel
        id="pipeline-left-nav"
        className={styles.listPanel}
        aria-label="Pipeline workspace navigator"
        title={
          <>
            Workspaces · <span id="pipeline-ws-count">{mode === 'demo' ? filteredWorkspaces.length : 0}</span>
          </>
        }
        meta={
          <span id="pipeline-workspace-subtitle">
            {mode === 'demo' ? `${HARNESS_TOTAL_COUNT}-harness workflow` : 'Offline preview · Zero network calls'}
          </span>
        }
        actions={
          <Btn id="btn-pipeline-refresh" icon aria-label="Refresh pipeline view" title="Refresh view" onClick={refresh}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13.5 8A5.5 5.5 0 1 1 12 4.2M13.5 2.5V5.5H10.5" />
            </svg>
          </Btn>
        }
      >
        <SearchField
          ref={searchInputRef}
          id="pipeline-workspace-search"
          label="Search workspaces or tasks"
          placeholder="Filter pipelines…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <div id="pipeline-filter-bar" className={styles.filters} aria-label="Filter pipelines by workspace, status, and priority">
          <Segments
            label="Show"
            ariaLabel="Workspace scope filter"
            value={workspaceFilter}
            onSelect={setWorkspaceFilter}
            options={WORKSPACE_FILTERS.map((f) => ({
              value: f.key,
              label: f.label,
              testId: f.testId,
              attrs: { 'data-workspace-filter': f.key },
            }))}
          />
          <Segments
            label="Status"
            ariaLabel="Status filter"
            value={statusFilters}
            onSelect={toggleStatusFilter}
            options={STATUS_FILTERS.map((f) => ({ value: f.key, label: f.label, attrs: { 'data-pipeline-status': f.key } }))}
          />
          <Segments
            label="Priority"
            ariaLabel="Priority filter"
            value={priorityFilters}
            onSelect={togglePriorityFilter}
            options={PRIORITY_FILTERS.map((f) => ({ value: f.key, label: f.label, attrs: { 'data-pipeline-priority': f.key } }))}
          />
        </div>

        <RowList id="pipeline-project-list" role="listbox" aria-label="Pipeline workspaces">
          {mode !== 'demo' ? (
            <li>
              <Empty title="Offline preview">
                <p>Switch back to Snapshot to inspect DAG flows.</p>
              </Empty>
            </li>
          ) : (
            filteredWorkspaces.map((ws) => {
              const days = Math.max(0, Math.floor((nowMs - Date.parse(ws.updated_at)) / 86400000));
              const updatedLabel =
                ws.updated_at && Number.isFinite(days) ? `updated ${days}d ago` : 'Last run unavailable';
              const isSelected = ws.workspace_id === selectedWorkspaceId;
              return (
                <li key={ws.workspace_id} role="presentation">
                  <Row
                    role="option"
                    data-workspace-id={ws.workspace_id}
                    data-testid={`pipeline-ws-${ws.workspace_id}`}
                    aria-selected={isSelected}
                    selected={isSelected}
                    title={ws.name || ws.workspace_id}
                    trailing={<StateChip tone={ws.isOpen ? 'ok' : 'idle'}>{ws.isOpen ? 'Open' : 'Closed'}</StateChip>}
                    meta={`${ws.taskCount} tasks · ${updatedLabel}`}
                    onClick={() => {
                      selectWorkspace(ws.workspace_id);
                      onClosePopover();
                    }}
                  />
                </li>
              );
            })
          )}
        </RowList>

        <Empty id="pipeline-ws-empty" title="No workspaces match" hidden={mode !== 'demo' || filteredWorkspaces.length > 0}>
          <p id="pipeline-ws-empty-text">No workspaces match this filter.</p>
          <Btn id="btn-pipeline-ws-reset" onClick={resetFilters}>
            Reset filters
          </Btn>
        </Empty>

        <SectionTitle>Recent runs</SectionTitle>
        <ul className={styles.runs} aria-label="Recent sample runs">
          {RECENT_RUNS.map((run) => (
            <li key={`${run.time}-${run.workspace}`}>
              <time>{run.time}</time>
              <span>{run.workspace}</span>
              <i className={`${styles.runDot} ${run.tone === 'amber' ? styles.isAmber : ''}`} aria-hidden="true" />
              <time>{run.duration}</time>
            </li>
          ))}
        </ul>

        {mode === 'demo' && selected ? (
          <div className={styles.facts}>
            <SectionTitle>Selected workspace</SectionTitle>
            <KeyValue
              rows={[
                ['Name', selected.name || selected.workspace_id],
                ['Tasks', selected.taskCount],
                ['Dependencies', selected.edgeCount],
                ['State', selected.isOpen ? 'Open' : 'Closed'],
              ]}
            />
          </div>
        ) : null}
      </Panel>

      <div
        ref={popoverRef}
        id="pipeline-workspace-popover"
        className={styles.popover}
        hidden={!popoverOpen}
        role="dialog"
        aria-label="Quick workspace switcher"
      >
        Use the left navigator to filter and pick workspaces.
      </div>
    </>
  );
}
