import { useEffect, useState, type CSSProperties } from 'react';
import styles from './motion.module.css';
import { MOVE } from './timings';
import { useMotionLevel, type MotionLevel } from './useMotionLevel';

const join = (...names: Array<string | undefined>) => names.filter(Boolean).join(' ') || undefined;

export interface Moves {
  snap?: string;
  draw?: string;
  settle?: string;
}

const MOVES: Record<MotionLevel, Moves> = {
  full: { snap: styles.snap, draw: styles.draw, settle: styles.settle },
  // A gauge that slides is travel, so calm shows the new value at once.
  calm: { snap: styles.snap, draw: styles.appear, settle: styles.fade },
  still: {},
};

/** Classes for the moves that need no memory, for the present motion level. */
export const useMoves = (): Moves => MOVES[useMotionLevel()];

const SEEN = 'vetaos.motion.assembled.';
const MAX_STEPS = 20;
const seenInMemory = new Set<string>();

function hasAssembled(screen: string): boolean {
  if (seenInMemory.has(screen)) return true;
  try {
    return window.sessionStorage.getItem(SEEN + screen) !== null;
  } catch {
    return false;
  }
}

function markAssembled(screen: string): void {
  seenInMemory.add(screen);
  try {
    window.sessionStorage.setItem(SEEN + screen, '1');
  } catch {
    // Kept in memory only.
  }
}

export interface MoveProps {
  className?: string;
  style?: CSSProperties;
}

/**
 * Spread `{...panel(0)}`, `{...panel(1)}` on a screen's panels. They open one after another the first time the
 * screen is seen in a session, and never again. Pass `ready={false}` while the cold start still covers them.
 * A spread replaces the panel's own class, so give that one here: `{...panel(0, styles.tile)}`.
 */
export function useAssemble(screen: string, ready = true): (index: number, className?: string) => MoveProps {
  const level = useMotionLevel();
  const [run, setRun] = useState(() => ({ screen, play: !hasAssembled(screen) }));
  if (run.screen !== screen) setRun({ screen, play: !hasAssembled(screen) });

  useEffect(() => {
    if (!ready) return;
    markAssembled(screen);
    // Afterwards a panel that is added to the same screen must not play the opening again.
    const id = window.setTimeout(
      () => setRun((now) => (now.screen === screen ? { screen, play: false } : now)),
      MOVE.assemble + MOVE.step * MAX_STEPS,
    );
    return () => window.clearTimeout(id);
  }, [screen, ready]);

  if (!run.play || !ready || level === 'still') return (_, className) => ({ className });
  if (level === 'calm') return (_, className) => ({ className: join(className, styles.appear) });
  return (index, className) => ({
    className: join(className, styles.assemble),
    style: { '--move-index': Math.min(index, MAX_STEPS) } as CSSProperties,
  });
}

/**
 * Glitches a value once, at the moment `broken` turns true. A value that is already broken when it is first shown
 * does not glitch: nothing happened just now. The caller still has to show a mark and a word.
 * A spread replaces the element's own class, so give that one here: `{...useCut(broken, styles.value)}`.
 */
export function useCut(broken: boolean, className?: string): { className?: string } {
  const level = useMotionLevel();
  const [was, setWas] = useState(broken);
  const [cutting, setCutting] = useState(false);
  if (was !== broken) {
    setWas(broken);
    setCutting(broken && level === 'full');
  }
  useEffect(() => {
    if (!cutting) return;
    const id = window.setTimeout(() => setCutting(false), MOVE.cut);
    return () => window.clearTimeout(id);
  }, [cutting]);
  return { className: join(className, cutting ? styles.cut : undefined) };
}
