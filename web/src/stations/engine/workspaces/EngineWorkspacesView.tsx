import { useEffect, useRef, useState } from 'react';
import { Panel, type Source } from '../../../components/deck';
import {
  Btn,
  Empty,
  Meta,
  Row,
  RowList,
  SearchField,
  SectionTitle,
  Segments,
  StateChip,
} from '../../../components/kit/kit';
import { useEngine, type WorkspaceFilterScope } from '../../../data/engineStore';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';
import { RECENT_RUNS } from '../../../data/savant';
import { StateMark } from '../pipelines/parts/StateMark';
import { FAILED_RUN } from '../pipelines/run/failedRunSample';
import type { Phase } from '../pipelines/run/runModel';
import styles from './EngineWorkspacesView.module.css';

interface EngineWorkspacesViewProps {
  popoverOpen: boolean;
  onClosePopover: () => void;
  autoFocusSearch?: boolean;
  /** The graph shows the failed run from the record. */
  failedRunShown?: boolean;
  onPickFailedRun?: () => void;
  onPickCurrentRun?: () => void;
}

const SAMPLE: Source = { state: 'sample', asOf: null };
const OFF: Source = { state: 'unknown', asOf: null, reason: 'The live read is off in this build' };

interface RunLine {
  time: string;
  workspace: string;
  phase: Phase;
  outcome: string;
  duration: string;
  cause?: string;
  /** It has a full record, so the graph can show it. */
  recorded?: boolean;
}

/** The store's recent runs, then the sample run that failed. It is the oldest one. */
const RUNS: readonly RunLine[] = [
  ...RECENT_RUNS.map((run) => ({
    ...run,
    // Amber in the store says "stopped". Only a stop for an approval waits for the owner.
    phase:
      run.tone !== 'amber'
        ? ('done' as const)
        : /approval/i.test(run.cause ?? '')
          ? ('approval' as const)
          : ('blocked' as const),
  })),
  { ...FAILED_RUN, phase: 'failed', outcome: 'Failed', recorded: true },
];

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
  { key: 'active', label: 'Active' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'done', label: 'Done' },
];

const parseRunMinutes = (raw: string) => Number.parseInt(raw, 10) || 0;

const PRIORITY_FILTERS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
];

export function EngineWorkspacesView({
  popoverOpen,
  onClosePopover,
  autoFocusSearch = false,
  failedRunShown = false,
  onPickFailedRun,
  onPickCurrentRun,
}: EngineWorkspacesViewProps) {
  const {
    mode,
    workspaceFilter,
    statusFilters,
    priorityFilters,
    searchQuery,
    selectedWorkspaceId,
    workspaces,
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
  const [pickedRun, setPickedRun] = useState<number | null>(null);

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

  const maxRunMinutes = Math.max(1, ...RUNS.map((run) => parseRunMinutes(run.duration)));

  return (
    <>
      <Panel
        id="pipeline-left-nav"
        className={styles.panel}
        title="Workspaces"
        source={mode === 'demo' ? SAMPLE : OFF}
        aria-labelledby={undefined}
        aria-label="Pipeline workspace navigator"
      >
        <div className={styles.lead}>
          <p>
            <strong id="pipeline-ws-count">
              {mode === 'demo' ? filteredWorkspaces.length : 'Not known'}
            </strong>
            <Meta>
              <span id="pipeline-workspace-subtitle">
                {mode === 'demo' ? `shown · ${HARNESS_TOTAL_COUNT}-harness workflow` : ''}
              </span>
            </Meta>
          </p>
          <Btn
            id="btn-pipeline-refresh"
            icon
            aria-label="Refresh pipeline view"
            title="Refresh view"
            onClick={refresh}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13.5 8A5.5 5.5 0 1 1 12 4.2M13.5 2.5V5.5H10.5" />
            </svg>
          </Btn>
        </div>
        <SearchField
          ref={searchInputRef}
          id="pipeline-workspace-search"
          label="Search workspaces or tasks"
          placeholder="Filter pipelines…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <div
          id="pipeline-filter-bar"
          className={styles.filters}
          aria-label="Filter pipelines by workspace, status, and priority"
        >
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
            options={STATUS_FILTERS.map((f) => ({
              value: f.key,
              label: f.label,
              attrs: { 'data-pipeline-status': f.key },
            }))}
          />
          <Segments
            label="Priority"
            ariaLabel="Priority filter"
            value={priorityFilters}
            onSelect={togglePriorityFilter}
            options={PRIORITY_FILTERS.map((f) => ({
              value: f.key,
              label: f.label,
              attrs: { 'data-pipeline-priority': f.key },
            }))}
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
                ws.updated_at && Number.isFinite(days)
                  ? `updated ${days}d ago`
                  : 'Last run unavailable';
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
                    trailing={
                      <StateChip tone={ws.isOpen ? 'ok' : 'idle'}>
                        {ws.isOpen ? 'Open' : 'Closed'}
                      </StateChip>
                    }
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

        <Empty
          id="pipeline-ws-empty"
          title="No workspaces match"
          hidden={mode !== 'demo' || filteredWorkspaces.length > 0}
        >
          <p id="pipeline-ws-empty-text">No workspaces match this filter.</p>
          <Btn id="btn-pipeline-ws-reset" onClick={resetFilters}>
            Reset filters
          </Btn>
        </Empty>

        <section
          className={styles.recent}
          aria-label="Recent runs"
          hidden={workspaces.length === 0}
        >
          <SectionTitle>Recent runs</SectionTitle>
          <ul className={styles.runs} aria-label="Recent sample runs">
            {RUNS.map((run, index) => {
              const target = workspaces.find(
                (ws) => (ws.name || ws.workspace_id) === run.workspace,
              );
              if (!target) return null;
              const isCurrent = run.recorded
                ? failedRunShown
                : !failedRunShown &&
                  pickedRun === index &&
                  target.workspace_id === selectedWorkspaceId;
              const minutes = parseRunMinutes(run.duration);
              const note = [run.outcome === 'Succeeded' ? null : run.outcome, run.cause]
                .filter(Boolean)
                .join('. ');
              return (
                <li key={`${run.time}-${run.workspace}`}>
                  <button
                    type="button"
                    className={styles.run}
                    data-testid={`recent-run-${index}`}
                    data-phase={run.phase}
                    aria-pressed={isCurrent}
                    title={
                      run.recorded
                        ? `Show what happened in the run of ${run.time}`
                        : `Select ${run.workspace}`
                    }
                    onClick={() => {
                      setPickedRun(index);
                      selectWorkspace(target.workspace_id);
                      if (run.recorded) onPickFailedRun?.();
                      else onPickCurrentRun?.();
                      onClosePopover();
                    }}
                  >
                    <time>{run.time}</time>
                    <span className={styles.name}>{run.workspace}</span>
                    <StateMark phase={run.phase} />
                    <span className={styles.duration}>{run.duration}</span>
                    <span className={styles.bar} aria-hidden="true">
                      <span style={{ width: `${(minutes / maxRunMinutes) * 100}%` }} />
                    </span>
                    {note ? (
                      <span className={styles.note}>{note}</span>
                    ) : (
                      <span className="sr-only">{run.outcome}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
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
