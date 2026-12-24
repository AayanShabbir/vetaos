import { HARNESS_SPECS } from '../../../data/harnesses';
import { HARNESS_SAMPLE } from '../overview/overviewSample';

export type MachineId = 'mac' | 'rig' | 'cloud';

export interface MachineOption {
  value: MachineId;
  label: string;
  id: string;
}

export const MACHINE_OPTIONS: readonly MachineOption[] = [
  { value: 'mac', label: 'Mac', id: 'system-machine-mac' },
  { value: 'rig', label: 'Rig', id: 'system-machine-rig' },
  { value: 'cloud', label: 'Cloud', id: 'system-machine-cloud' },
];

export interface LimitFact {
  label: string;
  value: string;
  ref: string;
}

export interface KeyFact {
  name: string;
  ref: string;
}

export interface IntegrationFact {
  label: string;
  value: string;
}

export interface MachineInfo {
  id: MachineId;
  label: string;
  host: string;
  link: string;
  healthEndpoint: string;
  healthNote: string;
  limitsIntro: string;
  limits: readonly LimitFact[];
  keys: readonly KeyFact[];
  keysNote: string;
  integrations: readonly IntegrationFact[];
  harnessIds: readonly string[];
}

/** Checked-in copy of modules/harnesses/roles.toml (dispatch contract V3, section 4). */
export const ROLES_SOURCE = 'modules/harnesses/roles.toml';
export const ROLE_FACTS: readonly { key: string; kinds: readonly string[]; mayDispatch: readonly string[] }[] = [
  { key: 'claude', kinds: ['lead', 'core', 'review'], mayDispatch: ['*'] },
  { key: 'codex', kinds: ['architecture', 'review', 'core'], mayDispatch: ['codex'] },
  { key: 'antigravity', kinds: ['interface'], mayDispatch: ['antigravity'] },
  { key: 'deepseek', kinds: ['research', 'data'], mayDispatch: ['deepseek'] },
  { key: 'opencode', kinds: ['bulk', 'review'], mayDispatch: ['opencode'] },
  { key: 'gemini', kinds: ['media', 'long_read'], mayDispatch: ['gemini'] },
  { key: 'grok', kinds: ['live_web', 'counter'], mayDispatch: ['grok'] },
  { key: 'perplexity', kinds: ['sourced_answer'], mayDispatch: ['perplexity'] },
  { key: 'hermes', kinds: ['desk', 'test_run'], mayDispatch: ['hermes'] },
];
export const REVIEW_ORDER = ['codex', 'opencode', 'claude'] as const;

export const MCP_STATEMENT =
  'MCP servers and hooks live in each coding harness. VetaOS reads only modules/.';

export function harnessLabel(id: string): string {
  return HARNESS_SPECS.find((spec) => spec.id === id)?.name ?? id;
}

export function harnessOnMachine(id: string, machine: MachineId): boolean {
  return HARNESS_SAMPLE[id]?.machine === MACHINE_INFO[machine].label;
}

const ENGINE_LIMITS = {
  maxRuns: {
    label: 'Request max_runs · max_minutes',
    value: '1–20 · 5–480',
    ref: 'engine/veta_engine/dispatch.py:577-585',
  },
  minutes: { label: 'Task minutes', value: '1–480', ref: 'engine/veta_engine/dispatch.py:1873-1878' },
  repair: { label: 'Repair rounds before owner', value: '2', ref: 'engine/veta_engine/dispatch.py:860' },
  approval: { label: 'Approval lifetime default', value: '900 s', ref: 'engine/veta_engine/ledger.py:55' },
  events: { label: 'Event · run events', value: '8 KiB · 20 MiB', ref: 'engine/veta_engine/dispatch.py:32-33' },
  body: { label: 'Request body cap', value: '256 KiB', ref: 'engine/veta_engine/api.py:42' },
  adapter: { label: 'Adapter timeout · output', value: '600 s · 64 KiB', ref: 'engine/veta_engine/executor.py:23-24' },
} as const;

