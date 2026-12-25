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
  ENGINE_TAB_LABELS,
  ENGINE_TAB_ORDER,
  hasPanes,
  STATIONS,
  STATION_ROUTE_MAP,
  type AppleStationId,
  type EngineTabId,
  type StationId,
  type SubTabStation,
} from '../data/shell';
import { createVetaChat, type VetaChat, type VetaTurn } from './veta/chat';
import { offlineClient, type VetaClient, type VetaScreen } from './veta/client';

export type AthenaMessage = VetaTurn;

export interface StationResolution {
  domain: StationId;
  activeTab: StationId | EngineTabId;
  engineTab: EngineTabId;
  subView?: 'workspaces' | 'workspace';
}

const APPLE_STATIONS: ReadonlySet<string> = new Set(Object.keys(STATION_ROUTE_MAP));

const ENGINE_TABS: ReadonlySet<string> = new Set(ENGINE_TAB_ORDER);
const tabAt = (path: string) => ENGINE_TAB_ORDER.find((tab) => ENGINE_ROUTE_MAP[tab] === path);

/** Veta on the whole screen. It is no station: the screen it was opened from stays below it. */
export const VETA_PATH = '/veta';
const isVetaPath = (pathname: string) => pathname.replace(/\/+$/, '') === VETA_PATH;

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
  if (normalized === '/engine/workspaces') {
    return {
      domain: 'engine',
      activeTab: 'pipelines',
      engineTab: 'pipelines',
      subView: 'workspaces',
    };
  }
  const tab = tabAt(normalized);
  if (tab) return { domain: 'engine', activeTab: tab, engineTab: tab };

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

/**
 * The panes that an address names: every sub-tab in its query, and for the station itself the first
 * pane when the query is silent.
 */
function subTabsAt(
  prev: Record<SubTabStation, string>,
  station: StationId,
  search: string,
): Record<SubTabStation, string> {
  const params = new URLSearchParams(search);
  const next = { ...prev };
  for (const key of Object.keys(DEFAULT_SUB_TABS) as SubTabStation[]) {
    const named = params.get(key);
    if (named) next[key] = named;
    else if (key === station) next[key] = DEFAULT_SUB_TABS[key];
  }
  return next;
}

/** The address of a station with the pane that was chosen in it last. */
function addressOf(station: AppleStationId, panes: Record<SubTabStation, string>): string {
  const pane = hasPanes(station) ? panes[station] : undefined;
  const query = pane && hasPanes(station) && pane !== DEFAULT_SUB_TABS[station] ? `?${station}=${encodeURIComponent(pane)}` : '';
  return `${STATION_ROUTE_MAP[station]}${query}`;
}

