import { useEffect, useState, type CSSProperties } from 'react';
import styles from './motion.module.css';
import { MOVE } from './timings';
import { useMotionLevel } from './useMotionLevel';

/** Classes for the moves that need no memory. Reduced motion stops them through the token sheet. */
export const moves = { snap: styles.snap!, draw: styles.draw!, settle: styles.settle! };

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
 */
export function useAssemble(screen: string, ready = true): (index: number) => MoveProps {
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

  if (!run.play || !ready || level === 'still') return () => ({});
  if (level === 'calm') return () => ({ className: styles.appear });
  return (index) => ({
    className: styles.assemble,
    style: { '--move-index': Math.min(index, MAX_STEPS) } as CSSProperties,
  });
}

/**
 * Glitches a value once, at the moment `broken` turns true. A value that is already broken when it is first shown
 * does not glitch: nothing happened just now. The caller still has to show a mark and a word.
 */
export function useCut(broken: boolean): { className?: string } {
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
  return { className: cutting ? styles.cut : undefined };
}
