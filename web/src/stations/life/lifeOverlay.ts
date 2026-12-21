import { useSyncExternalStore } from 'react';

export type LifePinnedOverlay = 'clipping' | 'workshop' | 'cameras';

export const LIFE_OVERLAY_NAMES: Record<LifePinnedOverlay, string> = {
  clipping: 'Clipping',
  workshop: 'Workshop',
  cameras: 'Cameras',
};

let active: LifePinnedOverlay | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function getActiveLifeOverlay(): LifePinnedOverlay | null {
  return active;
}

/** Only one Life pinned overlay owns the surface at a time; refuses if another is open. */
export function openLifeOverlay(id: LifePinnedOverlay): boolean {
  if (active !== null && active !== id) return false;
  if (active === id) return true;
  active = id;
  emit();
  return true;
}

export function closeLifeOverlay(id: LifePinnedOverlay): void {
  if (active !== id) return;
  active = null;
  emit();
}

export function resetLifeOverlay(): void {
  if (active === null) return;
  active = null;
  emit();
}

export function useActiveLifeOverlay(): LifePinnedOverlay | null {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => active,
  );
}
