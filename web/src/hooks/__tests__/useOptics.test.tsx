import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyOpticsToRoot, readInitialOptics, useOptics } from '../useOptics';

describe('useOptics microtask dispatch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('defers window optics sync and change events via queueMicrotask', async () => {
    const queued: Array<() => void> = [];
    const queueSpy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((cb) => {
      queued.push(cb);
    });

    const syncEvents: CustomEvent[] = [];
    const motionEvents: CustomEvent[] = [];
    const onSync = (e: Event) => syncEvents.push(e as CustomEvent);
    const onMotion = (e: Event) => motionEvents.push(e as CustomEvent);

    window.addEventListener('veta:optics-sync', onSync);
    window.addEventListener('veta:motion-change', onMotion);

    try {
      const { result } = renderHook(() => useOptics());

      act(() => {
        result.current.setReducedMotion(true);
      });

      // State updater must schedule via queueMicrotask and NOT dispatch synchronously
      expect(queueSpy).toHaveBeenCalledTimes(1);
      expect(syncEvents).toHaveLength(0);
      expect(motionEvents).toHaveLength(0);

      // Flushing the queued microtask dispatches both events with updated state
      act(() => {
        queued.forEach((cb) => cb());
      });

      expect(syncEvents).toHaveLength(1);
      expect(syncEvents[0]?.detail.reducedMotion).toBe(true);
      expect(motionEvents).toHaveLength(1);
      expect(motionEvents[0]?.detail).toEqual({ reduced: true });
    } finally {
      window.removeEventListener('veta:optics-sync', onSync);
      window.removeEventListener('veta:motion-change', onMotion);
    }
  });
});

describe('stored values of settings that are gone', () => {
  afterEach(() => window.localStorage.clear());

  it.each([
    ['good values', 'solid', 'vivid', '3d', 'deep', 'on'],
    ['broken values', '{"a":', '', 'null', '\u0000', 'undefined'],
  ])('loads with %s and keeps the settings that stay', (_name, glass, fringe, tilt, sky, earth) => {
    const old = {
      'vetaos.v5.glassMode': glass,
      'vetaos.h8.fringeMode': fringe,
      'vetaos.h7.tiltMode': tilt,
      'vetaos.h8.skyMode': sky,
      'vetaos.v4.earthBackdrop': earth,
    };
    for (const [key, value] of Object.entries(old)) window.localStorage.setItem(key, value);
    window.localStorage.setItem('vetaos.v4.theme', 'light');
    window.localStorage.setItem('vetaos.v3.highContrast', 'true');

    const optics = readInitialOptics();
    expect(optics).toEqual({ theme: 'light', reducedMotion: false, highContrast: true, reduceTransparency: false });

    applyOpticsToRoot(optics);
    const root = document.documentElement;
    expect(root).toHaveAttribute('data-theme', 'light');
    for (const attr of ['data-glass', 'data-fringe', 'data-tilt', 'data-sky', 'data-earth-backdrop']) {
      expect(root).not.toHaveAttribute(attr);
    }
    // Nothing is deleted from the owner's machine either.
    for (const [key, value] of Object.entries(old)) expect(window.localStorage.getItem(key)).toBe(value);
  });
});
