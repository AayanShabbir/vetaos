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

/**
 * One limit with the code that sets it. `code` is a piece of that file, letter for letter: a test looks it up,
 * so a limit that changes in the code cannot stay old here.
 */
export type LimitFact = {
  label: string;
  file: string;
  code: readonly string[];
} & (
  | { kind: 'fixed'; value: string; unread?: string }
  /** The request brings the number; the engine refuses one outside the range. */
  | { kind: 'range'; min: number; max: number; unit: string });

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

const DISPATCH = 'engine/veta_engine/dispatch.py';
const fixed = (label: string, value: string, file: string, ...code: string[]): LimitFact & { kind: 'fixed' } => ({
  kind: 'fixed',
  label,
  value,
  file,
  code,
});

export const MINUTES_CODE = '5 <= max_minutes <= 480';

const ENGINE_LIMITS = {
  runs: { kind: 'range', label: 'Runs in one request', min: 1, max: 20, unit: 'runs', file: DISPATCH, code: ['1 <= max_runs <= 20'] },
  minutes: { kind: 'range', label: 'Minutes in one request', min: 5, max: 480, unit: 'min', file: DISPATCH, code: [MINUTES_CODE] },
  taskMinutes: { kind: 'range', label: 'Minutes in one task', min: 1, max: 480, unit: 'min', file: DISPATCH, code: ['1 <= minutes <= 480'] },
  repair: fixed('Repair rounds before owner', '2', DISPATCH, 'req["repair_rounds"] >= 2'),
  approval: fixed('Approval lifetime default', '900 s', 'engine/veta_engine/ledger.py', '"VETA_APPROVAL_TTL_S", "900"'),
  body: fixed('Request body', '256 KiB', 'engine/veta_engine/api.py', 'MAX_BODY_BYTES = 262144'),
  events: fixed('Event · all of a run', '8 KiB · 20 MiB', DISPATCH, 'MAX_EVENT_BYTES = 8192', 'MAX_RUN_EVENT_BYTES = 20 * 1024 * 1024'),
  adapter: fixed('Adapter time · output', '600 s · 64 KiB', 'engine/veta_engine/executor.py', 'timeout_s: float = 600.0', 'output_max_bytes: int = 65_536'),
} as const satisfies Record<string, LimitFact>;