export interface StationContextValue {
  activeDomain: StationId;
  activeTab: StationId | EngineTabId;
  activeEngineTab: EngineTabId;
  subView?: 'workspaces' | 'workspace';
  previousStation: AppleStationId;
  /** True on the /veta page. Every `active…` field above then speaks of the screen below it. */
  onVeta: boolean;
  /** False when /veta was opened by its address, so that no screen is below it. */
  hasScreen: boolean;
  leaveVeta: () => void;
  activeSubTabs: Record<SubTabStation, string>;
  spotlightOpen: boolean;
  athenaOpen: boolean;
  commandPaletteOpen: boolean;
  /** The conversation. It is a store of its own, so a streamed answer does not redraw the stations. */
  veta: VetaChat;
  /** What Veta is told about where the owner is. */
  vetaScreen: VetaScreen;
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
  leaveWorkspaceToMap: () => void;
  leaveStation: () => void;
  leaveEngine: () => void;
  openSpotlight: () => void;
  closeSpotlight: () => void;
  toggleSpotlight: () => void;
  openAthena: (initialPrompt?: string) => void;
  closeAthena: () => void;
  toggleAthena: () => void;
  /** Opens a place inside VetaOS by its path, and keeps the way back from Engine. */
  openPlace: (path: string) => void;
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

function readSharedDraft(): SharedDraftState {
  // Legacy key vetaos.sharedDraft is neither read nor deleted: it may hold user content and has no isolated owner.
  return { text: '', savedAt: null, caret: 0, length: 0 };
}

interface SavedViewContext {
  focusSelector: string | null;
  scrollTops: Array<{ selector: string; top: number }>;
}

function captureFocusSelector(fallbackSelector?: string): string | null {
  if (typeof document === 'undefined') return fallbackSelector ?? null;
  const active = document.activeElement;
  // Veta stays open beside the stations, so her controls are no place to come back to.
  const inVeta = active?.closest('#veta-ai-drawer, #veta-page');
  if (active instanceof HTMLElement && !inVeta && active !== document.body && active !== document.documentElement) {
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

export function StationProvider({
  children,
  vetaClient = offlineClient,
}: {
  children: ReactNode;
  vetaClient?: VetaClient;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const onVeta = isVetaPath(location.pathname);
  const [below, setBelow] = useState(() => (onVeta ? null : location));
  if (!onVeta && below !== location) setBelow(location);
  const place = onVeta ? below : location;

  const [lastEngineTab, setLastEngineTab] = useState<EngineTabId>('orbital');
  const [previousStation, setPreviousStation] = useState<AppleStationId>('life');
  const [activeSubTabs, setActiveSubTabs] = useState<Record<SubTabStation, string>>(() =>
    readInitialSubTabs(location.search),
  );
  const [restoreState, setRestoreState] = useState<{
    seq: number;
    apple: Partial<Record<AppleStationId, SavedViewContext>>;
    map: SavedViewContext | null;
    pending:
      | { seq: number; kind: 'apple'; station: AppleStationId }
      | { seq: number; kind: 'map' }
      | null;
  }>({ seq: 0, apple: {}, map: null, pending: null });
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
  const [veta] = useState(() => createVetaChat(vetaClient));
  const [sharedDraft, setSharedDraftState] = useState<SharedDraftState>(() => readSharedDraft());

  const setDraft = useCallback((text: string, caret: number = text.length) => {
    const savedAt = text ? new Date().toISOString() : null;
    const next: SharedDraftState = {
      text,
      savedAt,
      caret: Number.isFinite(caret) ? Math.min(Math.max(caret, 0), text.length) : text.length,
      length: text.length,
    };
    setSharedDraftState(next);
  }, []);

  // Back/Forward restore the pane from the URL. selectSubTab writes it via replaceState and keeps state in sync itself.
  useEffect(() => {
    const onPop = () => {
      const { pathname, search, hash } = window.location;
      // The screen below Veta keeps its pane, whatever her own address says.
      if (isVetaPath(pathname)) return;
      const { domain } = resolveStationFromLocation(pathname, search, hash);
      const life = new URLSearchParams(search).get('life') ?? 'today';
      setActiveSubTabs((prev) => ({ ...subTabsAt(prev, domain, search), life }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const resolution = useMemo(
    () =>
      resolveStationFromLocation(place?.pathname ?? '/', place?.search ?? '', place?.hash ?? '', lastEngineTab),
    [place, lastEngineTab],
  );

  useEffect(() => veta.setClient(vetaClient), [veta, vetaClient]);
  useEffect(() => () => veta.stop(), [veta]);

  const vetaScreen = useMemo<VetaScreen>(() => {
    if (!place) return { station: 'veta', tab: 'veta', label: 'Veta', path: VETA_PATH };
    const { domain, engineTab } = resolution;
    const label = STATIONS.find((station) => station.id === domain)?.label ?? 'Life';
    return {
      station: domain,
      tab: domain === 'engine' ? engineTab : hasPanes(domain) ? activeSubTabs[domain] : domain,
      label: domain === 'engine' ? `${label} · ${ENGINE_TAB_LABELS[engineTab]}` : label,
      path: place.pathname,
    };
  }, [activeSubTabs, place, resolution]);

  /** The place that the frame shows: Veta is one of her own. */
  const shownDomain = onVeta ? 'veta' : resolution.domain;
  const prevDomainRef = useRef(shownDomain);
  const leavingTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const prev = prevDomainRef.current;
    prevDomainRef.current = shownDomain;

    root.dataset.domain = shownDomain;
    root.dataset.space = shownDomain === 'engine' ? 'engine' : 'apple';

    if (prev === 'engine' && !onVeta && shownDomain !== 'engine' && !isReducedMotionActive()) {
      if (leavingTimerRef.current !== null) {
        window.clearTimeout(leavingTimerRef.current);
      }
      root.classList.add('is-leaving-engine');
      leavingTimerRef.current = window.setTimeout(() => {
        leavingTimerRef.current = null;
        root.classList.remove('is-leaving-engine');
      }, 270);
    }
  }, [onVeta, shownDomain]);

  useLayoutEffect(() => {
    const pending = restoreState.pending;
    if (!pending || pending.seq === handledRestoreSeqRef.current) return;
    if (pending.kind === 'apple' && resolution.domain === pending.station) {
      handledRestoreSeqRef.current = pending.seq;
      restoreSavedContext(restoreState.apple[pending.station] ?? null);
    } else if (
      pending.kind === 'map' &&
      resolution.domain === 'engine' &&
      resolution.engineTab === 'orbital' &&
      resolution.subView !== 'workspace'
    ) {
      handledRestoreSeqRef.current = pending.seq;
      restoreSavedContext(restoreState.map);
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

  /** What every way out of a station must note, so that Back finds it again. */
  const noteDeparture = useCallback(
    (to: StationId, returnFocusSelector?: string) => {
      const from = resolution.domain;
      if (to === 'engine') {
        if (from === 'engine') return;
        captureAppleReturnContext(from, returnFocusSelector);
        setPreviousStation(from);
        return;
      }
      if (from !== to) setStationReturn((prev) => ({ target: from, seq: (prev?.seq ?? 0) + 1 }));
      setRestoreState((prev) => ({ ...prev, pending: null }));
      setPreviousStation(to);
    },
    [captureAppleReturnContext, resolution.domain],
  );

  const selectStation = useCallback(
    (
      id: StationId | 'vault' | EngineTabId,
      opts?: { subTab?: EngineTabId; returnFocusSelector?: string },
    ) => {
      const normalized = id === 'vault' ? 'knowledge' : id;

      if (ENGINE_TABS.has(normalized)) {
        const engTab = normalized as EngineTabId;
        noteDeparture('engine', opts?.returnFocusSelector);
        setLastEngineTab(engTab);
        navigateIfChanged(ENGINE_ROUTE_MAP[engTab]);
        return;
      }

      if (normalized === 'engine') {
        noteDeparture('engine', opts?.returnFocusSelector);
        // Engine can be the screen below Veta: then its own tab is the way back to it.
        const targetTab = opts?.subTab ?? (resolution.domain === 'engine' ? resolution.engineTab : lastEngineTab);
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
      noteDeparture(appleId);
      navigateIfChanged(STATION_ROUTE_MAP[appleId]);
    },
    [lastEngineTab, navigateIfChanged, noteDeparture, resolution.domain, resolution.engineTab],
  );

  const selectEngineTab = useCallback(
    (tab: EngineTabId) => {
      noteDeparture('engine');
      setLastEngineTab(tab);
      navigateIfChanged(ENGINE_ROUTE_MAP[tab]);
    },
    [navigateIfChanged, noteDeparture],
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
      noteDeparture('engine');
      const mapSnapshot: SavedViewContext = {
        focusSelector: captureFocusSelector(
          returnFocusSelector ?? '[data-testid="earth-open-workspace"]',
        ),
        scrollTops: captureScrollTops(['#dock-scroll-area', '.inspectorScroll']),
      };
      setRestoreState((prev) => ({ ...prev, map: mapSnapshot }));
      setLastEngineTab('orbital');
      navigateIfChanged('/engine/workspace');
    },
    [navigateIfChanged, noteDeparture],
  );

  const leaveWorkspaceToMap = useCallback(() => {
    setRestoreState((prev) => {
      const seq = prev.seq + 1;
      return { ...prev, seq, pending: { seq, kind: 'map' } };
    });
    setLastEngineTab('orbital');
    navigateIfChanged(ENGINE_ROUTE_MAP.orbital);
  }, [navigateIfChanged]);

  /** Back to the screen below, with the pane that is chosen there now. */
  const leaveVeta = useCallback(() => {
    const { domain } = resolution;
    const params = new URLSearchParams(below?.search);
    if (hasPanes(domain)) {
      const pane = activeSubTabs[domain];
      if (pane === DEFAULT_SUB_TABS[domain]) params.delete(domain);
      else params.set(domain, pane);
    }
    const query = params.toString();
    navigate(`${below?.pathname ?? STATION_ROUTE_MAP.life}${query ? `?${query}` : ''}${below?.hash ?? ''}`);
  }, [activeSubTabs, below, navigate, resolution]);

  const leaveEngine = useCallback(() => {
    const target = previousStation || 'life';
    setRestoreState((prev) => {
      const seq = prev.seq + 1;
      return { ...prev, seq, pending: { seq, kind: 'apple', station: target } };
    });
    navigateIfChanged(addressOf(target, activeSubTabs));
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
          map: { focusSelector: '[data-testid="dock-engine"]', scrollTops: [] },
          pending: { seq, kind: 'map' },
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
    navigateIfChanged(addressOf(targetApple, activeSubTabs));
  }, [activeSubTabs, navigateIfChanged, resolution.domain, stationReturn]);

  const openSpotlight = useCallback(() => setSpotlightOpen(true), []);
  const closeSpotlight = useCallback(() => setSpotlightOpen(false), []);
  const toggleSpotlight = useCallback(() => setSpotlightOpen((v) => !v), []);

  const openPlace = useCallback(
    (asked: string) => {
      // The Inbox was on a workbench until it got its place, and Brief still says so.
      const path = asked.replace(/^\/lab\/inbox(?=$|[?#])/, STATION_ROUTE_MAP.inbox);
      const [, pathname = path, search = ''] = /^([^?#]*)(\?[^#]*)?/.exec(path) ?? [];
      const target = resolveStationFromLocation(pathname, search, '');
      noteDeparture(target.domain);
      if (target.domain === 'engine') setLastEngineTab(target.engineTab);
      setActiveSubTabs((prev) => subTabsAt(prev, target.domain, search));
      // selectSubTab changes the address behind the router's back, so an "equal" path is written again.
      navigate(path, { replace: path === `${location.pathname}${location.search}` });
    },
    [location.pathname, location.search, navigate, noteDeparture],
  );

  // While the Veta page is on screen it takes the drawer's place: the same keys lead to its input.
  const focusVetaPage = useCallback(() => {
    const input = document.getElementById('veta-page-input');
    input?.focus({ preventScroll: true });
    return input !== null;
  }, []);

  const openAthena = useCallback(
    (initialPrompt?: string) => {
      if (!focusVetaPage()) setAthenaOpen(true);
      if (initialPrompt) veta.send(initialPrompt, vetaScreen);
    },
    [focusVetaPage, veta, vetaScreen],
  );
  const closeAthena = useCallback(() => setAthenaOpen(false), []);
  const toggleAthena = useCallback(() => {
    if (!focusVetaPage()) setAthenaOpen((v) => !v);
  }, [focusVetaPage]);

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
      onVeta,
      hasScreen: place !== null,
      leaveVeta,
      activeSubTabs,
      spotlightOpen,
      athenaOpen,
      commandPaletteOpen,
      veta,
      vetaScreen,
      draft: sharedDraft.text,
      draftSavedAt: sharedDraft.savedAt,
      draftCaret: sharedDraft.caret,
      draftLength: sharedDraft.length,
      setDraft,
      selectStation,
      selectEngineTab,
      selectSubTab,
      openEngineWorkspace,
      leaveWorkspaceToMap,
      leaveStation,
      leaveEngine,
      openSpotlight,
      closeSpotlight,
      toggleSpotlight,
      openAthena,
      closeAthena,
      toggleAthena,
      openPlace,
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
      onVeta,
      place,
      leaveVeta,
      activeSubTabs,
      spotlightOpen,
      athenaOpen,
      commandPaletteOpen,
      veta,
      vetaScreen,
      sharedDraft,
      setDraft,
      selectStation,
      selectEngineTab,
      selectSubTab,
      openEngineWorkspace,
      leaveWorkspaceToMap,
      leaveStation,
      leaveEngine,
      openSpotlight,
      closeSpotlight,
      toggleSpotlight,
      openAthena,
      closeAthena,
      toggleAthena,
      openPlace,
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
