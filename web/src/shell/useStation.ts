import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DEFAULT_SUB_TABS,
  ENGINE_ROUTE_MAP,
  STATION_ROUTE_MAP,
  type AppleStationId,
  type EngineTabId,
  type StationId,
  type SubTabStation,
} from '../data/shell';

export interface AthenaMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface StationResolution {
  domain: StationId;
  activeTab: StationId | EngineTabId;
  engineTab: EngineTabId;
  subView?: 'workspaces';
}

const APPLE_STATIONS: ReadonlySet<string> = new Set([
  'life',
  'school',
  'fitness',
  'money',
  'knowledge',
  'settings',
]);

const ENGINE_TABS: ReadonlySet<string> = new Set([
  'orbital',
  'pipelines',
  'plan',
  'fleet',
  'overview',
  'system',
]);

function mapLegacyToken(
  rawToken: string | null,
  lastEngineTab: EngineTabId,
): StationResolution | null {
  if (!rawToken) return null;
  const token = rawToken.trim().toLowerCase();
  if (!token) return null;

  if (token === 'vault' || token === 'knowledge') {
    return { domain: 'knowledge', activeTab: 'knowledge', engineTab: lastEngineTab };
  }
  if (APPLE_STATIONS.has(token)) {
    const id = token as AppleStationId;
    return { domain: id, activeTab: id, engineTab: lastEngineTab };
  }
  if (token === 'engine') {
    return { domain: 'engine', activeTab: lastEngineTab, engineTab: lastEngineTab };
  }
  if (ENGINE_TABS.has(token)) {
    const tab = token as EngineTabId;
    return { domain: 'engine', activeTab: tab, engineTab: tab };
  }
  return null;
}

export function resolveStationFromLocation(
  pathname: string,
  search: string,
  hash: string,
  lastEngineTab: EngineTabId = 'orbital',
): StationResolution {
  const params = new URLSearchParams(search);
  const tabParam = params.get('tab');
  if (tabParam) {
    const fromTab = mapLegacyToken(tabParam, lastEngineTab);
    if (fromTab) return fromTab;
  }

  const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;
  if (cleanHash && !cleanHash.startsWith('figmacapture')) {
    const fromHash = mapLegacyToken(cleanHash, lastEngineTab);
    if (fromHash) return fromHash;
  }

  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/') {
    return { domain: 'life', activeTab: 'life', engineTab: lastEngineTab };
  }
  const seg = normalized.slice(1);
  if (APPLE_STATIONS.has(seg)) {
    const id = seg as AppleStationId;
    return { domain: id, activeTab: id, engineTab: lastEngineTab };
  }
  if (normalized === '/engine' || normalized === '/engine/map') {
    return { domain: 'engine', activeTab: 'orbital', engineTab: 'orbital' };
  }
  if (normalized === '/engine/pipelines') {
    return { domain: 'engine', activeTab: 'pipelines', engineTab: 'pipelines' };
  }
  if (normalized === '/engine/plan') {
    return { domain: 'engine', activeTab: 'plan', engineTab: 'plan' };
  }
  if (normalized === '/engine/workspaces') {
    return {
      domain: 'engine',
      activeTab: 'pipelines',
      engineTab: 'pipelines',
      subView: 'workspaces',
    };
  }
  if (normalized === '/engine/fleet') {
    return { domain: 'engine', activeTab: 'fleet', engineTab: 'fleet' };
  }
  if (normalized === '/engine/overview') {
    return { domain: 'engine', activeTab: 'overview', engineTab: 'overview' };
  }
  if (normalized === '/engine/system') {
    return { domain: 'engine', activeTab: 'system', engineTab: 'system' };
  }

  return { domain: 'life', activeTab: 'life', engineTab: lastEngineTab };
}

function readInitialSubTabs(search: string): Record<SubTabStation, string> {
  const params = new URLSearchParams(search);
  const next = { ...DEFAULT_SUB_TABS };
  (Object.keys(DEFAULT_SUB_TABS) as SubTabStation[]).forEach((key) => {
    const val = params.get(key);
    if (val) next[key] = val;
  });
  return next;
}

