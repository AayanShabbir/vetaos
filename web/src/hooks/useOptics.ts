import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';

export interface OpticsState {
  theme: ThemeMode;
  reducedMotion: boolean;
  highContrast: boolean;
  reduceTransparency: boolean;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function normalizeTheme(val: string | null): ThemeMode {
  return val === 'light' ? 'light' : 'dark';
}

export function systemPrefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Keys of settings that are gone (glass, fringe, tilt, sky, Earth) can still be stored. They are not read. */
export function readInitialOptics(): OpticsState {
  return {
    theme: normalizeTheme(readStorage('vetaos.v4.theme')),
    reducedMotion: readStorage('vetaos.v3.reducedMotion') === 'true' || systemPrefersReducedMotion(),
    highContrast: readStorage('vetaos.v3.highContrast') === 'true',
    reduceTransparency: readStorage('vetaos.v4.reduceTransparency') === 'true',
  };
}

export function applyOpticsToRoot(state: OpticsState): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', state.theme);

  if (state.reducedMotion) {
    root.setAttribute('data-motion', 'reduced');
  } else {
    root.removeAttribute('data-motion');
  }

  if (state.highContrast) {
    root.setAttribute('data-contrast', 'more');
  } else {
    root.removeAttribute('data-contrast');
  }

  if (state.reduceTransparency) {
    root.setAttribute('data-transparency', 'reduced');
  } else {
    root.removeAttribute('data-transparency');
  }
}

/** The "Reduce motion" setting for code outside React. Every mounted useOptics() follows it. */
export function saveReducedMotion(reduced: boolean): void {
  writeStorage('vetaos.v3.reducedMotion', String(reduced));
  const next = { ...readInitialOptics(), reducedMotion: reduced || systemPrefersReducedMotion() };
  window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
  window.dispatchEvent(new CustomEvent('veta:motion-change', { detail: { reduced: next.reducedMotion } }));
}

export function useOptics() {
  const [optics, setOptics] = useState<OpticsState>(() => readInitialOptics());

  useEffect(() => {
    applyOpticsToRoot(optics);
  }, [optics]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      setOptics((prev) => ({
        ...prev,
        reducedMotion: readStorage('vetaos.v3.reducedMotion') === 'true' || mq.matches,
      }));
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    writeStorage('vetaos.v4.theme', theme);
    setOptics((prev) => {
      const next = { ...prev, theme };
      queueMicrotask(() => window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next })));
      return next;
    });
  }, []);

  const setReducedMotion = useCallback((reduced: boolean) => {
    writeStorage('vetaos.v3.reducedMotion', String(reduced));
    setOptics((prev) => {
      const next = {
        ...prev,
        reducedMotion: reduced || systemPrefersReducedMotion(),
      };
      queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
        window.dispatchEvent(new CustomEvent('veta:motion-change', { detail: { reduced: next.reducedMotion } }));
      });
      return next;
    });
  }, []);

  const setReduceTransparency = useCallback((reduced: boolean) => {
    writeStorage('vetaos.v4.reduceTransparency', String(reduced));
    setOptics((prev) => {
      const next = { ...prev, reduceTransparency: reduced };
      queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
        window.dispatchEvent(new CustomEvent('veta:transparency-change', { detail: { reduced } }));
      });
      return next;
    });
  }, []);

  const setHighContrast = useCallback((enabled: boolean) => {
    writeStorage('vetaos.v3.highContrast', String(enabled));
    setOptics((prev) => {
      const next = { ...prev, highContrast: enabled };
      queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
        window.dispatchEvent(new CustomEvent('veta:contrast-change', { detail: { enabled } }));
      });
      return next;
    });
  }, []);

  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<OpticsState>).detail;
      if (detail) setOptics(detail);
    };
    window.addEventListener('veta:optics-sync', onSync);
    return () => window.removeEventListener('veta:optics-sync', onSync);
  }, []);

  return {
    optics,
    setTheme,
    setReducedMotion,
    setReduceTransparency,
    setHighContrast,
  };
}
