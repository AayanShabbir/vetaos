import type { SpriteState } from '../../../../components/HarnessSprite';
import type { Tone } from '../../../../components/kit/kit';

/** The mark of an agent for each state of the kit. */
export const SPRITE: Record<Tone, SpriteState> = {
  ok: 'working',
  wait: 'attention',
  fail: 'offline',
  idle: 'idle',
};
