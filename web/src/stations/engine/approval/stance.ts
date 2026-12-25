import type { Tone } from '../../../components/kit/kit';
import type { Stance } from './evidence';

/** A disagreement waits for the owner. It is not a failure, so it is not red. */
export const STANCE: Record<Stance, { tone: Tone; word: string }> = {
  agree: { tone: 'ok', word: 'agrees' },
  disagree: { tone: 'wait', word: 'disagrees' },
  silent: { tone: 'idle', word: 'has not answered' },
};
