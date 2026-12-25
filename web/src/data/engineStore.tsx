import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { readWorkspaces, type WorkspaceReadPolicy, type WorkspaceTransport } from '../workspace/readAdapter';
import type { Workspace } from '../workspace/readContract';
import {
  hasDesktopWorkspaceBridge,
  OWNER_ACCOUNT_ID,
  readDesktopWorkspaces,
  readLocalCache,
  writeLocalCache,
} from '../desktop/bridge';
import { EngineMapProvider } from './engineMapStore';
import { HARNESS_SPECS, canonicalHarnessName } from './harnesses';
import { liveHarnessNamesOf } from './engineProvenance';
import {
  buildTopologicalFlowLayout,
  computeWorkspaceStats,
  DEMO_SNAPSHOT,
  getFilteredTasks,
  getFilteredWorkspaces,
  pickDefaultWorkspaceId,
  type PipelineLayoutResult,
  type SavantSnapshot,
  type SavantTask,
  type WorkspaceStats,
} from './savant';

export type PipelineMode = 'demo' | 'live';
export type WorkspaceFilterScope = 'open' | 'edges' | 'all';
export type WorkspaceSourceMode = 'preview' | 'live';
export type WorkspaceReadStatus = 'idle' | 'loading' | 'live' | 'cached' | 'unavailable' | 'denied';

export interface EngineContextValue {
  mode: PipelineMode;
  status: 'ready' | 'error';
  error: string | null;
  workspaceSourceMode: WorkspaceSourceMode;
  workspaceReadStatus: WorkspaceReadStatus;
  liveWorkspaces: Workspace[];
  liveFetchedAt: string | null;
  selectedLiveWorkspaceId: string | null;
  workspaceFilter: WorkspaceFilterScope;
  statusFilters: ReadonlySet<string>;
  priorityFilters: ReadonlySet<string>;
  searchQuery: string;
  selectedWorkspaceId: string | null;
  selectedTaskId: string | null;
  /** The task someone picked or jumped to; null while the selection is only a default. */
  chosenTaskId: string | null;
  unlinkedExpanded: boolean;
  customPositions: Record<string, Record<string, { x: number; y: number }>>;
  workspaces: WorkspaceStats[];
  liveHarnessNames: string[];
  filteredWorkspaces: WorkspaceStats[];
  activeWorkspace: WorkspaceStats | null;
  allWorkspaceTasks: SavantTask[];
  filteredTasks: SavantTask[];
  layout: PipelineLayoutResult;
  selectedTask: SavantTask | null;
  refreshTick: number;
  setMode: (nextMode: PipelineMode) => void;
  setWorkspaceSourceMode: (nextMode: WorkspaceSourceMode) => void;
  refreshLiveWorkspaces: () => Promise<void>;
  selectLiveWorkspace: (workspaceId: string | null) => void;
  setWorkspaceFilter: (filter: WorkspaceFilterScope) => void;
  toggleStatusFilter: (key: string) => void;
  togglePriorityFilter: (key: string) => void;
  setSearchQuery: (q: string) => void;
  resetFilters: () => void;
  selectWorkspace: (workspaceId: string) => void;
  selectTask: (taskId: string) => void;
  jumpToPipelineWorkspace: (workspaceId: string, taskId?: string | null) => void;
  setUnlinkedExpanded: (expanded: boolean) => void;
  toggleUnlinked: () => void;
  setNodePosition: (taskId: string, x: number, y: number) => void;
  approveSelectedTask: (taskId: string) => SavantTask | null;
  reassignSelectedTask: (taskId: string) => SavantTask | null;
  refresh: () => void;
}

const EMPTY_LAYOUT: PipelineLayoutResult = {
  layoutMode: 'dag',
  colHeaders: [],
  nodes: [],
  edges: [],
  unlinkedTasks: [],
  depthMap: new Map(),
  bounds: { width: 960, height: 460 },
};

const EngineContext = createContext<EngineContextValue | null>(null);