export const MACHINE_INFO: Record<MachineId, MachineInfo> = {
  mac: {
    id: 'mac',
    label: 'Mac',
    host: 'VetaOS desktop client · web/ + desktop/',
    link: 'Desktop read services over loopback · desktop/src/ledgerReadService.mjs',
    healthEndpoint: 'Engine GET /health/ready (engine/README.md)',
    healthNote:
      'Nothing in engine/deploy/rig runs on the Mac (engine/deploy/rig/README.md:5).',
    limitsIntro: 'Desktop limits.',
    limits: [
      fixed('Runs in one ledger read', '200', 'desktop/src/ledgerReadService.mjs', 'MAX_LIST_LIMIT = 200'),
      fixed('Ledger read', '4 MiB', 'desktop/src/ledgerReadService.mjs', 'MAX_READ_BYTES = 4_194_304'),
      fixed('Ledger read time', '5 s', 'desktop/src/ledgerReadService.mjs', 'LEDGER_TIMEOUT_MS = 5000'),
      fixed('Command response', '64 KiB', 'desktop/src/engineCommandService.mjs', 'MAX_RESPONSE_BYTES = 65536'),
      fixed('Command length', '4000 chars', 'desktop/src/engineCommandService.mjs', 'MAX_COMMAND_CODE_POINTS = 4000'),
      fixed('Command evidence', '4 KiB', 'desktop/src/engineCommandService.mjs', 'MAX_EVIDENCE_BYTES = 4096'),
      fixed('Local snapshot', '4 MiB', 'desktop/src/localStoreService.mjs', 'MAX_SNAPSHOT_BYTES = 4_194_304'),
      fixed('Local draft', '256 KiB', 'desktop/src/localStoreService.mjs', 'MAX_DRAFT_BYTES = 262_144'),
      fixed('Kept drafts', '8', 'desktop/src/localStoreService.mjs', 'MAX_DRAFT_HISTORY = 8'),
      fixed('Workspace read', '4 MiB', 'desktop/src/workspaceReadService.mjs', 'MAX_READ_BYTES = 4_194_304'),
      fixed('Workspace read time', '5 s', 'desktop/src/workspaceReadService.mjs', 'UPSTREAM_TIMEOUT_MS = 5000'),
    ],
    keys: [
      { name: 'VETAOS_ENGINE_URL', ref: 'desktop/src/main.mjs' },
      { name: 'VETAOS_ENGINE_SESSION_TOKEN', ref: 'desktop/src/main.mjs' },
      { name: 'VETAOS_ENGINE_WORKSPACE_ID', ref: 'desktop/src/main.mjs' },
    ],
    keysNote: 'In the desktop environment. Values are never read.',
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
    host: 'Not checked',
    link: 'compose.rig.yml · engine.env (engine/deploy/rig/README.md:18)',
    healthEndpoint: 'GET /health/ready · 200/503 not_ready (engine/README.md)',
    healthNote:
      'Executor disabled; 503 executor_disabled (engine/deploy/rig/README.md:58).',
    limitsIntro: 'Engine and runner limits.',
    limits: [
      // The engine lists which states the runs of a request are in, not how many runs. So their number is not known here.
      { ...fixed('Runs at the same time', '4', DISPATCH, 'MAX_WORKING = 4'), unread: 'use not known' },
      ENGINE_LIMITS.runs,
      ENGINE_LIMITS.minutes,
      ENGINE_LIMITS.repair,
      ENGINE_LIMITS.approval,
      fixed('Runner memory default', '1536 MiB', 'runner/veta_runner/config.py', 'DEFAULT_LIMIT_BYTES = 1536 * MIB'),
      ENGINE_LIMITS.body,
      ENGINE_LIMITS.events,
      ENGINE_LIMITS.adapter,
    ],
    keys: [
      { name: 'VETA_ENGINE_DSN', ref: 'engine/deploy/rig/README.md' },
      { name: 'VETA_ENGINE_PORT', ref: 'engine/deploy/rig/README.md' },
      { name: 'VETA_ENGINE_SESSIONS', ref: 'engine/veta_engine/auth.py' },
      { name: 'VETA_RUNNER_TOKEN', ref: 'engine/veta_engine/dispatch.py' },
      { name: 'VETA_APPROVAL_TTL_S', ref: 'engine/veta_engine/ledger.py' },
    ],
    keysNote: 'In engine.env on the Rig. Values are never read.',
    integrations: [
      { label: 'In this repo', value: 'No MCP server or hook config is checked in.' },
      { label: 'Where MCP lives', value: 'Each harness own config. The Engine reads no MCP settings.' },
      { label: 'Where hooks live', value: 'Each harness own config. The Engine runs no hooks.' },
      {
        label: 'Engine modules',
        value: 'VETA_MODULES_DIR → roles.toml, vetaos.toml (engine/veta_engine/dispatch.py)',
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
    limitsIntro: 'The Engine caps Cloud runs too.',
    limits: [
      ENGINE_LIMITS.runs,
      ENGINE_LIMITS.minutes,
      ENGINE_LIMITS.taskMinutes,
      ENGINE_LIMITS.repair,
      ENGINE_LIMITS.approval,
      ENGINE_LIMITS.body,
      ENGINE_LIMITS.events,
      ENGINE_LIMITS.adapter,
    ],
    keys: [
      { name: 'VetaOS engine keys', ref: 'not in this repo' },
      { name: 'Harness provider keys', ref: 'outside this repo' },
    ],
    keysNote: 'Provider keys live outside VetaOS.',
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

export function hasDefaults(machine: MachineId): boolean {
  try {
    return window.localStorage.getItem(defaultsKey(machine)) !== null;
  } catch {
    return false;
  }
}

/** False when the window may not store anything, so that the screen does not say "saved". */
export function writeDefaults(machine: MachineId, value: RequestDefaults): boolean {
  try {
    window.localStorage.setItem(defaultsKey(machine), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearDefaults(machine: MachineId): void {
  try {
    window.localStorage.removeItem(defaultsKey(machine));
  } catch {
    // Ignore storage errors in restricted environments
  }
}