export const MACHINE_INFO: Record<MachineId, MachineInfo> = {
  mac: {
    id: 'mac',
    label: 'Mac',
    host: 'VetaOS desktop client · web/ + desktop/',
    link: 'Desktop read services over loopback · desktop/src/ledgerReadService.mjs:5',
    healthEndpoint: 'Engine GET /health/ready (engine/README.md)',
    healthNote:
      'Nothing in engine/deploy/rig runs on the Mac (engine/deploy/rig/README.md:5).',
    limitsIntro: 'Desktop limits under desktop/src. Engine limits are enforced on the Rig.',
    limits: [
      { label: 'Ledger read limit', value: '200 runs', ref: 'desktop/src/ledgerReadService.mjs:4' },
      { label: 'Ledger read cap · timeout', value: '4 MiB · 5 s', ref: 'desktop/src/ledgerReadService.mjs:5-6' },
      { label: 'Command response · timeout', value: '64 KiB · 5 s', ref: 'desktop/src/engineCommandService.mjs:65,295' },
      { label: 'Command code · evidence', value: '4000 chars · 4 KiB', ref: 'desktop/src/engineCommandService.mjs:66-67' },
      { label: 'Local snapshot · draft', value: '4 MiB · 256 KiB', ref: 'desktop/src/localStoreService.mjs:9-10' },
      { label: 'Draft history', value: '8 generations', ref: 'desktop/src/localStoreService.mjs:11' },
      { label: 'Workspace read · timeout', value: '4 MiB · 5 s', ref: 'desktop/src/workspaceReadService.mjs:4-5' },
    ],
    keys: [
      { name: 'VETAOS_ENGINE_URL', ref: 'desktop/src/main.mjs:976' },
      { name: 'VETAOS_ENGINE_SESSION_TOKEN', ref: 'desktop/src/main.mjs:977' },
      { name: 'VETAOS_ENGINE_WORKSPACE_ID', ref: 'desktop/src/main.mjs:978' },
    ],
    keysNote: 'Desktop env only. No reader is wired: every key is Not reported.',
    integrations: [
      { label: 'In this repo', value: 'No MCP server or hook config is checked in.' },
      { label: 'Where MCP lives', value: 'Each harness own config on this machine (Claude, AGY in the sample roster).' },
      { label: 'Where hooks live', value: 'Each harness own config on this machine. VetaOS does not load them.' },
      { label: 'Engine reads', value: 'modules/harnesses/roles.toml and modules/repos/vetaos.toml on the Rig only.' },
    ],
    harnessIds: ['claude', 'antigravity'],
  },
  rig: {
    id: 'rig',
    label: 'Rig',
    host: 'thedon · Omarchy (Arch Linux) · GTX 1660 · 6 GB',
    link: 'compose.rig.yml · ~/veta-ops/engine.env (engine/deploy/rig/README.md:18)',
    healthEndpoint: 'GET /health/ready · 200/503 not_ready (engine/README.md)',
    healthNote:
      'Executor disabled; 503 executor_disabled (engine/deploy/rig/README.md:58).',
    limitsIntro: 'Engine and runner limits checked in under engine/ and runner/.',
    limits: [
      { label: 'Concurrent working runs', value: '4', ref: 'engine/veta_engine/dispatch.py:31' },
      ENGINE_LIMITS.maxRuns,
      ENGINE_LIMITS.repair,
      ENGINE_LIMITS.approval,
      ENGINE_LIMITS.body,
      ENGINE_LIMITS.events,
      ENGINE_LIMITS.adapter,
      { label: 'Runner memory default', value: '1536 MiB', ref: 'runner/veta_runner/config.py:12' },
    ],
    keys: [
      { name: 'VETA_ENGINE_DSN', ref: 'engine/deploy/rig/README.md:18' },
      { name: 'VETA_ENGINE_PORT', ref: 'engine/deploy/rig/README.md:25' },
      { name: 'VETA_ENGINE_SESSIONS', ref: 'engine/veta_engine/auth.py:34' },
      { name: 'VETA_RUNNER_TOKEN', ref: 'engine/veta_engine/dispatch.py:360' },
      { name: 'VETA_APPROVAL_TTL_S', ref: 'engine/veta_engine/ledger.py:55' },
    ],
    keysNote:
      'Env file ~/veta-ops/engine.env is mode 600 and never printed. Keys: Not reported.',
    integrations: [
      { label: 'In this repo', value: 'No MCP server or hook config is checked in.' },
      { label: 'Where MCP lives', value: 'Each harness own config. The Engine reads no MCP settings.' },
      { label: 'Where hooks live', value: 'Each harness own config. The Engine runs no hooks.' },
      {
        label: 'Engine modules',
        value: 'VETA_MODULES_DIR → roles.toml, vetaos.toml (dispatch.py:179)',
      },
      { label: 'Runner modules', value: 'VETA_RUNNER_MODULES_DIR → <harness>/module.toml (runner/README.md)' },
    ],
    harnessIds: ['codex', 'deepseek', 'opencode', 'hermes'],
  },
  cloud: {
    id: 'cloud',
    label: 'Cloud',
    host: 'Provider-hosted harnesses · no VetaOS process or deploy checked in',
    link: 'Provider harness APIs · no VetaOS endpoint in this repo',
    healthEndpoint: 'None in this repo',
    healthNote: 'Sample cloud harnesses: Perplexity and Grok. No reader is wired.',
    limitsIntro: 'No deployment limits for Cloud. The Engine still caps every run it dispatches.',
    limits: [
      ENGINE_LIMITS.maxRuns,
      ENGINE_LIMITS.minutes,
      ENGINE_LIMITS.repair,
      ENGINE_LIMITS.approval,
      ENGINE_LIMITS.events,
      ENGINE_LIMITS.body,
      ENGINE_LIMITS.adapter,
    ],
    keys: [
      { name: 'VetaOS engine keys', ref: 'no Cloud deployment checked in' },
      { name: 'Harness provider keys', ref: 'outside this repo' },
    ],
    keysNote: 'No key is read or shown. Provider credentials live outside VetaOS.',
    integrations: [
      { label: 'In this repo', value: 'No MCP server or hook config is checked in.' },
      { label: 'Where MCP lives', value: 'Provider-side harness configuration; not in this repo.' },
      { label: 'Where hooks live', value: 'Provider-side harness configuration; not in this repo.' },
      { label: 'Engine reads', value: 'Nothing for Cloud; the Engine runs on the Rig.' },
    ],
    harnessIds: ['perplexity', 'grok'],
  },
};

