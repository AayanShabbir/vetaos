import { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { canonicalHarnessName } from '../data/harnesses';
import { useEngineMap } from '../data/engineMapStore';
import { HARNESS_PROVENANCE } from '../data/engineProvenance';
import { useOptics } from '../hooks/useOptics';
import { useStation } from './useStation';
import './earthInjected.css';
import styles from './EarthStage.module.css';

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
  const isEngine = activeDomain === 'engine';
  const isEarthActive = active ?? isEngine;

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
  }, [isEarthActive, selectedHarnessId]);

  useEffect(() => {
    if (typeof MutationObserver !== 'function') return;
    const markersLayer = document.getElementById('earth-markers-layer');
    const fallbackPins = document.getElementById('earth-fallback-pins');
    let syncRaf = 0;

    const labelObs = new MutationObserver(() => {
      if (syncRaf) return;
      syncRaf = requestAnimationFrame(() => {
        syncRaf = 0;
        syncEarthMarkerLabels();
      });
    });
    if (markersLayer) labelObs.observe(markersLayer, { childList: true });
    if (fallbackPins) labelObs.observe(fallbackPins, { childList: true });

    return () => {
      labelObs.disconnect();
      if (syncRaf) cancelAnimationFrame(syncRaf);
    };
  }, []);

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
      </div>
    </>
  );
});
