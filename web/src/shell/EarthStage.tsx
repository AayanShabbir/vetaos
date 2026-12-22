import { forwardRef, memo, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { HarnessOrb } from '../components/HarnessOrb';
import { canonicalHarnessName, HARNESS_SPECS } from '../data/harnesses';
import { useEngineMap } from '../data/engineMapStore';
import { HARNESS_PROVENANCE, UNMAPPED_CLUSTER_IDS } from '../data/engineProvenance';
import { useOptics } from '../hooks/useOptics';
import { useStation } from './useStation';
import './earthInjected.css';
import styles from './EarthStage.module.css';
import { curve } from './tetherCurve';

export interface VetaEarthBridge {
  getState?: () => { mode?: string } | null;
  simulateWebGLFallback?: (enable: boolean) => unknown;
  setPreset?: (preset: string) => void;
  selectHarness?: (id: string) => void;
  setReducedMotion?: (reduced: boolean) => void;
}

declare global {
  interface Window {
    __vetaEngine?: VetaEarthBridge;
    VetaV3Shell?: {
      selectHarness: (id: string) => void;
      getState: () => { selectedHarnessId: string; reducedMotion: boolean };
      syncViewpoint: (preset: string) => void;
      setReducedMotion: (reduced: boolean) => void;
    };
  }
}

interface RecordedEarthListener {
  type: string;
  listener: EventListenerOrEventListenerObject;
  options: boolean | AddEventListenerOptions | undefined;
}

interface EarthWindowCall extends RecordedEarthListener {
  block: number;
}

interface ActiveEarthRecording {
  listeners: RecordedEarthListener[];
  recording: boolean;
  syncOnly: boolean;
  calls?: EarthWindowCall[];
}

const EARTH_BOOTSTRAP_EVENTS = [
  'veta:harness-select',
  'veta:viewpoint-change',
  'veta:globe-zoom',
  'veta:motion-change',
  'veta:globe-spin-change',
  'veta:globe-arcs-change',
  'veta:globe-labels-change',
  'veta:tab-change',
] as const;

let earthCallBlock = 0;
let earthCallBlockActive = false;

function nextEarthCallBlock() {
  if (!earthCallBlockActive) {
    earthCallBlock += 1;
    earthCallBlockActive = true;
    queueMicrotask(() => {
      earthCallBlockActive = false;
    });
  }
  return earthCallBlock;
}

function findEarthBootstrapListeners(calls: EarthWindowCall[]): RecordedEarthListener[] {
  const length = EARTH_BOOTSTRAP_EVENTS.length;
  const starts: number[] = [];
  for (let start = 0; start + length <= calls.length; start++) {
    const first = calls[start];
    if (!first) continue;
    const block = first.block;
    let matches = true;
    for (let offset = 0; offset < length; offset++) {
      const call = calls[start + offset];
      if (
        !call ||
        call.type !== EARTH_BOOTSTRAP_EVENTS[offset] ||
        call.block !== block ||
        call.options !== undefined
      ) {
        matches = false;
        break;
      }
    }
    if (matches) starts.push(start);
  }
  // Claim only the unique complete ordered synchronous bindShellEvents block.
  const [start] = starts;
  if (starts.length !== 1 || start === undefined) return [];
  return calls
    .slice(start, start + length)
    .map(({ type, listener, options }) => ({ type, listener, options }));
}

const earthModuleListeners: RecordedEarthListener[] = [];
let earthModuleBootstrapped = false;
let earthListenersDetached = false;
const earthProductionOwners = new Set<object>();
const activeEarthRecordings: ActiveEarthRecording[] = [];
let savedWindowAddEventListener: typeof window.addEventListener | null = null;
let installedWindowAddEventListener: typeof window.addEventListener | null = null;
let savedWindowHadOwnAddEventListener = false;

function restoreWindowAddEventListener() {
  const wrapper = installedWindowAddEventListener;
  if (!wrapper) return;
  installedWindowAddEventListener = null;
  const origAdd = savedWindowAddEventListener;
  savedWindowAddEventListener = null;
  if (window.addEventListener !== wrapper || !origAdd) return;
  if (savedWindowHadOwnAddEventListener) {
    window.addEventListener = origAdd;
  } else if (!Reflect.deleteProperty(window, 'addEventListener')) {
    window.addEventListener = origAdd;
  }
}

function attachRecordedEarthListeners() {
  if (!earthListenersDetached) return;
  for (const entry of earthModuleListeners) {
    window.addEventListener(entry.type, entry.listener, entry.options);
  }
  earthListenersDetached = false;
}

function detachRecordedEarthListeners() {
  if (earthListenersDetached) return;
  for (const entry of earthModuleListeners) {
    window.removeEventListener(entry.type, entry.listener, entry.options);
  }
  earthListenersDetached = true;
}

function detachEarthListeners(listeners: RecordedEarthListener[]) {
  for (const entry of listeners) {
    window.removeEventListener(entry.type, entry.listener, entry.options);
  }
}

async function recordVetaWindowListeners(
  loader: () => Promise<unknown>,
  recorded: RecordedEarthListener[],
  syncOnly: boolean,
): Promise<void> {
  if (!installedWindowAddEventListener) {
    savedWindowHadOwnAddEventListener = Object.prototype.hasOwnProperty.call(
      window,
      'addEventListener',
    );
    const origAdd = window.addEventListener;
    savedWindowAddEventListener = origAdd;
    const wrapper = function (
      this: Window,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (typeof type === 'string' && listener) {
        let syncOwner: ActiveEarthRecording | undefined;
        for (let index = activeEarthRecordings.length - 1; index >= 0; index--) {
          const recording = activeEarthRecordings[index];
          if (recording?.syncOnly && recording.recording) {
            syncOwner = recording;
            break;
          }
        }
        if (syncOwner) {
          if (type.startsWith('veta:')) {
            syncOwner.listeners.push({ type, listener, options });
          }
        } else {
          for (const recording of activeEarthRecordings) {
            if (!recording.recording || recording.syncOnly) continue;
            recording.calls?.push({ type, listener, options, block: nextEarthCallBlock() });
          }
        }
      }
      return origAdd.call(window, type, listener, options);
    } as typeof window.addEventListener;
    installedWindowAddEventListener = wrapper;
    window.addEventListener = wrapper;
  }
  const recording: ActiveEarthRecording = {
    listeners: recorded,
    recording: true,
    syncOnly,
    calls: syncOnly ? undefined : [],
  };
  activeEarthRecordings.push(recording);
  try {
    let pending: Promise<unknown> | undefined;
    try {
      pending = loader();
    } finally {
      if (syncOnly) recording.recording = false;
    }
    await pending;
  } catch (error) {
    detachEarthListeners(recorded);
    if (!syncOnly) detachEarthListeners(findEarthBootstrapListeners(recording.calls ?? []));
    throw error;
  } finally {
    recording.recording = false;
    const index = activeEarthRecordings.indexOf(recording);
    if (index >= 0) activeEarthRecordings.splice(index, 1);
    if (activeEarthRecordings.length === 0) restoreWindowAddEventListener();
  }
  if (!syncOnly) recorded.push(...findEarthBootstrapListeners(recording.calls ?? []));
}

const EARTH_SPECIFIER = '/js/earth.js';
const THREE_SPECIFIER = '/vendor/three.module.min.js';
const EARTH_TEXTURE_FIX = Symbol.for('veta.earthTextureUrlFix');
let earthInFlightImport: Promise<RecordedEarthListener[]> | null = null;
let earthTextureFixPromise: Promise<void> | null = null;

interface ThreeTextureModule {
  TextureLoader?: { prototype?: { load?: unknown } };
}

type TextureLoad = (this: unknown, url: unknown, ...rest: unknown[]) => unknown;

function earthTextureUrlsNeedFix(): boolean {
  try {
    return new URL('./assets/earth/x', document.baseURI).pathname !== '/assets/earth/x';
  } catch {
    return true;
  }
}

function installEarthTextureUrlFix(): Promise<void> {
  if (!earthTextureFixPromise) {
    earthTextureFixPromise = (async () => {
      try {
        const three = (await import(/* @vite-ignore */ THREE_SPECIFIER)) as ThreeTextureModule;
        const proto = three.TextureLoader?.prototype;
        const original = proto?.load as TextureLoad | undefined;
        if (!proto || typeof original !== 'function') return;
        if (Object.prototype.hasOwnProperty.call(original, EARTH_TEXTURE_FIX)) return;
        const wrapped: TextureLoad = function (this: unknown, url: unknown, ...rest: unknown[]) {
          const next = typeof url === 'string' && url.startsWith('./assets/earth/') ? url.slice(1) : url;
          return original.call(this, next, ...rest);
        };
        Object.defineProperty(wrapped, EARTH_TEXTURE_FIX, { value: true });
        proto.load = wrapped;
      } catch {
        // earth.js still loads on its present path when the vendored library is unavailable.
      }
    })();
  }
  return earthTextureFixPromise;
}

export type EarthImportState = 'idle' | 'loading' | 'ready' | 'failed';

export interface EarthStageHandle {
  pause: () => void;
}

export interface EarthStageProps {
  active?: boolean;
  onImportStateChange?: (state: EarthImportState) => void;
  loadEarthEngine?: () => Promise<unknown>;
}

function syncEarthMarkerLabels() {
  const mappedByAnchor = new Map(
    HARNESS_PROVENANCE.filter((h) => h.mapped && h.earthAnchorId).map((h) => [h.earthAnchorId as string, h]),
  );

  const markersLayer = document.getElementById('earth-markers-layer');
  if (markersLayer) {
    markersLayer.querySelectorAll('.earth-marker-btn[data-marker-id]').forEach((btn) => {
      const anchorId = btn.getAttribute('data-marker-id');
      if (!anchorId) return;
      const h = mappedByAnchor.get(anchorId);
      if (!h) return;
      btn.setAttribute('data-harness', h.id);
      const displayName = canonicalHarnessName(h.name);
      btn.setAttribute('aria-label', `${displayName} — ${h.locationChip}`);
      const nameSpan = btn.querySelector('.earth-marker-name');
      if (nameSpan && nameSpan.textContent !== displayName) nameSpan.textContent = displayName;
      const citySpan = btn.querySelector('.earth-marker-city');
      if (citySpan && citySpan.textContent !== h.locationChip) citySpan.textContent = h.locationChip;
    });
  }

  const fallbackPins = document.getElementById('earth-fallback-pins');
  if (fallbackPins) {
    fallbackPins.querySelectorAll('[data-fallback-pin]').forEach((pinEl) => {
      const anchorId = pinEl.getAttribute('data-fallback-pin');
      if (!anchorId) return;
      const h = mappedByAnchor.get(anchorId);
      if (!h) return;
      pinEl.setAttribute('aria-label', `Select ${h.name} in ${h.location}`);
      const labelEl = pinEl.querySelector('.earth-fallback-pin-label');
      if (labelEl && labelEl.textContent !== h.name) labelEl.textContent = h.name;
    });
  }
}

function layoutEarthMarkerLabels() {
  const layer = document.getElementById('earth-markers-layer');
  if (!layer) return;
  const orbPanel = document.getElementById('panel-orbital');
  if (orbPanel && orbPanel.classList.contains('is-entering')) return;
  const btns = Array.from(layer.querySelectorAll<HTMLElement>('.earth-marker-btn'));
  const rects: { btn: HTMLElement; rect: DOMRect }[] = [];
  for (const btn of btns) {
    if (btn.style.display === 'none') continue;
    if (btn.style.translate) {
      btn.style.translate = '';
      btn.style.removeProperty('--label-offset');
    }
    rects.push({ btn, rect: btn.getBoundingClientRect() });
  }
  const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const { btn, rect } of rects) {
    let offset = 0;
    for (let attempts = 0; attempts < boxes.length + 1; attempts++) {
      const collision = boxes.find(
        (b) =>
          rect.left < b.right &&
          rect.right > b.left &&
          rect.top + offset < b.bottom + 4 &&
          rect.bottom + offset > b.top - 4,
      );
      if (!collision) break;
      offset = collision.bottom + 4 - rect.top;
    }
    if (offset) {
      btn.style.translate = `0 ${offset}px`;
      btn.style.setProperty('--label-offset', `${offset}px`);
    }
    boxes.push({
      left: rect.left,
      right: rect.right,
      top: rect.top + offset,
      bottom: rect.bottom + offset,
    });
  }
}

