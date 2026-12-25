import type { Source } from '../../../../components/deck';
import { type Tone } from '../../../../components/kit/kit';
import { HarnessOrb } from '../../../../components/HarnessOrb';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { HARNESS_SPECS } from '../../../../data/harnesses';

export function HarnessMark({ harness, size = 16 }: { harness: HarnessProvenance; size?: 16 | 20 }) {
  const spec = HARNESS_SPECS.find((item) => item.id === harness.id);
  return spec ? <HarnessOrb harness={spec} status={harness.holoStatus} size={size} /> : null;
}

export const statusWord = (h: HarnessProvenance) => h.holoLabel || h.statusLabel || 'Idle';

export function statusTone(h: HarnessProvenance): Tone {
  return h.holoStatus === 'working' ? 'ok' : h.holoStatus === 'attention' ? 'wait' : 'idle';
}

/** A blocked gate waits for the owner. It is not a failure, so it is never red. */
const GATE_TONES: Record<string, Tone> = { 'is-green': 'ok', 'is-amber': 'wait', 'is-red': 'wait' };
export const gateTone = (cls: string): Tone => GATE_TONES[cls] ?? 'idle';

export const sample = (reason?: string): Source => ({ state: 'sample', asOf: null, reason });
export const unknown = (reason: string): Source => ({ state: 'unknown', asOf: null, reason });
