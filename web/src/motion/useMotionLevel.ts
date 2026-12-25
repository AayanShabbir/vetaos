import { useSyncExternalStore } from 'react';

/**
 * full: every move. calm: fades only, no travel, stagger or glitch. still: nothing moves, values still change.
 */
export type MotionLevel = 'full' | 'calm' | 'still';

/** The Settings switch "Reduce motion" (hooks/useOptics.ts). On means still. */
const REDUCED_KEY = 'vetaos.v3.reducedMotion';
const CALM_KEY = 'vetaos.motion.calm';
const CALM_EVENT = 'veta:calm-change';
const EVENTS = ['storage', 'veta:motion-change', 'veta:optics-sync', CALM_EVENT] as const;
const QUERY = '(prefers-reduced-motion: reduce)';

// Used when storage is blocked, so the choice still holds until the page is closed.
let calmInMemory = false;

function isOn(key: string, fallback = false): boolean {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

const systemQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null);

/** The system's reduced motion always wins: no setting here can turn it back on. */
export function readMotionLevel(): MotionLevel {
  if (systemQuery()?.matches || isOn(REDUCED_KEY)) return 'still';
  return isOn(CALM_KEY, calmInMemory) ? 'calm' : 'full';
}

export function setCalmMotion(on: boolean): void {
  calmInMemory = on;
  try {
    window.localStorage.setItem(CALM_KEY, String(on));
  } catch {
    // Kept in memory only.
  }
  window.dispatchEvent(new Event(CALM_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const query = systemQuery();
  query?.addEventListener?.('change', onChange);
  for (const name of EVENTS) window.addEventListener(name, onChange);
  return () => {
    query?.removeEventListener?.('change', onChange);
    for (const name of EVENTS) window.removeEventListener(name, onChange);
  };
}

export function useMotionLevel(): MotionLevel {
  return useSyncExternalStore(subscribe, readMotionLevel);
}
