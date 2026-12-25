import type { StripMoment } from '../../components/deck';

/** Made-up numbers for the parts in the Appearance preview. Always shown as SAMPLE. */
export const SPECIMEN = {
  load: 62,
  runs: 38,
  hours: [3, 5, 4, 8, 7, 11, 9, 12, 8, 6, 9, 14, 12, 10, 13, 9],
  states: (['ok', 'ok', 'ok', 'run', 'run', 'ok', 'idle', 'idle', 'ok', 'wait', 'ok', 'run'] as const).map(
    (tone, hour): StripMoment => ({ at: `${String(hour + 8).padStart(2, '0')}:00`, tone }),
  ),
} as const;
