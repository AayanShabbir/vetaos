import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  HARNESS_COMM_SEED,
  HARNESS_PROVENANCE,
  UNAVAILABLE_ID_PREFIX,
  unavailableHarnessRecord,
  type CommMessage,
  type HarnessProvenance,
} from './engineProvenance';

export type ClusterFilter = 'all' | 'mapped' | 'local';
export type FleetFilter = 'all' | 'mapped' | 'local' | 'brand';
export type FleetViewMode = 'table' | 'cards';
export type FleetSimState = 'idle' | 'listening' | 'thinking' | 'tool-use' | 'focused';
export type HarnessAction = 'approve' | 'reject' | 'pause' | 'dispatch';

export interface HarnessOverride {
  gateState?: string;
  holoStatus?: 'working' | 'idle' | 'attention' | 'offline';
  holoLabel?: string;
  holoGlyph?: string;
  statusKey?: string;
  statusGlyph?: string;
  statusLabel?: string;
  sampleHeartbeat?: string;
  sampleTrace?: string[];
}

export interface EngineMapContextValue {
  selectedHarnessId: string;
  clusterFilter: ClusterFilter;
  harnessSearch: string;
  dockCollapsed: boolean;
  inspectorCollapsed: boolean;
  fleetFilter: FleetFilter;
  fleetView: FleetViewMode;
  fleetSimState: FleetSimState;
  fleetInspectorCollapsed: boolean;
  fleetControlRequested: boolean;
  commLog: Record<string, CommMessage[]>;
  overrides: Record<string, HarnessOverride>;
  selectHarness: (id: string) => void;
  setClusterFilter: (filter: ClusterFilter) => void;
  setHarnessSearch: (query: string) => void;
  clearSearch: () => void;
  toggleDock: () => void;
  toggleInspector: () => void;
  setFleetFilter: (filter: FleetFilter) => void;
  setFleetView: (view: FleetViewMode) => void;
  setFleetSimState: (state: FleetSimState) => void;
  toggleFleetInspector: () => void;
  requestFleetControl: () => void;
  consumeFleetControl: () => void;
  applyHarnessAction: (action: HarnessAction) => void;
  sendComm: (text: string) => void;
}

const EngineMapContext = createContext<EngineMapContextValue | null>(null);

function findProvenance(id: string): HarnessProvenance {
  if (id.startsWith(UNAVAILABLE_ID_PREFIX)) return unavailableHarnessRecord(id.slice(UNAVAILABLE_ID_PREFIX.length));
  // Unknown ids keep their own id and render as Unavailable harness; they never borrow another harness's identity.
  return HARNESS_PROVENANCE.find((item) => item.id === id || item.earthAnchorId === id) ?? { ...unavailableHarnessRecord(id), id };
}

function seedMessages(harnessId: string): CommMessage[] {
  const seed = HARNESS_COMM_SEED[harnessId] ?? [
    {
      sender: harnessId,
      text: 'Channel ready on local Engine control plane.',
      time: '11:00',
      role: 'harness' as const,
    },
  ];
  return seed.map((message) => ({ ...message }));
}

