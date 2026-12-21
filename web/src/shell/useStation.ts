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
  subView?: 'workspaces' | 'workspace';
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
  'approval',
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
  if (normalized === '/engine/workspace') {
    return {
      domain: 'engine',
      activeTab: 'orbital',
      engineTab: 'orbital',
      subView: 'workspace',
    };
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
  if (normalized === '/engine/approval') {
    return { domain: 'engine', activeTab: 'approval', engineTab: 'approval' };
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
  subView?: 'workspaces' | 'workspace';
  previousStation: AppleStationId;
  activeSubTabs: Record<SubTabStation, string>;
  spotlightOpen: boolean;
  athenaOpen: boolean;
  commandPaletteOpen: boolean;
  athenaMessages: readonly AthenaMessage[];
  draft: string;
  draftSavedAt: string | null;
  draftCaret: number;
  draftLength: number;
  setDraft: (text: string, caret?: number) => void;
  selectStation: (
    id: StationId | 'vault' | EngineTabId,
    opts?: { subTab?: EngineTabId; returnFocusSelector?: string },
  ) => void;
  selectEngineTab: (tab: EngineTabId) => void;
  selectSubTab: (station: SubTabStation, subId: string) => void;
  openEngineWorkspace: (returnFocusSelector?: string) => void;
  leaveWorkspaceToEarth: () => void;
  leaveStation: () => void;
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

export const StationContext = createContext<StationContextValue | null>(null);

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

interface SharedDraftState {
  text: string;
  savedAt: string | null;
  caret: number;
  length: number;
}

const SHARED_DRAFT_KEY = 'vetaos.sharedDraft';

function readSharedDraft(): SharedDraftState {
  const empty: SharedDraftState = { text: '', savedAt: null, caret: 0, length: 0 };
  try {
    const raw = window.localStorage.getItem(SHARED_DRAFT_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<SharedDraftState>;
    if (typeof parsed.text !== 'string') return empty;
    return {
      text: parsed.text,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null,
      caret: typeof parsed.caret === 'number' ? parsed.caret : parsed.text.length,
      length: typeof parsed.length === 'number' ? parsed.length : parsed.text.length,
    };
  } catch {
    return empty;
  }
}

interface SavedViewContext {
  focusSelector: string | null;
  scrollTops: Array<{ selector: string; top: number }>;
}

function captureFocusSelector(fallbackSelector?: string): string | null {
  if (typeof document === 'undefined') return fallbackSelector ?? null;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && active !== document.documentElement) {
    const testId = active.getAttribute('data-testid');
    if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
    const lifeId = active.getAttribute('data-life-id');
    if (lifeId) return `[data-life-id="${CSS.escape(lifeId)}"]`;
    if (active.id) return `#${CSS.escape(active.id)}`;
  }
  return fallbackSelector ?? null;
}

function captureScrollTops(selectors: readonly string[]): Array<{ selector: string; top: number }> {
  if (typeof document === 'undefined') return [];
  const out: Array<{ selector: string; top: number }> = [];
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && el.scrollTop > 0) {
      out.push({ selector, top: el.scrollTop });
    }
  }
  return out;
}