function specFor(id: string) {
  return HARNESS_SPECS.find((item) => item.id === id) ?? HARNESS_SPECS[0];
}

const EarthHost = memo(function EarthHost({ forceFallback }: { forceFallback: boolean }) {
  return (
    <>
      <canvas id="earth-webgl-canvas" className={`earth-webgl-canvas ${styles.webglCanvas}`} aria-hidden="true" />
      <div
        id="earth-markers-layer"
        className={`earth-markers-layer ${styles.markersLayer}`}
        aria-label="Mapped harness orbital markers"
      />
      <div id="earth-fallback" className={`earth-fallback ${styles.fallback}`} hidden={forceFallback ? undefined : true}>
        <div className={`earth-fallback-banner ${styles.fallbackBanner}`} role="status" aria-live="polite">
          <span className="provenance-dot" aria-hidden="true" />
          <span>WebGL unavailable — showing 2D map fallback</span>
        </div>
        <div className={`earth-fallback-visual ${styles.fallbackVisual}`}>
          <svg
            id="earth-fallback-svg"
            className={`earth-fallback-svg ${styles.fallbackSvg}`}
            viewBox="0 0 440 440"
            role="img"
            aria-label="2D orthographic orbital fallback globe"
          >
            <circle className="earth-orbit-ring" cx="220" cy="220" r="202" />
            <ellipse className="earth-orbit-ring-accent" cx="220" cy="220" rx="194" ry="80" transform="rotate(-18 220 220)" />
            <circle className="earth-limb-circle" cx="220" cy="220" r="144" />
            <ellipse className="earth-graticule" cx="220" cy="220" rx="144" ry="50" />
            <ellipse className="earth-graticule" cx="220" cy="220" rx="144" ry="104" />
            <ellipse className="earth-graticule" cx="220" cy="220" rx="58" ry="144" />
            <ellipse className="earth-graticule" cx="220" cy="220" rx="108" ry="144" />
            <line className="earth-graticule" x1="76" y1="220" x2="364" y2="220" />
            <line className="earth-graticule" x1="220" y1="76" x2="220" y2="364" />
            <g id="earth-fallback-pins" />
          </svg>
        </div>
      </div>
    </>
  );
});