export function EngineMapProvider({ children }: { children: ReactNode }) {
  const [selectedHarnessId, setSelectedHarnessId] = useState('antigravity');
  const [clusterFilter, setClusterFilter] = useState<ClusterFilter>('all');
  const [harnessSearch, setHarnessSearch] = useState('');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>('all');
  const [fleetView, setFleetView] = useState<FleetViewMode>(() => {
    if (typeof window === 'undefined') return 'table';
    return new URLSearchParams(window.location.search).get('fleetView') === 'cards'
      ? 'cards'
      : 'table';
  });
  const [fleetSimState, setFleetSimState] = useState<FleetSimState>('idle');
  const [fleetInspectorCollapsed, setFleetInspectorCollapsed] = useState(false);
  const [fleetControlRequested, setFleetControlRequested] = useState(false);
  const [commLog, setCommLog] = useState<Record<string, CommMessage[]>>({});
  const [overrides, setOverrides] = useState<Record<string, HarnessOverride>>({});

  const selectHarness = useCallback((id: string) => {
    const harness = findProvenance(id);
    if (!harness) return;
    setSelectedHarnessId(harness.id);
    setInspectorCollapsed(false);
    window.dispatchEvent(
      new CustomEvent('veta:harness-select', {
        detail: {
          harness: { ...harness, id: harness.earthAnchorId || harness.id },
          harnessId: harness.id,
          canonicalHarness: harness,
        },
      }),
    );
  }, []);

  const clearSearch = useCallback(() => {
    setHarnessSearch('');
    setClusterFilter('all');
  }, []);

  const toggleDock = useCallback(() => setDockCollapsed((value) => !value), []);
  const toggleInspector = useCallback(() => setInspectorCollapsed((value) => !value), []);
  const toggleFleetInspector = useCallback(
    () => setFleetInspectorCollapsed((value) => !value),
    [],
  );

  const requestFleetControl = useCallback(() => setFleetControlRequested(true), []);
  const consumeFleetControl = useCallback(() => setFleetControlRequested(false), []);

  const applyHarnessAction = useCallback(
    (action: HarnessAction) => {
      const harness = findProvenance(selectedHarnessId);
      if (!harness) return;
      const next: HarnessOverride = {};
      if (action === 'approve') {
        next.gateState = 'VERIFIED';
        next.holoStatus = 'working';
        next.holoLabel = 'Working';
        next.holoGlyph = '●';
        next.statusKey = 'green';
        next.statusGlyph = '✓';
        next.statusLabel = 'Verified';
      } else if (action === 'reject') {
        next.gateState = 'BLOCKED';
        next.holoStatus = 'attention';
        next.holoLabel = 'Attention';
        next.holoGlyph = '▲';
        next.statusKey = 'amber';
        next.statusGlyph = '▲';
        next.statusLabel = 'Blocked';
      } else if (action === 'pause') {
        next.holoStatus = 'idle';
        next.holoLabel = 'Idle';
        next.holoGlyph = '○';
        next.statusKey = 'neutral';
        next.statusGlyph = '○';
        next.statusLabel = 'Paused';
      } else {
        next.gateState = 'AWAITING APPROVAL';
        next.holoStatus = 'working';
        next.holoLabel = 'Working';
        next.holoGlyph = '●';
        next.statusKey = 'blue';
        next.statusGlyph = '●';
        next.statusLabel = 'Running';
      }
      const stamp = new Date().toISOString().slice(11, 19);
      setOverrides((prev) => {
        const current = prev[harness.id] ?? {};
        const trace = [...(current.sampleTrace ?? harness.sampleTrace), `${stamp} [sim:${action}] ${harness.name} -> ${next.gateState ?? current.gateState ?? harness.gateState} (${next.holoLabel})`];
        return {
          ...prev,
          [harness.id]: {
            ...current,
            ...next,
            sampleHeartbeat: 'just now',
            sampleTrace: trace.slice(-8),
          },
        };
      });
    },
    [selectedHarnessId],
  );

  const sendComm = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      const harness = findProvenance(selectedHarnessId);
      if (!harness) return;
      const stamp = new Date().toISOString().slice(11, 16);
      const gate = overrides[harness.id]?.gateState ?? harness.gateState;
      setCommLog((prev) => {
        const current = prev[harness.id] ?? seedMessages(harness.id);
        const next = [
          ...current,
          { sender: 'Operator', text, time: stamp, role: 'user' as const },
          {
            sender: harness.name,
            text: `Queued on ${harness.workspaceMode || 'inherit'} lane (${gate || 'UNVERIFIED'}): "${text.slice(0, 68)}"`,
            time: stamp,
            role: 'harness' as const,
          },
        ];
        return { ...prev, [harness.id]: next.slice(-14) };
      });
    },
    [overrides, selectedHarnessId],
  );

  const value = useMemo<EngineMapContextValue>(
    () => ({
      selectedHarnessId,
      clusterFilter,
      harnessSearch,
      dockCollapsed,
      inspectorCollapsed,
      fleetFilter,
      fleetView,
      fleetSimState,
      fleetInspectorCollapsed,
      fleetControlRequested,
      commLog,
      overrides,
      selectHarness,
      setClusterFilter,
      setHarnessSearch,
      clearSearch,
      toggleDock,
      toggleInspector,
      setFleetFilter,
      setFleetView,
      setFleetSimState,
      toggleFleetInspector,
      requestFleetControl,
      consumeFleetControl,
      applyHarnessAction,
      sendComm,
    }),
    [
      selectedHarnessId,
      clusterFilter,
      harnessSearch,
      dockCollapsed,
      inspectorCollapsed,
      fleetFilter,
      fleetView,
      fleetSimState,
      fleetInspectorCollapsed,
      fleetControlRequested,
      commLog,
      overrides,
      selectHarness,
      clearSearch,
      toggleDock,
      toggleInspector,
      toggleFleetInspector,
      requestFleetControl,
      consumeFleetControl,
      applyHarnessAction,
      sendComm,
    ],
  );

  return <EngineMapContext.Provider value={value}>{children}</EngineMapContext.Provider>;
}

export function useEngineMap(): EngineMapContextValue {
  const ctx = useContext(EngineMapContext);
  if (!ctx) {
    throw new Error('useEngineMap must be used inside <EngineMapProvider>');
  }
  return ctx;
}

export function resolveHarness(
  id: string,
  overrides: Record<string, HarnessOverride>,
): HarnessProvenance {
  const base = findProvenance(id);
  const extra = overrides[base.id];
  return extra ? { ...base, ...extra, sampleTrace: extra.sampleTrace ?? base.sampleTrace } : base;
}

export function commMessages(
  harnessId: string,
  commLog: Record<string, CommMessage[]>,
): CommMessage[] {
  return commLog[harnessId] ?? seedMessages(harnessId);
}

export function matchesCluster(harness: HarnessProvenance, cluster: ClusterFilter): boolean {
  if (cluster === 'mapped') return harness.mapped;
  if (cluster === 'local') return harness.cluster === 'local';
  return true;
}
