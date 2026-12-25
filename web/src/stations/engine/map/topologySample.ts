/**
 * Example connections for the Topology. Nothing in the app reports what talks to what, how much passes
 * or how long it takes, so every number here is made up and is only ever shown under a SAMPLE badge.
 * The machines, agents, services and tools come from the data files the screen already had.
 */

/** The compose project on the Rig and the database it needs, as engine/deploy/rig describes them. */
export const SAMPLE_CONTAINERS = [
  { id: 'veta-engine', name: 'veta-engine', place: 'Rig' },
  { id: 'postgres', name: 'postgres', place: 'Rig' },
] as const;

/**
 * Who calls whom. `delay` in milliseconds. 'agent' takes the latency the agent's own record already has,
 * and null means there is no reply to time.
 */
export interface SampleCall {
  from: string;
  to: string;
  callsPerMinute: number;
  delay: number | 'agent' | null;
  /** Set when the link is down, with the cause. */
  down?: string;
}

export const SAMPLE_CALLS: readonly SampleCall[] = [
  { from: 'claude', to: 'gateway', callsPerMinute: 48, delay: 'agent' },
  { from: 'claude', to: 'knowledge-api', callsPerMinute: 14, delay: 19 },
  { from: 'claude', to: 'mac-files', callsPerMinute: 31, delay: 2 },
  { from: 'claude', to: 'mac-shell', callsPerMinute: 9, delay: 6 },
  { from: 'antigravity', to: 'gateway', callsPerMinute: 22, delay: 'agent' },
  { from: 'antigravity', to: 'mac-dispatch', callsPerMinute: 12, delay: 5 },
  { from: 'gateway', to: 'model-server', callsPerMinute: 5, delay: 8 },
  { from: 'gateway', to: 'anthropic-api', callsPerMinute: 46, delay: 96 },
  { from: 'gateway', to: 'rest-bridge', callsPerMinute: 34, delay: 41 },
  { from: 'mac-dispatch', to: 'rest-bridge', callsPerMinute: 10, delay: 38 },

  { from: 'rest-bridge', to: 'broker', callsPerMinute: 40, delay: 7 },
  { from: 'rest-bridge', to: 'veta-engine', callsPerMinute: 26, delay: 12 },
  { from: 'veta-engine', to: 'postgres', callsPerMinute: 62, delay: 3 },
  { from: 'broker', to: 'chamber', callsPerMinute: 28, delay: 9 },
  { from: 'chamber', to: 'veta-engine', callsPerMinute: 8, delay: 15 },
  { from: 'codex', to: 'openai-api', callsPerMinute: 22, delay: 'agent' },
  { from: 'codex', to: 'rig-files', callsPerMinute: 12, delay: 2 },
  { from: 'codex', to: 'rig-shell', callsPerMinute: 8, delay: 5 },
  { from: 'codex', to: 'rig-checks', callsPerMinute: 6, delay: 11 },
  { from: 'deepseek', to: 'deepseek-api', callsPerMinute: 17, delay: 'agent' },
  { from: 'deepseek', to: 'rig-files', callsPerMinute: 11, delay: 2 },
  { from: 'deepseek', to: 'rig-shell', callsPerMinute: 7, delay: 5 },
  { from: 'deepseek', to: 'rig-checks', callsPerMinute: 9, delay: 14 },
  { from: 'hermes', to: 'broker', callsPerMinute: 18, delay: 'agent' },
  { from: 'hermes', to: 'knowledge-api', callsPerMinute: 6, delay: 212 },
  { from: 'hermes', to: 'rig-files', callsPerMinute: 8, delay: 2 },
  { from: 'hermes', to: 'rig-shell', callsPerMinute: 10, delay: 5 },
  { from: 'hermes', to: 'rig-checks', callsPerMinute: 5, delay: 12 },
  { from: 'opencode', to: 'model-server', callsPerMinute: 0, delay: null, down: 'OpenCode is signed out' },
  { from: 'opencode', to: 'rig-local-model', callsPerMinute: 0, delay: null },
  { from: 'opencode', to: 'rig-files', callsPerMinute: 0, delay: null },

  { from: 'gateway', to: 'perplexity', callsPerMinute: 3, delay: 64 },
  { from: 'gateway', to: 'grok', callsPerMinute: 3, delay: 71 },
  { from: 'perplexity', to: 'perplexity-api', callsPerMinute: 9, delay: 'agent' },
  { from: 'perplexity', to: 'cloud-files', callsPerMinute: 3, delay: 6 },
  { from: 'perplexity', to: 'cloud-checks', callsPerMinute: 2, delay: 9 },
  { from: 'grok', to: 'xai-api', callsPerMinute: 5, delay: 'agent' },
  { from: 'grok', to: 'cloud-dispatch', callsPerMinute: 4, delay: 8 },
];

export const SAMPLE_MINUTES = 30;

/**
 * Half an hour around the usual value that ends in the value of now, which is null for a link that is down.
 * The same link always gives the same line.
 */
export function sampleHistory(seedText: string, usual: number, now: number | null): Array<number | null> {
  const seed = [...seedText].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7) % 9973;
  return Array.from({ length: SAMPLE_MINUTES }, (_, minute) => {
    if (minute === SAMPLE_MINUTES - 1) return now;
    const wave = Math.sin(minute * 0.55 + seed) * 0.12 + Math.sin(minute * 1.7 + seed * 2) * 0.08;
    return Math.max(0, Math.round(usual * (1 + wave)));
  });
}
