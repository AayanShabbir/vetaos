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

// Plush mascot images: one awake and one asleep per harness, same-origin static files.
const MASCOT_IDS = new Set([
  'claude',
  'codex',
  'perplexity',
  'antigravity',
  'deepseek',
  'grok',
  'opencode',
  'hermes',
]);
const MASCOT_DIR = '/assets/sprites/mascots/plush';

// Offline sleeps; every other status shows the awake mascot.
export function mascotSrc(harnessId: string, state: SpriteState): string {
  return `${MASCOT_DIR}/${harnessId}-${state === 'offline' ? 'asleep' : 'awake'}.webp`;
}

// Motion is CSS only (HarnessSprite.module.css); the shared hook pauses it offscreen or when hidden.
// The mascot fills its container, so a consumer's own orb size (for example Settings at 28 px) sets the box.
export function HarnessSprite({ harnessId, state, size = 32, className }: HarnessSpriteProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useSpritePlayback(ref);
  if (!MASCOT_IDS.has(harnessId)) return null;

  return (
    <span
      ref={ref}
      className={[styles.sprite, className ?? ''].filter(Boolean).join(' ')}
      data-state={state}
      data-harness-sprite={harnessId}
    >
      <span className={styles.reactor}>
        <img
          className={styles.body}
          src={mascotSrc(harnessId, state)}
          width={size}
          height={size}
          alt=""
          decoding="async"
          draggable={false}
        />
      </span>
    </span>
  );
}