export interface StationContextValue {
  activeDomain: StationId;
  activeTab: StationId | EngineTabId;
  activeEngineTab: EngineTabId;
  subView?: 'workspaces';
  previousStation: AppleStationId;
  activeSubTabs: Record<SubTabStation, string>;
  spotlightOpen: boolean;
  athenaOpen: boolean;
  commandPaletteOpen: boolean;
  athenaMessages: readonly AthenaMessage[];
  selectStation: (id: StationId | 'vault' | EngineTabId, opts?: { subTab?: EngineTabId }) => void;
  selectEngineTab: (tab: EngineTabId) => void;
  selectSubTab: (station: SubTabStation, subId: string) => void;
  leaveEngine: () => void;
  openSpotlight: () => void;
  closeSpotlight: () => void;
  toggleSpotlight: () => void;
  openAthena: (initialPrompt?: string) => void;
  closeAthena: () => void;
  toggleAthena: () => void;
  sendAthenaMessage: (text: string) => void;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  toggleCommandPalette: () => void;
}

const StationContext = createContext<StationContextValue | null>(null);

function isReducedMotionActive(): boolean {
  if (document.documentElement.getAttribute('data-motion') === 'reduced') return true;
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

declare global {
  interface Window {
    __vetaTabs?: Record<string, unknown>;
    __vetaShell?: Record<string, unknown>;
  }
}

export function StationProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();

  const [lastEngineTab, setLastEngineTab] = useState<EngineTabId>('orbital');
  const [previousStation, setPreviousStation] = useState<AppleStationId>('life');
  const [activeSubTabs, setActiveSubTabs] = useState<Record<SubTabStation, string>>(() =>
    readInitialSubTabs(location.search),
  );

  const initialParams = new URLSearchParams(location.search);
  const [spotlightOpen, setSpotlightOpen] = useState(
    () => initialParams.get('spotlight') === 'open',
  );
  const [athenaOpen, setAthenaOpen] = useState(() => initialParams.get('ai') === 'open');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [athenaMessages, setAthenaMessages] = useState<AthenaMessage[]>([]);

  // Back/Forward restore the Life pane from the URL. selectSubTab writes ?life= via replaceState and keeps state in sync itself.
  useEffect(() => {
    const onPop = () => {
      const life = new URLSearchParams(window.location.search).get('life') ?? 'today';
      setActiveSubTabs((prev) => (prev.life === life ? prev : { ...prev, life }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const resolution = useMemo(
    () =>
      resolveStationFromLocation(
        location.pathname,
        location.search,
        location.hash,
        lastEngineTab,
      ),
    [location.pathname, location.search, location.hash, lastEngineTab],
  );

  const prevDomainRef = useRef<StationId>(resolution.domain);
  const leavingTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const prev = prevDomainRef.current;
    prevDomainRef.current = resolution.domain;

    root.dataset.domain = resolution.domain;
    root.dataset.space = resolution.domain === 'engine' ? 'engine' : 'apple';

    if (prev === 'engine' && resolution.domain !== 'engine' && !isReducedMotionActive()) {
      if (leavingTimerRef.current !== null) {
        window.clearTimeout(leavingTimerRef.current);
      }
      root.classList.add('is-leaving-engine');
      leavingTimerRef.current = window.setTimeout(() => {
        leavingTimerRef.current = null;
        root.classList.remove('is-leaving-engine');
      }, 270);
    }
  }, [resolution.domain]);

  useEffect(() => {
    return () => {
      if (leavingTimerRef.current !== null) {
        window.clearTimeout(leavingTimerRef.current);
      }
    };
  }, []);

  const selectStation = useCallback(
    (id: StationId | 'vault' | EngineTabId, opts?: { subTab?: EngineTabId }) => {
      const normalized = id === 'vault' ? 'knowledge' : id;

      if (ENGINE_TABS.has(normalized)) {
        const engTab = normalized as EngineTabId;
        if (resolution.domain !== 'engine') {
          setPreviousStation(resolution.domain);
        }
        setLastEngineTab(engTab);
        navigate(ENGINE_ROUTE_MAP[engTab]);
        return;
      }

      if (normalized === 'engine') {
        if (resolution.domain !== 'engine') {
          setPreviousStation(resolution.domain);
        }
        const targetTab = opts?.subTab ?? lastEngineTab;
        setLastEngineTab(targetTab);
        navigate(ENGINE_ROUTE_MAP[targetTab]);
        return;
      }

      const appleId = normalized as AppleStationId;
      setPreviousStation(appleId);
      navigate(STATION_ROUTE_MAP[appleId]);
    },
    [lastEngineTab, navigate, resolution.domain],
  );

  const selectEngineTab = useCallback(
    (tab: EngineTabId) => {
      if (resolution.domain !== 'engine') {
        setPreviousStation(resolution.domain);
      }
      setLastEngineTab(tab);
      navigate(ENGINE_ROUTE_MAP[tab]);
    },
    [navigate, resolution.domain],
  );

  const selectSubTab = useCallback((station: SubTabStation, subId: string) => {
    setActiveSubTabs((prev) => ({ ...prev, [station]: subId }));
    try {
      const url = new URL(window.location.href);
      if (station === 'life' && subId === 'today') {
        url.searchParams.delete('life');
      } else {
        url.searchParams.set(station, subId);
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore in non-browser/MemoryRouter contexts
    }
  }, []);

  const leaveEngine = useCallback(() => {
    selectStation(previousStation || 'life');
  }, [previousStation, selectStation]);

  const openSpotlight = useCallback(() => setSpotlightOpen(true), []);
  const closeSpotlight = useCallback(() => setSpotlightOpen(false), []);
  const toggleSpotlight = useCallback(() => setSpotlightOpen((v) => !v), []);

  const sendAthenaMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const stationLabel =
        resolution.domain.charAt(0).toUpperCase() + resolution.domain.slice(1);
      setAthenaMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}-${prev.length}`, role: 'user', text: trimmed },
        {
          id: `a-${Date.now()}-${prev.length}`,
          role: 'assistant',
          text: `Veta (${stationLabel}) noted: "${trimmed}".`,
        },
      ]);
    },
    [resolution.domain],
  );

  const openAthena = useCallback(
    (initialPrompt?: string) => {
      setAthenaOpen(true);
      if (initialPrompt) {
        sendAthenaMessage(initialPrompt);
      }
    },
    [sendAthenaMessage],
  );
  const closeAthena = useCallback(() => setAthenaOpen(false), []);
  const toggleAthena = useCallback(() => setAthenaOpen((v) => !v), []);

  const openCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const closeCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);
  const toggleCommandPalette = useCallback(() => setCommandPaletteOpen((v) => !v), []);

  useEffect(() => {
    const bridge = {
      activeDomain: resolution.domain,
      activeTab: resolution.activeTab,
      selectTab: (tab: EngineTabId) => selectEngineTab(tab),
      selectVetaDomain: (id: StationId | 'vault') => selectStation(id),
      openCommandPalette,
      closeCommandPalette,
      getState: () => ({
        activeDomain: resolution.domain,
        activeTab: resolution.activeTab,
        engineTab: resolution.engineTab,
        previousStation,
      }),
    };
    window.__vetaTabs = bridge;
    window.__vetaShell = bridge;
    return () => {
      delete window.__vetaTabs;
      delete window.__vetaShell;
    };
  }, [
    resolution.domain,
    resolution.activeTab,
    resolution.engineTab,
    previousStation,
    selectEngineTab,
    selectStation,
    openCommandPalette,
    closeCommandPalette,
  ]);

  const value = useMemo<StationContextValue>(
    () => ({
      activeDomain: resolution.domain,
      activeTab: resolution.activeTab,
      activeEngineTab: resolution.engineTab,
      subView: resolution.subView,
      previousStation,
      activeSubTabs,
      spotlightOpen,
      athenaOpen,
      commandPaletteOpen,
      athenaMessages,
      selectStation,
      selectEngineTab,
      selectSubTab,
      leaveEngine,
      openSpotlight,
      closeSpotlight,
      toggleSpotlight,
      openAthena,
      closeAthena,
      toggleAthena,
      sendAthenaMessage,
      openCommandPalette,
      closeCommandPalette,
      toggleCommandPalette,
    }),
    [
      resolution.domain,
      resolution.activeTab,
      resolution.engineTab,
      resolution.subView,
      previousStation,
      activeSubTabs,
      spotlightOpen,
      athenaOpen,
      commandPaletteOpen,
      athenaMessages,
      selectStation,
      selectEngineTab,
      selectSubTab,
      leaveEngine,
      openSpotlight,
      closeSpotlight,
      toggleSpotlight,
      openAthena,
      closeAthena,
      toggleAthena,
      sendAthenaMessage,
      openCommandPalette,
      closeCommandPalette,
      toggleCommandPalette,
    ],
  );

  return createElement(StationContext.Provider, { value }, children);
}

export function useStation(): StationContextValue {
  const ctx = useContext(StationContext);
  if (!ctx) {
    throw new Error('useStation must be used inside <StationProvider>');
  }
  return ctx;
}
