/** The modifier the shell's shortcuts use, as this machine's keyboard names it. */
export const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';

/** The key that opens the command palette (hooks/useKeyboardShortcuts.ts). */
export const SEARCH_KEY = `${MOD_KEY}+K`;
