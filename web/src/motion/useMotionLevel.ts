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

/** A choice that storage did not take (blocked or full). It wins over storage until the page is closed. */
const unsaved = new Map<string, boolean>();

function isStored(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

const isOn = (key: string) => unsaved.get(key) ?? isStored(key);

/** Call after the write: what storage does not give back is kept here. */
function remember(key: string, on: boolean): void {
  if (isStored(key) === on) unsaved.delete(key);
  else unsaved.set(key, on);
}

const systemQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null);

/** The system's reduced motion always wins: no setting here can turn it back on. */
export function readMotionLevel(): MotionLevel {
  if (systemQuery()?.matches || isOn(REDUCED_KEY)) return 'still';
  return isOn(CALM_KEY) ? 'calm' : 'full';
}

export function setCalmMotion(on: boolean): void {
  try {
    window.localStorage.setItem(CALM_KEY, String(on));
  } catch {
    // remember() keeps it.
  }
  remember(CALM_KEY, on);
  window.dispatchEvent(new Event(CALM_EVENT));
}

// The switch announces its value after its write. Heard here at all times, because it can be pressed on a screen
// that uses no motion. With the system's reduced motion on, the value is the system's and not the owner's choice.
window.addEventListener('veta:motion-change', (event) => {
  const reduced = (event as CustomEvent<{ reduced?: unknown } | null>).detail?.reduced;
  if (typeof reduced === 'boolean' && !systemQuery()?.matches) remember(REDUCED_KEY, reduced);
});
// A choice made in another tab is newer than one this tab could not save.
window.addEventListener('storage', (event) => {
  if (event.key === null) unsaved.clear();
  else unsaved.delete(event.key);
});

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
