import { MODULES, STATES, type ModuleId, type VetaState } from '../../veta/avatar';

/* The address bar is typed by hand: nothing from it is trusted. */

export const asState = (text: string | null): VetaState =>
  text !== null && Object.hasOwn(STATES, text) ? (text as VetaState) : 'idle';

/** A number inside its limits. Missing, empty or unreadable text gives the standard value, never NaN and never a silent 0. */
export function asNumber(text: string | null, standard: number, least: number, most: number): number {
  const value = text === null || text.trim() === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : standard;
}

export const asLevel = (text: string | null, standard: number): number => asNumber(text, standard, 0, 1);

export const asReads = (text: string | null, standard: readonly ModuleId[]): readonly ModuleId[] =>
  text === null ? standard : MODULES.map((m) => m.id).filter((id) => text.split(',').includes(id));
