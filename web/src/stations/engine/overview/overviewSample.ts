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
  gemini: { machine: 'Mac', signedIn: true, used: 91, limit: 180, daily: 180, lastRun: '10:16 · Check', lastError: null },
  antigravity: { machine: 'Mac', signedIn: true, used: 38, limit: 120, daily: 90, lastRun: '09:52 · OK', lastError: null },
  deepseek: { machine: 'Rig', signedIn: true, used: 0, limit: 150, daily: 310, lastRun: '08:40 · OK', lastError: 'Rate limited at 08:12' },
  grok: { machine: 'Cloud', signedIn: true, used: null, limit: 100, daily: 30, lastRun: '09:04 · Check', lastError: null },
  opencode: { machine: 'Rig', signedIn: false, used: null, limit: 120, daily: 0, lastRun: 'None today', lastError: 'Signed out' },
  hermes: { machine: 'Rig', signedIn: true, used: 162, limit: 200, daily: 200, lastRun: '11:24 · OK', lastError: null },
};

export const TOKEN_DAYS: readonly string[] = Array.from({ length: 14 }, (_, i) => `Dec ${10 + i}`);

/** Output tokens a day, in thousands, in TOKEN_DAYS order. */
export function tokensFor(harnessId: string): number[] {
  const daily = HARNESS_SAMPLE[harnessId]?.daily ?? 0;
  const seed = harnessId.length;
  return TOKEN_DAYS.map((_, day) => Math.round(daily * (0.55 + 0.45 * Math.abs(Math.sin(day * 1.7 + seed)))));
}
