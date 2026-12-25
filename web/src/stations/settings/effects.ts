import { useSyncExternalStore } from 'react';
import './effects.css';

/**
 * full: glow, bloom and scanlines on the one hero. calm: half the glow, no scanlines. still: none of them.
 * Motion is a level of its own (web/src/motion).
 */
export type EffectLevel = 'full' | 'calm' | 'still';

export const EFFECT_LEVELS: readonly EffectLevel[] = ['full', 'calm', 'still'];
export const EFFECTS_KEY = 'vetaos.effects.level';

const isLevel = (value: string | null): value is EffectLevel => EFFECT_LEVELS.some((level) => level === value);

function stored(): EffectLevel {
  try {
    const value = window.localStorage.getItem(EFFECTS_KEY);
    return isLevel(value) ? value : 'full';
  } catch {
    return 'full';
  }
}

let level: EffectLevel = stored();
const listeners = new Set<() => void>();

/** The rules in effects.css read this attribute, for the hero of every screen. */
function show(): void {
  if (level === 'full') delete document.documentElement.dataset.effects;
  else document.documentElement.dataset.effects = level;
  for (const listener of listeners) listener();
}

export function setEffectLevel(next: EffectLevel): void {
  level = next;
  try {
    window.localStorage.setItem(EFFECTS_KEY, next);
  } catch {
    // Kept for this page only.
  }
  show();
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== EFFECTS_KEY) return;
    level = stored();
    show();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export const useEffectLevel = (): EffectLevel => useSyncExternalStore(subscribe, () => level);

// This module loads with the app's stations, so a stored level holds from the first screen on.
show();
