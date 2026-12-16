import { useSyncExternalStore } from 'react';
import { type LifeLatLon } from './planetAnchor';

declare global {
  interface Window {
    __planetPendingAnchor?: LifeLatLon | null;
  }
}

/** Only the station that set the pin may clear it, so an exiting copy cannot clear the next station's pin. */
let anchorOwner: object | null = null;

export interface PlanetSelection<T extends string | null = string> {
  getSelection(): T;
  setSelection(id: T): void;
  resetSelection(id?: T): void;
  useSelection(): { selectedId: T };
  select(id: T): void;
  focusAnchor(id: T | null): void;
  clearAnchor(): void;
}

/** One selection store per planet station. Shared by Life and School. */
export function createPlanetSelection(
  defaultId: string,
  anchorFor: (id: string) => LifeLatLon,
): PlanetSelection<string>;
export function createPlanetSelection(
  defaultId: null,
  anchorFor: (id: string) => LifeLatLon,
): PlanetSelection<string | null>;
export function createPlanetSelection(
  defaultId: string | null,
  anchorFor: (id: string) => LifeLatLon,
): PlanetSelection<string | null> {
  let selectedId: string | null = defaultId;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  const store: PlanetSelection<string | null> = {
    getSelection: () => selectedId,
    setSelection(id) {
      if (selectedId === id) return;
      selectedId = id;
      emit();
    },
    resetSelection(id = defaultId) {
      selectedId = id;
      emit();
    },
    useSelection() {
      const id = useSyncExternalStore(
        (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => selectedId,
      );
      return { selectedId: id };
    },
    select(id) {
      store.setSelection(id);
      store.focusAnchor(id);
    },
    focusAnchor(id) {
      if (id === null) {
        store.clearAnchor();
        return;
      }
      const anchor = anchorFor(id);
      anchorOwner = store;
      window.__planetPendingAnchor = anchor;
      window.__vetaSolar?.setAnchor?.(anchor);
    },
    clearAnchor() {
      if (anchorOwner !== store) return;
      anchorOwner = null;
      window.__planetPendingAnchor = null;
      window.__vetaSolar?.setAnchor?.(null);
    },
  };
  return store;
}
