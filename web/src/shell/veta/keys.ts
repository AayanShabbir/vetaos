import type { KeyLine } from '../command/keys';
import type { VetaScreen } from './client';

/** Where Escape goes from Veta's page: the screen below it, or Life when her page was opened by its address. */
export const wayBack = ({ station, label }: VetaScreen) => (station === 'veta' ? 'Life' : label);

/** The keys of Veta's page. The screen below hears none. */
export function vetaKeys(screen: VetaScreen): { title: string; lines: KeyLine[] } {
  return {
    title: 'Veta',
    lines: [
      { keys: 'Enter', what: 'Send the message' },
      { keys: 'Esc', what: `Back to ${wayBack(screen)}` },
    ],
  };
}
