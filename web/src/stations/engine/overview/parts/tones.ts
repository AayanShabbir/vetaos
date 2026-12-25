import type { Tone } from '../../../../components/kit/kit';

/** A blocked gate waits on other work. It has not failed, so it is not red. */
export function gateTone(label: string): Tone {
  if (label === 'VERIFIED') return 'ok';
  if (label === 'AWAITING APPROVAL' || label === 'BLOCKED') return 'wait';
  return 'idle';
}
