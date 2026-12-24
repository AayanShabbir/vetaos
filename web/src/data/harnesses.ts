export type HoloStatus = 'working' | 'idle' | 'attention' | 'offline';

export interface HarnessSpec {
  id: string;
  name: string;
  model: string;
  holoStatus: HoloStatus;
  disc?: boolean;
  gap?: boolean;
}

export const HARNESS_SPECS: readonly HarnessSpec[] = [
  { id: 'claude', name: 'Claude', model: 'Claude Opus', holoStatus: 'working' },
  { id: 'codex', name: 'Codex', model: 'GPT-6.1 Terra', holoStatus: 'working', disc: true },
  { id: 'perplexity', name: 'Perplexity', model: 'Sonar Pro', holoStatus: 'idle' },
  { id: 'antigravity', name: 'AGY', model: 'Gemini 3.8 Flash', holoStatus: 'working' },
  { id: 'deepseek', name: 'DeepSeek', model: 'DeepSeek V4', holoStatus: 'attention' },
  { id: 'grok', name: 'Grok', model: 'Grok 4.7', holoStatus: 'working', disc: true },
  { id: 'opencode', name: 'OpenCode', model: 'Local', holoStatus: 'offline', disc: true },
  { id: 'hermes', name: 'Hermes', model: 'Hermes Agent', holoStatus: 'attention' },
] as const;

const ALIASES: Record<string, string> = {
  'claude code': 'Claude',
  // AGY is the only way Gemini is run here.
  agy: 'AGY',
  antigravity: 'AGY',
  gemini: 'AGY',
  'gemini cli': 'AGY',
  'local ollama': 'OpenCode',
  'codex cli': 'Codex',
};

export function canonicalHarnessName(raw: string | null | undefined): string {
  const name = String(raw ?? '').trim();
  const alias = ALIASES[name.toLowerCase()];
  if (alias) return alias;
  const match = HARNESS_SPECS.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return match?.name ?? name;
}

export const UNAVAILABLE_HARNESS_LABEL = 'Unavailable harness';

// Live records keep their original value. A harness that is not in the roster (for example the retired Cursor) gets this label and no sprite.
export function resolveHarnessRecord(raw: string | null | undefined): { spec: HarnessSpec | null; label: string } {
  const name = canonicalHarnessName(raw);
  const spec = HARNESS_SPECS.find((item) => item.name === name) ?? null;
  return { spec, label: spec ? spec.name : UNAVAILABLE_HARNESS_LABEL };
}
