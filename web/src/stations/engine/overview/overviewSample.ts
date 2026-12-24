/** Example numbers for the Overview and Pipelines: nothing records these yet. The tab heading marks them. */
export interface HarnessSample {
  machine: 'Mac' | 'Rig' | 'Cloud';
  signedIn: boolean;
  used: number | null;
  limit: number;
  /** Typical output tokens a day, in thousands. */
  daily: number;
  lastRun: string;
  lastError: string | null;
}

export const HARNESS_SAMPLE: Record<string, HarnessSample> = {
  claude: { machine: 'Mac', signedIn: true, used: 148, limit: 200, daily: 420, lastRun: '11:04 · OK', lastError: null },
  codex: { machine: 'Rig', signedIn: true, used: 112, limit: 160, daily: 260, lastRun: '10:48 · OK', lastError: null },
  perplexity: { machine: 'Cloud', signedIn: true, used: 64, limit: 100, daily: 40, lastRun: '09:32 · OK', lastError: null },
  antigravity: { machine: 'Mac', signedIn: true, used: 38, limit: 120, daily: 90, lastRun: '09:52 · OK', lastError: null },
  deepseek: { machine: 'Rig', signedIn: true, used: 96, limit: 150, daily: 310, lastRun: '08:40 · OK', lastError: 'Rate limited at 08:12' },
  grok: { machine: 'Cloud', signedIn: true, used: null, limit: 100, daily: 30, lastRun: '09:04 · Check', lastError: null },
  opencode: { machine: 'Rig', signedIn: false, used: null, limit: 120, daily: 0, lastRun: 'None today', lastError: 'Signed out' },
  hermes: { machine: 'Rig', signedIn: true, used: 162, limit: 200, daily: 200, lastRun: '11:24 · OK', lastError: null },
};

/** The heatmap's days: whole weeks from a Sunday up to the example "today", 23 Dec 2026. */
export const HISTORY_DAYS = 368;
const HISTORY_END = Date.UTC(2026, 11, 23);
const DAY_MS = 86_400_000;

export function historyDate(index: number, end = HISTORY_END): { month: string; label: string } {
  const date = new Date(end - (HISTORY_DAYS - 1 - index) * DAY_MS);
  const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return { month, label: `${month} ${date.getUTCDate()} ${date.getUTCFullYear()}` };
}

/** Output tokens a day, in thousands: quiet until September, busy since. */
export function tokenHistory(harnessId: string): number[] {
  const daily = HARNESS_SAMPLE[harnessId]?.daily ?? 0;
  const seed = [...harnessId].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return Array.from({ length: HISTORY_DAYS }, (_, day) => {
    const wave = Math.abs(Math.sin(day * 12.9898 + seed) * 43758.5453);
    const roll = wave - Math.floor(wave);
    if (day < 262) return roll > 0.985 ? Math.round(daily * 0.3) : 0;
    return roll < 0.07 ? 0 : Math.round(daily * (0.25 + roll));
  });
}

/** The last two weeks, for the small trend beside each harness. */
export function tokensFor(harnessId: string): number[] {
  return tokenHistory(harnessId).slice(-14);
}
