import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';
export type GlassMode = 'crystal' | 'frosted' | 'solid';
export type FringeMode = 'subtle' | 'vivid' | 'off';
export type TiltMode = 'flat' | '3d';
export type SkyMode = 'studio' | 'hubble' | 'void';
export type EarthBackdropMode = 'on' | 'off';

export interface OpticsState {
  theme: ThemeMode;
  glass: GlassMode;
  fringe: FringeMode;
  tilt: TiltMode;
  sky: SkyMode;
  earthBackdrop: EarthBackdropMode;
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

function normalizeGlass(val: string | null): GlassMode {
  if (val === 'frosted' || val === 'liquid') return 'frosted';
  if (val === 'solid' || val === 'tinted') return 'solid';
  return 'crystal';
}

function normalizeFringe(val: string | null): FringeMode {
  if (val === 'vivid' || val === 'off') return val;
  return 'subtle';
}

function normalizeTilt(val: string | null): TiltMode {
  if (val === '3d' || val === 'cant') return '3d';
  return 'flat';
}

function normalizeSky(val: string | null): SkyMode {
  if (val === 'hubble' || val === 'aurora') return 'hubble';
  if (val === 'void') return 'void';
  return 'studio';
}

function normalizeEarthBackdrop(val: string | null): EarthBackdropMode {
  return val === 'off' ? 'off' : 'on';
}

function systemPrefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function readInitialOptics(): OpticsState {
  return {
    theme: normalizeTheme(readStorage('vetaos.v4.theme')),
    glass: normalizeGlass(readStorage('vetaos.v5.glassMode')),
    fringe: normalizeFringe(readStorage('vetaos.h8.fringeMode')),
    tilt: normalizeTilt(readStorage('vetaos.h7.tiltMode')),
    sky: normalizeSky(readStorage('vetaos.h8.skyMode')),
    earthBackdrop: normalizeEarthBackdrop(readStorage('vetaos.v4.earthBackdrop')),
    reducedMotion: readStorage('vetaos.v3.reducedMotion') === 'true' || systemPrefersReducedMotion(),
    highContrast: readStorage('vetaos.v3.highContrast') === 'true',
    reduceTransparency: readStorage('vetaos.v4.reduceTransparency') === 'true',
  };
}

export function applyOpticsToRoot(state: OpticsState): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', state.theme);
  root.setAttribute('data-glass', state.glass);
  root.setAttribute('data-fringe', state.fringe);
  root.setAttribute('data-tilt', state.tilt);
  root.setAttribute('data-sky', state.sky);
  root.setAttribute('data-earth-backdrop', state.earthBackdrop);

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
    setOptics((prev) => ({ ...prev, theme }));
  }, []);

  const setGlass = useCallback((glass: GlassMode) => {
    writeStorage('vetaos.v5.glassMode', glass);
    setOptics((prev) => ({ ...prev, glass }));
  }, []);

  const setTilt = useCallback((tilt: TiltMode) => {
    writeStorage('vetaos.h7.tiltMode', tilt);
    setOptics((prev) => {
      const next = { ...prev, tilt };
      queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
      });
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
        window.__vetaEngine?.setReducedMotion?.(next.reducedMotion);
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

  const setEarthBackdrop = useCallback((mode: EarthBackdropMode) => {
    writeStorage('vetaos.v4.earthBackdrop', mode);
    setOptics((prev) => {
      const next = { ...prev, earthBackdrop: mode };
      queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: next }));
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
    setGlass,
    setTilt,
    setReducedMotion,
    setReduceTransparency,
    setEarthBackdrop,
    setHighContrast,
  };
}