function cloneSnapshot(snap: SavantSnapshot): SavantSnapshot {
  return {
    ...snap,
    summary: { ...snap.summary },
    workspaces: snap.workspaces.map((w) => ({ ...w })),
    tasks: snap.tasks.map((t) => ({
      ...t,
      depends_on: [...t.depends_on],
      stepLog: [...t.stepLog],
    })),
  };
}

const DEFAULT_WORKSPACE_MAX_AGE_MS = 60_000;

const defaultWorkspaceTransport: WorkspaceTransport = async (request, signal) => {
  if (request.operation !== 'listWorkspaces' || typeof fetch !== 'function') {
    return { status: 503, body: '' };
  }
  const response = await fetch('/api/savant/snapshot', {
    method: 'GET',
    signal,
    headers: { Accept: 'application/json' },
  });
  const body = await response.text();
  if (response.status === 503) {
    try {
      const parsed: unknown = JSON.parse(body);
      const error =
        typeof parsed === 'object' && parsed !== null
          ? (parsed as { error?: unknown }).error
          : null;
      // server.py keeps the Savant key and surfaces upstream 401/403 as a sanitized 503 error.
      if (typeof error === 'string' && /Savant upstream returned HTTP (401|403)$/.test(error)) {
        return { status: 403, body: '' };
      }
    } catch {
      // Non-JSON bridge body stays unavailable.
    }
  }
  return { status: response.status, body };
};

const defaultWorkspacePolicy: WorkspaceReadPolicy = {
  now: () => Date.now(),
  maxAgeMs: DEFAULT_WORKSPACE_MAX_AGE_MS,
};

