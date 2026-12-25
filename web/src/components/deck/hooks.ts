import { useCallback, useState, useSyncExternalStore } from 'react';

function query(text: string): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(text) : null;
}

/** Calls back when the theme, contrast or motion setting changes, in the app or in the system. */
function watchSettings(onChange: () => void): () => void {
  const attributes = new MutationObserver(onChange);
  attributes.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-contrast', 'data-motion'],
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
  const { theme = '', contrast = '' } = document.documentElement.dataset;
  const system = query('(prefers-contrast: more)')?.matches ? 'more' : '';
  return [theme, contrast, system, window.devicePixelRatio || 1].join('|');
}

/** Changes when a canvas has to read its colours or its pixel ratio again. */
export function useSkinKey(): string {
  return useSyncExternalStore(watchSettings, skinKey);
}

// One clock for every age on the page.
let clock = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

function watchClock(onChange: () => void): () => void {
  listeners.add(onChange);
  if (listeners.size === 1) {
    clock = Date.now();
    timer = window.setInterval(() => {
      clock = Date.now();
      for (const listener of listeners) listener();
    }, 1000);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) window.clearInterval(timer);
  };
}

export function useNow(): number {
  return useSyncExternalStore(watchClock, () => clock);
}

/** The inner width of an element in whole pixels. */
export function useWidth<T extends HTMLElement>(fallback = 320) {
  const [width, setWidth] = useState(fallback);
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
  return [ref, width] as const;
}
