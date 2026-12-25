/* When each part of the cold start happens, what it says, and whether today already had the full one. */
import type { MotionLevel } from '../../motion';

export type BootMode = 'auto' | 'full' | 'short';
/** `line` is the quiet version for reduced motion: one line of text over a usable app. */
export type BootPlan = 'full' | 'short' | 'line';

export interface BootTimes {
  frames: number;
  checks: number;
  face: number;
  greet: number;
  end: number;
}

/** Milliseconds from the first frame. */
export const BOOT_TIMES: Record<BootPlan, BootTimes> = {
  full: { frames: 400, checks: 800, face: 1800, greet: 2200, end: 2600 },
  short: { frames: 60, checks: 120, face: 120, greet: 120, end: 600 },
  // The greeting waits up to 600 ms for the checks, so that it does not change its words while it is read.
  line: { frames: 0, checks: 0, face: 0, greet: 600, end: 2600 },
};

const LAST_FULL_KEY = 'vetaos.boot.lastFull';
const NAME_KEY = 'vetaos.profile.name';

const two = (n: number) => String(n).padStart(2, '0');
/** The local day, not the UTC day: "once a day" follows the owner's clock. */
const localDay = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Without storage every start is a full one.
  }
}

export function planBoot(mode: BootMode, level: MotionLevel, now: Date): BootPlan {
  if (level === 'still') return 'line';
  // Calm is a setting of the owner, so it also wins over a mode that asks for the full start.
  if (level === 'calm') return 'short';
  if (mode !== 'auto') return mode;
  return read(LAST_FULL_KEY) === localDay(now) ? 'short' : 'full';
}

export const markFullBoot = (now: Date) => write(LAST_FULL_KEY, localDay(now));

/** The owner's name from local settings, or null when none is set. */
export const readOwnerName = (): string | null => read(NAME_KEY)?.trim() || null;
export const saveOwnerName = (name: string) => write(NAME_KEY, name.trim());

export function dayGreeting(now: Date): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  if (hour >= 18 && hour < 23) return 'Good evening';
  return 'Working late';
}

export interface Greeting {
  /** What the checks say. Null when there was nothing to check. */
  state: string | null;
  /** Null when something failed: then the fault is the whole message. */
  hello: string | null;
}

export function greet(states: readonly ('ok' | 'off' | 'pending')[], name: string, now: Date): Greeting {
  const count = (state: string) => states.filter((s) => s === state).length;
  const faults = count('off');
  if (faults) return { state: `Online with ${faults} fault${faults === 1 ? '' : 's'}.`, hello: null };
  const hello = `${dayGreeting(now)}, ${name}.`;
  // An unanswered check is not a healthy one, so it is not "systems online" yet.
  const open = count('pending');
  if (open) return { state: `Online, ${open} still checking.`, hello };
  return { state: states.length ? 'Systems online.' : null, hello };
}