export function EngineProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SavantSnapshot>(() => cloneSnapshot(DEMO_SNAPSHOT));
  const [mode, setModeState] = useState<PipelineMode>('demo');
  const [workspaceSourceMode, setWorkspaceSourceModeState] =
    useState<WorkspaceSourceMode>('preview');
  const [workspaceReadStatus, setWorkspaceReadStatus] = useState<WorkspaceReadStatus>('idle');
  const [liveWorkspaces, setLiveWorkspaces] = useState<Workspace[]>([]);
  const [liveFetchedAt, setLiveFetchedAt] = useState<string | null>(null);
  const [selectedLiveWorkspaceId, setSelectedLiveWorkspaceId] = useState<string | null>(null);
  const readGenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      readGenRef.current += 1;
    };
  }, []);
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilterScope>('open');
  const [statusFilters, setStatusFilters] = useState<Set<string>>(() => new Set());
  const [priorityFilters, setPriorityFilters] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    'demo-ws-observatory',
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>('demo-t06');
  const [chosenTaskId, setChosenTaskId] = useState<string | null>(null);
  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  const [customPositions, setCustomPositions] = useState<
    Record<string, Record<string, { x: number; y: number }>>
  >({});
  const [refreshTick, setRefreshTick] = useState(0);

  const activeDataset = mode === 'demo' ? snapshot : null;

  const { workspaces, tasksByWs } = useMemo(
    () => computeWorkspaceStats(activeDataset),
    [activeDataset],
  );

  const filteredWorkspaces = useMemo(
    () => getFilteredWorkspaces(workspaces, tasksByWs, workspaceFilter, searchQuery),
    [workspaces, tasksByWs, workspaceFilter, searchQuery],
  );

  const effectiveWorkspaceId = useMemo(() => {
    if (mode !== 'demo' || filteredWorkspaces.length === 0) return null;
    if (
      selectedWorkspaceId &&
      filteredWorkspaces.some((w) => w.workspace_id === selectedWorkspaceId)
    ) {
      return selectedWorkspaceId;
    }
    return pickDefaultWorkspaceId(filteredWorkspaces);
  }, [mode, filteredWorkspaces, selectedWorkspaceId]);

  const activeWorkspace = useMemo(
    () => filteredWorkspaces.find((w) => w.workspace_id === effectiveWorkspaceId) ?? null,
    [filteredWorkspaces, effectiveWorkspaceId],
  );

  const allWorkspaceTasks = useMemo(
    () => (activeWorkspace ? tasksByWs.get(activeWorkspace.workspace_id) || [] : []),
    [activeWorkspace, tasksByWs],
  );

  const filteredTasks = useMemo(
    () => getFilteredTasks(allWorkspaceTasks, statusFilters, priorityFilters),
    [allWorkspaceTasks, statusFilters, priorityFilters],
  );

  const isFiltered = statusFilters.size > 0 || priorityFilters.size > 0;

  const layout = useMemo(() => {
    if (mode !== 'demo' || !activeWorkspace || filteredTasks.length === 0) {
      return EMPTY_LAYOUT;
    }
    const wsCustom = customPositions[activeWorkspace.workspace_id] || {};
    return buildTopologicalFlowLayout(filteredTasks, isFiltered, wsCustom);
  }, [mode, activeWorkspace, filteredTasks, isFiltered, customPositions]);

  const effectiveTaskId = useMemo(() => {
    if (mode !== 'demo' || !activeWorkspace || filteredTasks.length === 0) return null;
    if (selectedTaskId && filteredTasks.some((t) => String(t.task_id) === selectedTaskId)) {
      return selectedTaskId;
    }
    const firstConnected = layout.nodes[0]?.task;
    const fallback = firstConnected || filteredTasks[0];
    return fallback ? String(fallback.task_id) : null;
  }, [mode, activeWorkspace, filteredTasks, selectedTaskId, layout.nodes]);

  const selectedTask = useMemo(
    () =>
      effectiveTaskId
        ? filteredTasks.find((t) => String(t.task_id) === effectiveTaskId) ?? null
        : null,
    [filteredTasks, effectiveTaskId],
  );

  const setMode = useCallback((nextMode: PipelineMode) => {
    setModeState(nextMode);
    setUnlinkedExpanded(false);
  }, []);

  const refreshLiveWorkspaces = useCallback(async () => {
    const gen = ++readGenRef.current;
    setWorkspaceReadStatus('loading');
    const desktopResult = hasDesktopWorkspaceBridge() ? await readDesktopWorkspaces() : null;
    const result =
      desktopResult ?? (await readWorkspaces(defaultWorkspaceTransport, defaultWorkspacePolicy));
    if (!mountedRef.current || gen !== readGenRef.current) return;

    if (result.state === 'denied') {
      setLiveWorkspaces([]);
      setLiveFetchedAt(null);
      setSelectedLiveWorkspaceId(null);
      setWorkspaceReadStatus('denied');
      return;
    }

    if (result.state === 'unavailable') {
      const cached = await readLocalCache(OWNER_ACCOUNT_ID);
      if (!mountedRef.current || gen !== readGenRef.current) return;
      if (cached.state === 'cached') {
        const cachedWorkspaces = cached.snapshot.workspaces;
        setLiveWorkspaces(cachedWorkspaces);
        setLiveFetchedAt(cached.snapshot.fetched_at);
        setSelectedLiveWorkspaceId((prev) =>
          prev && cachedWorkspaces.some((w) => w.workspace_id === prev)
            ? prev
            : cachedWorkspaces[0]?.workspace_id ?? null,
        );
        setWorkspaceReadStatus('cached');
        return;
      }
      setLiveWorkspaces([]);
      setLiveFetchedAt(null);
      setSelectedLiveWorkspaceId(null);
      setWorkspaceReadStatus('unavailable');
      return;
    }

    setLiveWorkspaces(result.workspaces);
    setLiveFetchedAt(result.fetched_at);
    setSelectedLiveWorkspaceId((prev) =>
      prev && result.workspaces.some((w) => w.workspace_id === prev)
        ? prev
        : result.workspaces[0]?.workspace_id ?? null,
    );
    setWorkspaceReadStatus(result.state);
    if (result.state === 'live') {
      await writeLocalCache(OWNER_ACCOUNT_ID, {
        source: 'savant_live_snapshot',
        fetched_at: result.fetched_at,
        workspaces: result.workspaces,
      });
    }
  }, []);

  const setWorkspaceSourceMode = useCallback(
    (nextMode: WorkspaceSourceMode) => {
      setWorkspaceSourceModeState(nextMode);
      if (nextMode === 'live') {
        void refreshLiveWorkspaces();
      } else {
        readGenRef.current += 1;
        setWorkspaceReadStatus('idle');
      }
    },
    [refreshLiveWorkspaces],
  );

  const selectLiveWorkspace = useCallback((workspaceId: string | null) => {
    setSelectedLiveWorkspaceId(workspaceId);
  }, []);

  const toggleStatusFilter = useCallback((key: string) => {
    setStatusFilters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const togglePriorityFilter = useCallback((key: string) => {
    setPriorityFilters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => {
    setWorkspaceFilter('all');
    setStatusFilters(new Set());
    setPriorityFilters(new Set());
    setSearchQuery('');
  }, []);

  const selectWorkspace = useCallback(
    (workspaceId: string) => {
      const targetId = String(workspaceId || '');
      if (
        workspaces.some((w) => w.workspace_id === targetId) &&
        !filteredWorkspaces.some((w) => w.workspace_id === targetId)
      ) {
        setWorkspaceFilter('all');
        setSearchQuery('');
      }
      setSelectedWorkspaceId(targetId);
      setSelectedTaskId(null);
      setUnlinkedExpanded(false);
    },
    [workspaces, filteredWorkspaces],
  );

  const selectTask = useCallback((taskId: string) => {
    setSelectedTaskId(String(taskId));
    setChosenTaskId(String(taskId));
  }, []);

  const jumpToPipelineWorkspace = useCallback(
    (workspaceId: string, taskId?: string | null) => {
      const targetId = String(workspaceId || '');
      setModeState('demo');
      setWorkspaceFilter('all');
      setStatusFilters(new Set());
      setPriorityFilters(new Set());
      setSearchQuery('');
      if (targetId) {
        setSelectedWorkspaceId(targetId);
      }
      setSelectedTaskId(taskId ? String(taskId) : null);
      setChosenTaskId(taskId ? String(taskId) : null);
      setUnlinkedExpanded(false);
    },
    [],
  );

  const toggleUnlinked = useCallback(() => {
    setUnlinkedExpanded((prev) => !prev);
  }, []);

  const setNodePosition = useCallback(
    (taskId: string, x: number, y: number) => {
      const tid = String(taskId || '');
      const wsId = effectiveWorkspaceId;
      if (!tid || !wsId || !Number.isFinite(x) || !Number.isFinite(y)) return;
      setCustomPositions((prev) => ({
        ...prev,
        [wsId]: {
          ...(prev[wsId] || {}),
          [tid]: { x: Math.round(x), y: Math.round(y) },
        },
      }));
    },
    [effectiveWorkspaceId],
  );

  const approveSelectedTask = useCallback((taskId: string): SavantTask | null => {
    // Only the task the button named, never one chosen since.
    if (mode !== 'demo' || !effectiveTaskId || taskId !== effectiveTaskId) return null;
    let updatedTask: SavantTask | null = null;
    const nowIso = new Date().toISOString();
    const stamp = nowIso.slice(11, 19);

    setSnapshot((prev) => {
      const nextTasks = prev.tasks.map((t) => {
        if (String(t.task_id) !== effectiveTaskId) return t;
        const nextLog = [
          ...(Array.isArray(t.stepLog) ? t.stepLog : []),
          `${stamp} [sim:approve] Verified & marked done by ${t.verifier || 'Codex'}`,
        ].slice(-8);
        updatedTask = {
          ...t,
          status: 'done',
          gateState: 'VERIFIED',
          updated_at: nowIso,
          stepLog: nextLog,
        };
        return updatedTask;
      });
      return { ...prev, tasks: nextTasks };
    });

    return updatedTask;
  }, [mode, effectiveTaskId]);

  const reassignSelectedTask = useCallback((taskId: string): SavantTask | null => {
    // Only the task the button named, never one chosen since.
    if (mode !== 'demo' || !effectiveTaskId || taskId !== effectiveTaskId) return null;
    let updatedTask: SavantTask | null = null;
    const nowIso = new Date().toISOString();
    const stamp = nowIso.slice(11, 19);
    const harnessCycle = HARNESS_SPECS.map((h) => h.name);

    setSnapshot((prev) => {
      const nextTasks = prev.tasks.map((t) => {
        if (String(t.task_id) !== effectiveTaskId) return t;
        const curName = canonicalHarnessName(
          String(t.harness || '').replace(/\s*\(Design Sample\)/i, '').trim(),
        );
        const idx = harnessCycle.indexOf(curName);
        const nextHarness = harnessCycle[(idx + 1) % harnessCycle.length] || 'Claude';
        const nextLog = [
          ...(Array.isArray(t.stepLog) ? t.stepLog : []),
          `${stamp} [sim:reassign] Routed to ${nextHarness} (${t.workspaceMode || 'inherit'})`,
        ].slice(-8);
        updatedTask = {
          ...t,
          harness: nextHarness,
          updated_at: nowIso,
          stepLog: nextLog,
        };
        return updatedTask;
      });
      return { ...prev, tasks: nextTasks };
    });

    return updatedTask;
  }, [mode, effectiveTaskId]);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const liveHarnessNames = useMemo(() => liveHarnessNamesOf(snapshot.tasks), [snapshot.tasks]);
  const value = useMemo<EngineContextValue>(
    () => ({
      mode,
      status: mode === 'demo' ? 'ready' : 'error',
      error: mode === 'demo' ? null : 'Offline state preview (pure design surface)',
      workspaceSourceMode,
      workspaceReadStatus,
      liveWorkspaces,
      liveFetchedAt,
      selectedLiveWorkspaceId,
      workspaceFilter,
      statusFilters,
      priorityFilters,
      searchQuery,
      selectedWorkspaceId: effectiveWorkspaceId,
      selectedTaskId: effectiveTaskId,
      chosenTaskId,
      unlinkedExpanded,
      customPositions,
      workspaces,
      filteredWorkspaces,
      activeWorkspace,
      allWorkspaceTasks,
      filteredTasks,
      layout,
      selectedTask,
      refreshTick,
      liveHarnessNames,
      setMode,
      setWorkspaceSourceMode,
      refreshLiveWorkspaces,
      selectLiveWorkspace,
      setWorkspaceFilter,
      toggleStatusFilter,
      togglePriorityFilter,
      setSearchQuery,
      resetFilters,
      selectWorkspace,
      selectTask,
      jumpToPipelineWorkspace,
      setUnlinkedExpanded,
      toggleUnlinked,
      setNodePosition,
      approveSelectedTask,
      reassignSelectedTask,
      refresh,
    }),
    [
      mode,
      workspaceSourceMode,
      workspaceReadStatus,
      liveWorkspaces,
      liveFetchedAt,
      selectedLiveWorkspaceId,
      workspaceFilter,
      statusFilters,
      priorityFilters,
      searchQuery,
      effectiveWorkspaceId,
      chosenTaskId,
      effectiveTaskId,
      unlinkedExpanded,
      customPositions,
      workspaces,
      filteredWorkspaces,
      activeWorkspace,
      allWorkspaceTasks,
      filteredTasks,
      layout,
      selectedTask,
      refreshTick,
      setMode,
      setWorkspaceSourceMode,
      refreshLiveWorkspaces,
      selectLiveWorkspace,
      toggleStatusFilter,
      togglePriorityFilter,
      resetFilters,
      selectWorkspace,
      selectTask,
      jumpToPipelineWorkspace,
      toggleUnlinked,
      setNodePosition,
      approveSelectedTask,
      reassignSelectedTask,
      refresh,
      liveHarnessNames,
    ],
  );

  return (
    <EngineContext.Provider value={value}>
      <EngineMapProvider>{children}</EngineMapProvider>
    </EngineContext.Provider>
  );
}

export function useEngine(): EngineContextValue {
  const ctx = useContext(EngineContext);
  if (!ctx) {
    throw new Error('useEngine must be used inside <EngineProvider>');
  }
  return ctx;
}
