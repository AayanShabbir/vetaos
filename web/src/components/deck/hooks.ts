import { useCallback, useState, useSyncExternalStore } from 'react';

function query(text: string): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(text) : null;
}

/** Calls back when the theme, contrast or motion setting changes, in the app or in the system. */
function watchSettings(onChange: () => void): () => void {
  const attributes = new MutationObserver(onChange);
  attributes.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-contrast', 'data-motion', 'data-effects'],
  });
  const queries = [query('(prefers-reduced-motion: reduce)'), query('(prefers-contrast: more)')];
  for (const item of queries) item?.addEventListener?.('change', onChange);

  // A resolution query matches one ratio only, so each change needs a new one.
  let ratio: MediaQueryList | null = null;
  const watchRatio = () => {
    ratio?.removeEventListener?.('change', onRatio);
    ratio = query(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    ratio?.addEventListener?.('change', onRatio);
  };
  const onRatio = () => {
    watchRatio();
    onChange();
  };
  watchRatio();

  return () => {
    attributes.disconnect();
    for (const item of queries) item?.removeEventListener?.('change', onChange);
    ratio?.removeEventListener?.('change', onRatio);
  };
}

function isStill(): boolean {
  const setting = document.documentElement.dataset.motion;
  if (setting === 'reduced') return true;
  return setting !== 'full' && (query('(prefers-reduced-motion: reduce)')?.matches ?? false);
}

/** True when motion is reduced: show the end state at once. */
export function useStill(): boolean {
  return useSyncExternalStore(watchSettings, isStill);
}

function skinKey(): string {
  const { theme = '', contrast = '', effects = '' } = document.documentElement.dataset;
  const system = query('(prefers-contrast: more)')?.matches ? 'more' : '';
  return [theme, contrast, effects, system, window.devicePixelRatio || 1].join('|');
}

/** Changes when a canvas has to read its colours or its pixel ratio again. */
export function useSkinKey(): string {
  return useSyncExternalStore(watchSettings, skinKey);
}

// One clock for every age on the page.
let clock = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

/** Nobody moves the clock while nobody watches it, so the first reader after that sets it. */
function readClock(): number {
  if (listeners.size === 0 && Math.abs(Date.now() - clock) >= 1000) clock = Date.now();
  return clock;
}

function moveClock(): void {
  clock = Date.now();
  for (const listener of listeners) listener();
}

/** Nobody reads a hidden tab, so its clock rests there. */
function runClock(): void {
  window.clearInterval(timer);
  timer = document.hidden ? undefined : window.setInterval(moveClock, 1000);
}

function onVisibility(): void {
  if (!document.hidden) moveClock();
  runClock();
}

function watchClock(onChange: () => void): () => void {
  readClock();
  listeners.add(onChange);
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', onVisibility);
    runClock();
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size > 0) return;
    document.removeEventListener('visibilitychange', onVisibility);
    window.clearInterval(timer);
  };
}

const noClock = () => () => {};

/** The time in milliseconds, once a second. Give false where nothing on the screen counts on. */
export function useNow(ticking = true): number {
  return useSyncExternalStore(ticking ? watchClock : noClock, readClock);
}

/**
 * The inner width of an element in whole pixels. `measured` is false in the very first render only,
 * which is never painted: costly work can wait for the true width.
 */
export function useWidth<T extends HTMLElement>(fallback = 320) {
  const [width, setWidth] = useState<number | null>(null);
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => setWidth(Math.floor(element.clientWidth) || fallback);
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [fallback],
  );
  return [ref, width ?? fallback, width !== null] as const;
}