export const EarthStage = forwardRef<EarthStageHandle, EarthStageProps>(function EarthStage(
  { active, onImportStateChange, loadEarthEngine },
  ref,
) {
  const { activeDomain, activeEngineTab, subView } = useStation();
  const { optics, setReducedMotion } = useOptics();
  const { selectedHarnessId, selectHarness } = useEngineMap();
  const [importFailed, setImportFailed] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const tetherRef = useRef<SVGSVGElement>(null);
  const isEngine = activeDomain === 'engine';
  const isEarthActive = active ?? isEngine;
  const isOrbital = isEngine && activeEngineTab === 'orbital';
  const showTethers = isOrbital && subView !== 'workspace' && optics.earthBackdrop === 'on';
  const reduced =
    optics.reducedMotion || document.documentElement.getAttribute('data-motion') === 'reduced';

  const activeRef = useRef(isEarthActive);
  activeRef.current = isEarthActive;
  const pausedByArbiterRef = useRef(false);
  const customLoadedRef = useRef(false);
  const customListenersRef = useRef<RecordedEarthListener[][]>([]);
  const sharedOwnerRef = useRef<object | null>(null);
  const unmountedRef = useRef(false);
  const onImportStateChangeRef = useRef(onImportStateChange);
  onImportStateChangeRef.current = onImportStateChange;

  const selectedHarnessRef = useRef(selectedHarnessId);
  useEffect(() => {
    selectedHarnessRef.current = selectedHarnessId;
  }, [selectedHarnessId]);

  const pauseEarthIfWebgl = () => {
    if (pausedByArbiterRef.current) return;
    const eng = window.__vetaEngine;
    if (eng?.getState?.()?.mode === 'webgl' && typeof eng.simulateWebGLFallback === 'function') {
      pausedByArbiterRef.current = true;
      document.documentElement.classList.add('is-earth-paused-hidden');
      eng.simulateWebGLFallback(true);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      pause: () => {
        pauseEarthIfWebgl();
      },
    }),
    [],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      pausedByArbiterRef.current = false;
      document.documentElement.classList.remove('is-earth-paused-hidden');
      window.__vetaEngine?.simulateWebGLFallback?.(true);
      for (const listeners of customListenersRef.current) detachEarthListeners(listeners);
      customListenersRef.current = [];
      if (sharedOwnerRef.current) {
        earthProductionOwners.delete(sharedOwnerRef.current);
        sharedOwnerRef.current = null;
        if (earthProductionOwners.size === 0) detachRecordedEarthListeners();
      }
      delete window.VetaV3Shell;
    };
  }, []);

  useEffect(() => {
    if (!isEarthActive) {
      pauseEarthIfWebgl();
      return;
    }

    if (pausedByArbiterRef.current) {
      pausedByArbiterRef.current = false;
      document.documentElement.classList.remove('is-earth-paused-hidden');
      window.__vetaEngine?.simulateWebGLFallback?.(false);
      window.dispatchEvent(new CustomEvent('veta:tab-change'));
    }

    const isCustom = Boolean(loadEarthEngine);
    const alreadyLoaded = isCustom ? customLoadedRef.current : earthModuleBootstrapped;
    if (alreadyLoaded) {
      if (!isCustom) {
        if (!sharedOwnerRef.current) {
          const owner = {};
          sharedOwnerRef.current = owner;
          earthProductionOwners.add(owner);
        }
        attachRecordedEarthListeners();
      }
      syncEarthMarkerLabels();
      window.dispatchEvent(
        new CustomEvent('veta:harness-select', {
          detail: { harness: { id: selectedHarnessRef.current } },
        }),
      );
      layoutEarthMarkerLabels();
      onImportStateChangeRef.current?.('ready');
      return;
    }

    if (!isCustom && !sharedOwnerRef.current) {
      const owner = {};
      sharedOwnerRef.current = owner;
      earthProductionOwners.add(owner);
    }

    onImportStateChangeRef.current?.('loading');

    const startImport = async (): Promise<RecordedEarthListener[]> => {
      if (loadEarthEngine) {
        const recorded: RecordedEarthListener[] = [];
        customListenersRef.current.push(recorded);
        try {
          await recordVetaWindowListeners(loadEarthEngine, recorded, true);
        } catch (error) {
          const index = customListenersRef.current.indexOf(recorded);
          if (index >= 0) customListenersRef.current.splice(index, 1);
          throw error;
        }
        return recorded;
      }
      if (!earthInFlightImport) {
        const recorded: RecordedEarthListener[] = [];
        earthInFlightImport = recordVetaWindowListeners(
          async () => {
            if (earthTextureUrlsNeedFix()) await installEarthTextureUrlFix();
            return import(/* @vite-ignore */ EARTH_SPECIFIER);
          },
          recorded,
          false,
        ).then(() => {
          earthModuleBootstrapped = true;
          earthModuleListeners.length = 0;
          earthModuleListeners.push(...recorded);
          earthListenersDetached = false;
          earthInFlightImport = null;
          return recorded;
        });
      }
      return earthInFlightImport;
    };

    void startImport()
      .then((recorded) => {
        if (loadEarthEngine) {
          if (!customListenersRef.current.includes(recorded)) return;
          customLoadedRef.current = true;
        }
        if (unmountedRef.current) {
          if (!loadEarthEngine && earthProductionOwners.size === 0) {
            detachRecordedEarthListeners();
          }
          return;
        }
        if (!activeRef.current) {
          pauseEarthIfWebgl();
          onImportStateChangeRef.current?.('ready');
          return;
        }
        syncEarthMarkerLabels();
        window.dispatchEvent(
          new CustomEvent('veta:harness-select', {
            detail: { harness: { id: selectedHarnessRef.current } },
          }),
        );
        layoutEarthMarkerLabels();
        onImportStateChangeRef.current?.('ready');
      })
      .catch(() => {
        if (!loadEarthEngine) earthInFlightImport = null;
        if (!unmountedRef.current) {
          setImportFailed(true);
          onImportStateChangeRef.current?.('failed');
        }
      });
  }, [isEarthActive, loadEarthEngine]);

  useEffect(() => {
    if (!isEarthActive) return;
    syncEarthMarkerLabels();
    window.dispatchEvent(
      new CustomEvent('veta:harness-select', {
        detail: { harness: { id: selectedHarnessId } },
      }),
    );
    if (isOrbital) {
      layoutEarthMarkerLabels();
    }
  }, [isEarthActive, isOrbital, selectedHarnessId]);

  useEffect(() => {
    if (typeof MutationObserver !== 'function') return;
    const markersLayer = document.getElementById('earth-markers-layer');
    const fallbackPins = document.getElementById('earth-fallback-pins');
    let syncRaf = 0;
    let layoutRaf = 0;
    const previous = new WeakMap<Element, string>();

    const labelObs = new MutationObserver(() => {
      if (syncRaf) return;
      syncRaf = requestAnimationFrame(() => {
        syncRaf = 0;
        syncEarthMarkerLabels();
      });
    });
    if (markersLayer) labelObs.observe(markersLayer, { childList: true });
    if (fallbackPins) labelObs.observe(fallbackPins, { childList: true });

    const layoutObs = new MutationObserver((records) => {
      if (!isOrbital) return;
      const changed = records.some((record) => {
        if (record.type === 'childList') return true;
        const target = record.target;
        if (!(target instanceof HTMLElement) || !target.classList.contains('earth-marker-btn')) return false;
        const projection = `${target.style.transform}|${target.style.display}`;
        if (previous.get(target) === projection) return false;
        previous.set(target, projection);
        return true;
      });
      if (changed && !layoutRaf) {
        layoutRaf = requestAnimationFrame(() => {
          layoutRaf = 0;
          layoutEarthMarkerLabels();
        });
      }
    });
    if (markersLayer) {
      layoutObs.observe(markersLayer, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
      });
    }

    return () => {
      labelObs.disconnect();
      layoutObs.disconnect();
      if (syncRaf) cancelAnimationFrame(syncRaf);
      if (layoutRaf) cancelAnimationFrame(layoutRaf);
    };
  }, [isOrbital]);

  useEffect(() => {
    window.VetaV3Shell = {
      selectHarness,
      getState: () => ({
        selectedHarnessId,
        reducedMotion: optics.reducedMotion,
      }),
      syncViewpoint: () => undefined,
      setReducedMotion,
    };
    return () => {
      delete window.VetaV3Shell;
    };
  }, [optics.reducedMotion, selectHarness, selectedHarnessId, setReducedMotion]);

  useLayoutEffect(() => {
    const svg = tetherRef.current;
    if (!svg) return;
    const paint = () => {
      svg.replaceChildren();
      if (!showTethers) return;
      const vw = window.innerWidth || 1440;
      const vh = window.innerHeight || 900;
      svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
      const harness =
        HARNESS_PROVENANCE.find((item) => item.id === selectedHarnessId) ?? HARNESS_PROVENANCE[0];
      const markerId = harness?.earthAnchorId || selectedHarnessId;
      const marker = document.querySelector(`[data-marker-id="${markerId}"]`);
      const stage = stageRef.current;
      let bx = vw * 0.5;
      let by = vh * 0.5;
      if (marker instanceof HTMLElement && marker.style.display !== 'none') {
        const pr = marker.getBoundingClientRect();
        if (pr.width || pr.height) {
          bx = pr.left + pr.width * 0.5;
          by = pr.top + pr.height * 0.5;
        }
      } else if (stage) {
        const sr = stage.getBoundingClientRect();
        if (sr.width && sr.height) {
          bx = sr.left + sr.width * 0.5;
          by = sr.top + sr.height * 0.5;
        }
      }
      const roleClass = harness?.roleClass || 'root';
      const add = (d: string, side: string, pulse: string | null, dur: string) => {
        const tone = `is-role-${roleClass} is-harness-${selectedHarnessId}`;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        path.setAttribute('class', `hv-tether-path is-${side} ${tone} ${styles.tetherPath} ${side === 'left' ? styles.tetherLeft : ''}`);
        path.setAttribute('data-tether-side', side);
        path.setAttribute('data-harness-id', selectedHarnessId);
        const fringe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        fringe.setAttribute('d', d);
        fringe.setAttribute('class', `hv-tether-fringe is-${side} ${styles.tetherFringe}`);
        fringe.setAttribute('data-tether-side', side);
        svg.append(path, fringe);
        if (!pulse) return;
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('r', pulse);
        dot.setAttribute('class', `hv-tether-pulse ${tone} ${styles.tetherPulse}`);
        dot.setAttribute('data-harness-id', selectedHarnessId);
        const motion = document.createElementNS('http://www.w3.org/2000/svg', 'animateMotion');
        motion.setAttribute('dur', dur);
        motion.setAttribute('repeatCount', 'indefinite');
        motion.setAttribute('path', d);
        dot.appendChild(motion);
        svg.appendChild(dot);
      };
      const inspector = document.getElementById('harness-inspector');
      const dock = document.getElementById('harness-dock');
      const comm = document.getElementById('harness-comm-bar');
      if (inspector && inspector.getAttribute('data-collapsed') !== 'true') {
        const rr = inspector.getBoundingClientRect();
        add(curve(bx, by, rr.left, rr.top + rr.height * 0.36), 'right', reduced ? null : '3.2', '1.7s');
      }
      if (dock && dock.getAttribute('data-collapsed') !== 'true') {
        const lr = dock.getBoundingClientRect();
        const row = document.querySelector('#harness-dock-list .harness-row-btn[aria-selected="true"]');
        const ar = row instanceof HTMLElement ? row.getBoundingClientRect() : null;
        const ty =
          ar && ar.height > 0
            ? Math.max(lr.top + 30, Math.min(lr.bottom - 20, ar.top + ar.height * 0.5))
            : lr.top + lr.height * 0.36;
        add(curve(lr.right, ty, bx, by), 'left', reduced ? null : '2.8', '1.9s');
      }
      if (comm) {
        const cr = comm.getBoundingClientRect();
        add(curve(bx, by, cr.left + cr.width * 0.5, cr.top, true), 'comm', null, '1.7s');
      }
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [reduced, selectedHarnessId, showTethers]);

  const unmapped = UNMAPPED_CLUSTER_IDS.map((id) => HARNESS_PROVENANCE.find((item) => item.id === id)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );

  return (
    <>
      <div
        ref={stageRef}
        id="earth-stage"
        className={`earth-stage ${styles.earthStage}`}
        data-space={isEngine ? 'engine' : 'apple'}
        data-tab={isEngine ? activeEngineTab : undefined}
        data-subview={isEngine ? subView : undefined}
        data-earth-backdrop={optics.earthBackdrop}
        role="region"
        aria-label="Persistent 3D Earth backdrop"
        aria-hidden={!isEngine}
      >
        <EarthHost forceFallback={importFailed} />
        <div
          className={`engine-unmapped-cluster ${styles.unmappedCluster}`}
          aria-label={`Unmapped: ${unmapped.map((item) => item.name).join(', ')}`}
        >
          <span>{`Unmapped · ${unmapped.length}`}</span>
          {unmapped.map((item) => {
            const spec = specFor(item.id);
            if (!spec) return null;
            return <HarnessOrb key={item.id} harness={spec} status={item.holoStatus} size={16} />;
          })}
        </div>
      </div>
      <svg
        ref={tetherRef}
        id="tether-svg"
        className={`tether-svg ${styles.tetherSvg}`}
        data-space={isEngine ? 'engine' : 'apple'}
        aria-hidden="true"
      />
    </>
  );
});
