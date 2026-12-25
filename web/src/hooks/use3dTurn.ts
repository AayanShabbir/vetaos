import { useEffect, useMemo, useSyncExternalStore } from 'react';

/** Who goes first. Veta on her own page covers the screen, so she comes before its hero; in the dock she waits. */
export const TURN_3D = { dock: 0, hero: 1, page: 2 } as const;

interface Claim {
  readonly rank: number;
}

const claims = new Set<Claim>();
const listeners = new Set<() => void>();
let holder: Claim | null = null;

function settle(): void {
  let next: Claim | null = null;
  // The one that asked first keeps its turn against an equal.
  for (const claim of claims) if (!next || claim.rank > next.rank) next = claim;
  if (next === holder) return;
  holder = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * One 3D context in the whole app. Every 3D picture asks here first and makes its context only while the answer is
 * true. When the answer turns false it must let its context go in the cleanup of the same effect: React runs all
 * cleanups before the next effects, so two contexts are never alive together.
 */
export function use3dTurn(rank: number, wanted = true): boolean {
  const claim = useMemo<Claim>(() => ({ rank }), [rank]);
  useEffect(() => {
    if (!wanted) return;
    claims.add(claim);
    settle();
    return () => {
      claims.delete(claim);
      settle();
    };
  }, [claim, wanted]);
  return useSyncExternalStore(subscribe, () => holder === claim);
}
