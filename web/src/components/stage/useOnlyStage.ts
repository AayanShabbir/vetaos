import { useEffect, useRef, useState, type RefObject } from 'react';

interface Claim {
  grant: (on: boolean) => void;
}

/** Everyone who wants to draw in 3D, the newest last. */
const claims: Claim[] = [];
/** Who has the 3D context. It stays theirs until their scene is taken down. */
let holder: Claim | null = null;

function settle() {
  const next = claims.at(-1) ?? null;
  if (next === holder) return;
  // The holder takes its scene down first and then calls `free`, so two contexts never meet.
  if (holder) return holder.grant(false);
  holder = next;
  holder?.grant(true);
}

function free(claim: Claim) {
  if (holder !== claim) return;
  holder = null;
  settle();
}

/**
 * One 3D context at a time in the whole app. Mount a scene only while this is true, inside the element of
 * `place`. The newest screen gets the context. A screen on its way out (inert) never asks for it.
 */
export function useOnlyStage(place: RefObject<Element | null>): boolean {
  // An object, so that a yes that is taken back in the same breath still renders once and is freed below.
  const [turn, setTurn] = useState({ on: false });
  const own = useRef<Claim | null>(null);

  useEffect(() => {
    if (place.current?.closest('[inert]')) return;
    const claim: Claim = { grant: (on) => setTurn({ on }) };
    own.current = claim;
    claims.push(claim);
    settle();
    return () => {
      claims.splice(claims.indexOf(claim), 1);
      own.current = null;
      free(claim);
      setTurn({ on: false });
    };
  }, [place]);

  // Runs after the scene inside was unmounted, and only then lets the next one start.
  useEffect(() => {
    if (!turn.on && own.current && claims.at(-1) !== own.current) free(own.current);
  }, [turn]);

  return turn.on;
}
