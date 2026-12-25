import { useRef } from 'react';
import { useSpritePlayback } from './useSpritePlayback';
import styles from './HarnessSprite.module.css';

export type SpriteState = 'working' | 'idle' | 'attention' | 'offline';

export interface HarnessSpriteProps {
  harnessId: string;
  state: SpriteState;
  size?: number;
  className?: string;
}

// Harnesses in the roster. An id that is not here (for example the retired Cursor) draws nothing.
const HARNESS_IDS = new Set([
  'claude',
  'codex',
  'perplexity',
  'antigravity',
  'deepseek',
  'grok',
  'opencode',
  'hermes',
]);

/** One flat shape per state on a 16 px grid, so a state reads without its colour. */
export const STATE_MARK: Record<SpriteState, string> = {
  working: 'M5 3.5 12 8 5 12.5Z',
  idle: 'M8 4.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7Z',
  attention: 'M8 3 13 8 8 13 3 8Z',
  offline: 'M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5',
};

// The name always stands beside the mark, so the mark only has to say the state.
// It fills its container; the drawing itself never grows past 16 px.
export function HarnessSprite({ harnessId, state, size = 32, className }: HarnessSpriteProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useSpritePlayback(ref);
  if (!HARNESS_IDS.has(harnessId)) return null;
  const px = Math.min(size, 16);

  return (
    <span
      ref={ref}
      className={[styles.sprite, className ?? ''].filter(Boolean).join(' ')}
      data-state={state}
      data-harness-sprite={harnessId}
    >
      <svg className={styles.mark} viewBox="0 0 16 16" width={px} height={px} aria-hidden="true">
        <path d={STATE_MARK[state]} />
      </svg>
    </span>
  );
}