function restoreSavedContext(saved: SavedViewContext | null): void {
  if (!saved || typeof document === 'undefined') return;
  for (const entry of saved.scrollTops) {
    const el = document.querySelector<HTMLElement>(entry.selector);
    if (el) el.scrollTop = entry.top;
  }
  if (saved.focusSelector) {
    const target = document.querySelector<HTMLElement>(saved.focusSelector);
    if (target && !target.hasAttribute('disabled')) {
      target.focus({ preventScroll: true });
    }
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
  const [restoreState, setRestoreState] = useState<{
    seq: number;
    apple: Partial<Record<AppleStationId, SavedViewContext>>;
    earth: SavedViewContext | null;
    pending:
      | { seq: number; kind: 'apple'; station: AppleStationId }
      | { seq: number; kind: 'earth' }
      | null;
  }>({ seq: 0, apple: {}, earth: null, pending: null });
  const handledRestoreSeqRef = useRef(0);
  const [forwardFocus, setForwardFocus] = useState<{ seq: number; selector: string } | null>(null);
  const handledForwardFocusRef = useRef(0);
  const [stationReturn, setStationReturn] = useState<{ target: StationId; seq: number } | null>(null);

  const initialParams = new URLSearchParams(location.search);
  const [spotlightOpen, setSpotlightOpen] = useState(
    () => initialParams.get('spotlight') === 'open',
  );
  const [athenaOpen, setAthenaOpen] = useState(() => initialParams.get('ai') === 'open');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [athenaMessages, setAthenaMessages] = useState<AthenaMessage[]>([]);
  const [sharedDraft, setSharedDraftState] = useState<SharedDraftState>(() => readSharedDraft());

  const setDraft = useCallback((text: string, caret: number = text.length) => {
    const savedAt = text ? new Date().toISOString() : null;
    const next: SharedDraftState = {
      text,
      savedAt,
      caret: Math.min(Math.max(caret, 0), text.length),
      length: text.length,
    };
    setSharedDraftState(next);
    try {
      if (text) window.localStorage.setItem(SHARED_DRAFT_KEY, JSON.stringify(next));
      else window.localStorage.removeItem(SHARED_DRAFT_KEY);
    } catch {
      // Draft persistence is local and best-effort; the in-memory draft still works.
    }
  }, []);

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

  useLayoutEffect(() => {
    const pending = restoreState.pending;
    if (!pending || pending.seq === handledRestoreSeqRef.current) return;
    if (pending.kind === 'apple' && resolution.domain === pending.station) {
      handledRestoreSeqRef.current = pending.seq;
      restoreSavedContext(restoreState.apple[pending.station] ?? null);
    } else if (
      pending.kind === 'earth' &&
      resolution.domain === 'engine' &&
      resolution.engineTab === 'orbital' &&
      resolution.subView !== 'workspace'
    ) {
      handledRestoreSeqRef.current = pending.seq;
      restoreSavedContext(restoreState.earth);
    }
  }, [resolution.domain, resolution.engineTab, resolution.subView, restoreState]);

  // Forward journey entry moves keyboard focus onto the next control instead of dropping it on <body>.
  useLayoutEffect(() => {
    if (!forwardFocus || forwardFocus.seq === handledForwardFocusRef.current) return;
    if (
      resolution.domain !== 'engine' ||
      resolution.engineTab !== 'orbital' ||
      resolution.subView === 'workspace'
    ) {
      return;
    }
    const target = document.querySelector<HTMLElement>(forwardFocus.selector);
    if (!target) return;
    handledForwardFocusRef.current = forwardFocus.seq;
    target.focus({ preventScroll: true });
  }, [forwardFocus, resolution]);

  useEffect(() => {
    return () => {
      if (leavingTimerRef.current !== null) {
        window.clearTimeout(leavingTimerRef.current);
      }
    };
  }, []);

  const navigateIfChanged = useCallback(
    (target: string) => {
      const current = `${location.pathname}${location.search}`;
      if (current === target) return;
      navigate(target);
    },
    [location.pathname, location.search, navigate],
  );

  const captureAppleReturnContext = useCallback(
    (station: AppleStationId, fallbackFocusSelector?: string) => {
      const snapshot: SavedViewContext = {
        focusSelector: captureFocusSelector(fallbackFocusSelector),
        scrollTops: captureScrollTops([
          `#${station}-list [data-${station}-pane]`,
          `#${station}-list`,
          `#${station}-inspector`,
        ]),
      };
      setRestoreState((prev) => ({
        ...prev,
        apple: { ...prev.apple, [station]: snapshot },
      }));
    },
    [],
  );

  const selectStation = useCallback(
    (
      id: StationId | 'vault' | EngineTabId,
      opts?: { subTab?: EngineTabId; returnFocusSelector?: string },
    ) => {
      const normalized = id === 'vault' ? 'knowledge' : id;

      if (ENGINE_TABS.has(normalized)) {
        const engTab = normalized as EngineTabId;
        if (resolution.domain !== 'engine') {
          captureAppleReturnContext(resolution.domain, opts?.returnFocusSelector);
          setPreviousStation(resolution.domain);
        }
        setLastEngineTab(engTab);
        navigateIfChanged(ENGINE_ROUTE_MAP[engTab]);
        return;
      }

      if (normalized === 'engine') {
        if (resolution.domain !== 'engine') {
          captureAppleReturnContext(resolution.domain, opts?.returnFocusSelector);
          setPreviousStation(resolution.domain);
        }
        const targetTab = opts?.subTab ?? lastEngineTab;
        setLastEngineTab(targetTab);
        if (targetTab === 'orbital') {
          setForwardFocus((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            selector: '[data-testid="earth-open-workspace"]',
          }));
        }
        navigateIfChanged(ENGINE_ROUTE_MAP[targetTab]);
        return;
      }

      const appleId = normalized as AppleStationId;
      if (resolution.domain !== appleId) {
        setStationReturn((prev) => ({ target: resolution.domain, seq: (prev?.seq ?? 0) + 1 }));
      }
      setRestoreState((prev) => ({ ...prev, pending: null }));
      setPreviousStation(appleId);
      navigateIfChanged(STATION_ROUTE_MAP[appleId]);
    },
    [captureAppleReturnContext, lastEngineTab, navigateIfChanged, resolution.domain],
  );

  const selectEngineTab = useCallback(
    (tab: EngineTabId) => {
      if (resolution.domain !== 'engine') {
        captureAppleReturnContext(resolution.domain);
        setPreviousStation(resolution.domain);
      }
      setLastEngineTab(tab);
      navigateIfChanged(ENGINE_ROUTE_MAP[tab]);
    },
    [captureAppleReturnContext, navigateIfChanged, resolution.domain],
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

  const openEngineWorkspace = useCallback(
    (returnFocusSelector?: string) => {
      if (resolution.domain !== 'engine') {
        captureAppleReturnContext(resolution.domain);
        setPreviousStation(resolution.domain);
      }
      const earthSnapshot: SavedViewContext = {
        focusSelector: captureFocusSelector(
          returnFocusSelector ?? '[data-testid="earth-open-workspace"]',
        ),
        scrollTops: captureScrollTops(['#dock-scroll-area', '.inspectorScroll']),
      };
      setRestoreState((prev) => ({ ...prev, earth: earthSnapshot }));
      setLastEngineTab('orbital');
      navigateIfChanged('/engine/workspace');
    },
    [captureAppleReturnContext, navigateIfChanged, resolution.domain],
  );

  const leaveWorkspaceToEarth = useCallback(() => {
    setRestoreState((prev) => {
      const seq = prev.seq + 1;
      return { ...prev, seq, pending: { seq, kind: 'earth' } };
    });
    setLastEngineTab('orbital');
    navigateIfChanged(ENGINE_ROUTE_MAP.orbital);
  }, [navigateIfChanged]);

  const leaveEngine = useCallback(() => {
    const target = previousStation || 'life';
    setRestoreState((prev) => {
      const seq = prev.seq + 1;
      return { ...prev, seq, pending: { seq, kind: 'apple', station: target } };
    });
    const subTab = activeSubTabs[target];
    const defaultSub = DEFAULT_SUB_TABS[target];
    const suffix = subTab && subTab !== defaultSub ? `?${target}=${encodeURIComponent(subTab)}` : '';
    navigateIfChanged(`${STATION_ROUTE_MAP[target]}${suffix}`);
  }, [activeSubTabs, navigateIfChanged, previousStation]);

  const leaveStation = useCallback(() => {
    const current = resolution.domain;
    let target: StationId = stationReturn?.target ?? 'life';
    if (target === current) target = 'life';

    if (target === 'engine') {
      setRestoreState((prev) => {
        const seq = prev.seq + 1;
        return {
          ...prev,
          seq,
          earth: { focusSelector: '[data-testid="dock-engine"]', scrollTops: [] },
          pending: { seq, kind: 'earth' },
        };
      });
      setLastEngineTab('orbital');
      navigateIfChanged(ENGINE_ROUTE_MAP.orbital);
      return;
    }

    const targetApple = target as AppleStationId;
    setRestoreState((prev) => {
      const seq = prev.seq + 1;
      return {
        ...prev,
        seq,
        apple: {
          ...prev.apple,
          [targetApple]: {
            focusSelector: `[data-testid="dock-${CSS.escape(targetApple)}"]`,
            scrollTops: [],
          },
        },
        pending: { seq, kind: 'apple', station: targetApple },
      };
    });
    const subTab = activeSubTabs[targetApple];
    const defaultSub = DEFAULT_SUB_TABS[targetApple];
    const suffix = subTab && subTab !== defaultSub ? `?${targetApple}=${encodeURIComponent(subTab)}` : '';
    navigateIfChanged(`${STATION_ROUTE_MAP[targetApple]}${suffix}`);
  }, [activeSubTabs, navigateIfChanged, resolution.domain, stationReturn]);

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
      draft: sharedDraft.text,
      draftSavedAt: sharedDraft.savedAt,
      draftCaret: sharedDraft.caret,
      draftLength: sharedDraft.length,
      setDraft,
      selectStation,
      selectEngineTab,
      selectSubTab,
      openEngineWorkspace,
      leaveWorkspaceToEarth,
      leaveStation,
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
      sharedDraft,
      setDraft,
      selectStation,
      selectEngineTab,
      selectSubTab,
      openEngineWorkspace,
      leaveWorkspaceToEarth,
      leaveStation,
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
