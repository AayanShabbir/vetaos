import type { Tone } from '../../../../components/kit/kit';

export function gateTone(label: string): Tone {
  if (label === 'VERIFIED') return 'ok';
  if (label === 'AWAITING APPROVAL') return 'wait';
  if (label === 'BLOCKED') return 'fail';
  return 'idle';
}