export interface RequestDefaults {
  harness: string;
  minutes: number;
}

export const DEFAULT_MINUTES = 30;
export const MINUTES_MIN = 5;
export const MINUTES_MAX = 480;

export function defaultRequest(machine: MachineId): RequestDefaults {
  return { harness: MACHINE_INFO[machine].harnessIds[0] ?? '', minutes: DEFAULT_MINUTES };
}

export function defaultsKey(machine: MachineId): string {
  return `vetaos.engine.system.defaults.${machine}`;
}

export function readDefaults(machine: MachineId): RequestDefaults {
  const base = defaultRequest(machine);
  try {
    const raw = window.localStorage.getItem(defaultsKey(machine));
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    const { harness, minutes } = parsed as { harness?: unknown; minutes?: unknown };
    const validHarness = typeof harness === 'string' && MACHINE_INFO[machine].harnessIds.includes(harness);
    const validMinutes =
      typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= MINUTES_MIN && minutes <= MINUTES_MAX;
    return {
      harness: validHarness ? harness : base.harness,
      minutes: validMinutes ? minutes : base.minutes,
    };
  } catch {
    return base;
  }
}

export function writeDefaults(machine: MachineId, value: RequestDefaults): void {
  try {
    window.localStorage.setItem(defaultsKey(machine), JSON.stringify(value));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearDefaults(machine: MachineId): void {
  try {
    window.localStorage.removeItem(defaultsKey(machine));
  } catch {
    // Ignore storage errors in restricted environments
  }
}
