import { resolveHarnessRecord, UNAVAILABLE_HARNESS_LABEL } from './harnesses';
/* Verbatim port of js/shell.js HARNESS_PROVENANCE. Orb URLs are root-absolute so /engine/* does not 404. */
export interface HarnessProvenance {
  id: string;
  name: string;
  shortRole: string;
  role: string;
  roleClass: string;
  cluster: string;
  earthAnchorId: string | null;
  location: string;
  locationChip: string;
  coords: string;
  lat: number | null;
  lon: number | null;
  locationType: string;
  precision: string;
  source: string;
  harnessToken: string;
  telemetryState: string;
  telemetryDetail: string;
  tasksDetail: string;
  statusKey: string;
  statusGlyph: string;
  statusLabel: string;
  holoStatus: 'working' | 'idle' | 'attention' | 'offline';
  holoGlyph: string;
  holoLabel: string;
  gateState: string;
  workspaceMode: string;
  repairCount: string;
  verifierName: string;
  sampleLoadPct: number;
  sampleLatency: string;
  sampleQueue: number;
  sampleContextPct: string;
  sampleHeartbeat: string;
  sampleTask: string;
  sampleRoute: string;
  sampleQueueSummary: string;
  sampleTools: string;
  sampleRules: string;
  sampleTrace: string[];
  orb: string;
  mascot?: string | null;
  mascotActive?: string | null;
  brandSvg: string | null;
  modelAsset: string | null;
  mapped: boolean;
}

export const HARNESS_PROVENANCE: readonly HarnessProvenance[] = [
  {
    id: "claude",
    name: "Claude",
    shortRole: "Synthesis & core",
    role: "Synthesis & core engineering harness",
    roleClass: "engineer",
    cluster: "cloud",
    earthAnchorId: "claude",
    location: "San Francisco, CA",
    locationChip: "SF \u00b7 HQ",
    coords: "Illustrative city anchor; not an office or execution location",
    lat: 37.7749,
    lon: -122.4194,
    locationType: "Public corporate HQ (inference region unverified)",
    precision: "Illustrative city anchor; office and execution locations unverified",
    source: "Anthropic public HQ",
    harnessToken: "--hv-harness-claude",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "blue",
    statusGlyph: "\u25cf",
    statusLabel: "Active",
    holoStatus: "working",
    holoGlyph: "\u25cf",
    holoLabel: "Working",
    gateState: "AWAITING APPROVAL",
    workspaceMode: "branch",
    repairCount: "1/3",
    verifierName: "Codex",
    sampleLoadPct: 68,
    sampleLatency: "14 ms",
    sampleQueue: 2,
    sampleContextPct: "42%",
    sampleHeartbeat: "14s ago",
    sampleTask: "pipeline: Worker Execution (Core)",
    sampleRoute: "Core engineering lane \u00b7 branch isolation",
    sampleQueueSummary: "2 queued \u00b7 1 active",
    sampleTools: "read_file \u00b7 write_file \u00b7 edit_file \u00b7 run_command",
    sampleRules: "Branch isolation \u00b7 safe textContent DOM \u00b7 zero Savant APIs",
    sampleTrace: [
      "11:04:12 Verified tokens.json 1:1 sync",
      "11:04:28 Wired 6-tab pure-design handlers",
      "11:04:41 Awaiting Codex independent gate approval"
    ],
    orb: "/assets/sprites/orbs/dark-shaping-64.png",
    mascot: "/assets/sprites/mascots/clawd-idle.png",
    mascotActive: "/assets/sprites/mascots/clawd-typing.png",
    brandSvg: "/assets/sprites/brands/anthropic.svg",
    modelAsset: "/assets/models/claude.glb",
    mapped: true,
  },
  {
    id: "codex",
    name: "Codex",
    shortRole: "Architecture & verify",
    role: "Architecture & independent verification",
    roleClass: "architect",
    cluster: "cloud",
    earthAnchorId: "codex",
    location: "San Francisco, CA",
    locationChip: "SF \u00b7 HQ",
    coords: "Illustrative city anchor; not an office or execution location",
    lat: 37.764,
    lon: -122.411,
    locationType: "Public corporate HQ (compute region unverified)",
    precision: "Illustrative city anchor; office and execution locations unverified",
    source: "OpenAI public HQ",
    harnessToken: "--hv-harness-codex",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "green",
    statusGlyph: "\u2713",
    statusLabel: "Verified",
    holoStatus: "working",
    holoGlyph: "\u25cf",
    holoLabel: "Working",
    gateState: "BLOCKED",
    workspaceMode: "share",
    repairCount: "0/3",
    verifierName: "Gemini",
    sampleLoadPct: 44,
    sampleLatency: "22 ms",
    sampleQueue: 1,
    sampleContextPct: "28%",
    sampleHeartbeat: "22s ago",
    sampleTask: "phase: Independent Verify",
    sampleRoute: "Architecture & verify lane \u00b7 share isolation",
    sampleQueueSummary: "1 queued \u00b7 0 active",
    sampleTools: "read_file \u00b7 run_command \u00b7 verify_gate",
    sampleRules: "Independent verification \u00b7 preserve js/earth.js",
    sampleTrace: [
      "10:58:04 Checked HARNESS_PROVENANCE 9-harness contract",
      "10:58:19 Verified WCAG AA contrast pairs"
    ],
    orb: "/assets/sprites/orbs/dark-solving-64.png",
    mascot: "/assets/sprites/mascots/lh-codex.svg",
    brandSvg: null,
    modelAsset: "/assets/models/codex.glb",
    mapped: true,
  },
  {
    id: "perplexity",
    name: "Perplexity",
    shortRole: "Search & research",
    role: "Search & research harness",
    roleClass: "engineer",
    cluster: "cloud",
    earthAnchorId: "perplexity",
    location: "San Francisco, CA",
    locationChip: "SF \u00b7 HQ",
    coords: "Illustrative city anchor; not an office or execution location",
    lat: 37.791,
    lon: -122.402,
    locationType: "Public corporate HQ (inference region unverified)",
    precision: "Illustrative city anchor; office and execution locations unverified",
    source: "Perplexity Public HQ",
    harnessToken: "--hv-text-primary",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "neutral",
    statusGlyph: "\u25cb",
    statusLabel: "Idle",
    holoStatus: "idle",
    holoGlyph: "\u25cb",
    holoLabel: "Idle",
    gateState: "UNVERIFIED",
    workspaceMode: "share",
    repairCount: "0/3",
    verifierName: "Antigravity",
    sampleLoadPct: 24,
    sampleLatency: "37 ms",
    sampleQueue: 0,
    sampleContextPct: "19%",
    sampleHeartbeat: "2m ago",
    sampleTask: "Research and source review",
    sampleRoute: "Interactive IDE lane \u00b7 share isolation",
    sampleQueueSummary: "0 queued \u00b7 standby",
    sampleTools: "edit_file \u00b7 read_file \u00b7 lint_check",
    sampleRules: "Zero raw hex in engine.css \u00b7 1440x900 typography",
    sampleTrace: [
      "10:35:11 Aligned Prism Dock & control bar centerlines",
      "10:35:40 Waiting on Antigravity gate check"
    ],
    orb: "/assets/sprites/orbs/dark-searching-64.png",
    mascot: "/assets/harness-logos/perplexity.svg",
    brandSvg: null,
    modelAsset: null,
    mapped: true,
  },
  {
    id: "gemini",
    name: "Gemini",
    shortRole: "Multimodal & design",
    role: "Multimodal design & research harness",
    roleClass: "designer",
    cluster: "cloud",
    earthAnchorId: "gemini",
    location: "London, UK",
    locationChip: "London \u00b7 HQ",
    coords: "Illustrative city anchor; not an office or execution location",
    lat: 51.5349,
    lon: -0.1257,
    locationType: "Public research HQ (inference region unverified)",
    precision: "Illustrative city anchor; office and execution locations unverified",
    source: "Google DeepMind HQ in London",
    harnessToken: "--hv-harness-gemini",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "green",
    statusGlyph: "\u2713",
    statusLabel: "Verified",
    holoStatus: "working",
    holoGlyph: "\u25cf",
    holoLabel: "Working",
    gateState: "VERIFIED",
    workspaceMode: "inherit",
    repairCount: "0/3",
    verifierName: "Claude",
    sampleLoadPct: 76,
    sampleLatency: "18 ms",
    sampleQueue: 3,
    sampleContextPct: "56%",
    sampleHeartbeat: "8s ago",
    sampleTask: "parallel: Tokens + Shell UI",
    sampleRoute: "Design & research lane \u00b7 inherit workspace",
    sampleQueueSummary: "3 queued \u00b7 1 active",
    sampleTools: "read_file \u00b7 write_file \u00b7 vision_analyze",
    sampleRules: "Zero raw hex in engine.css \u00b7 45-deg chamfers",
    sampleTrace: [
      "11:02:09 Synced 7 --hv-harness-* spectral tokens",
      "11:02:44 Validated Prism Dock lens & tilted wings"
    ],
    orb: "/assets/sprites/orbs/dark-weaving-64.png",
    mascot: "/assets/sprites/brands/googlegemini.svg",
    brandSvg: "/assets/sprites/brands/googlegemini.svg",
    modelAsset: "/assets/models/gemini.glb",
    mapped: true,
  },
  {
    id: "antigravity",
    name: "Antigravity",
    shortRole: "Orchestrator kernel",
    role: "Orchestrator & workflow kernel",
    roleClass: "root",
    cluster: "cloud",
    earthAnchorId: null,
    location: "Location unavailable",
    locationChip: "Unmapped",
    coords: "Withheld / Unmapped",
    lat: null,
    lon: null,
    locationType: "Location unavailable",
    precision: "Unmapped",
    source: "Location unavailable",
    harnessToken: "--hv-harness-antigravity",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "green",
    statusGlyph: "\u2713",
    statusLabel: "Verified",
    holoStatus: "working",
    holoGlyph: "\u25cf",
    holoLabel: "Working",
    gateState: "VERIFIED",
    workspaceMode: "inherit",
    repairCount: "0/3",
    verifierName: "Codex",
    sampleLoadPct: 72,
    sampleLatency: "11 ms",
    sampleQueue: 2,
    sampleContextPct: "38%",
    sampleHeartbeat: "6s ago",
    sampleTask: "phase: Intake & Lock",
    sampleRoute: "Orchestrator kernel \u00b7 run_workflow",
    sampleQueueSummary: "2 queued \u00b7 1 active",
    sampleTools: "run_workflow \u00b7 invoke_subagent \u00b7 send_message",
    sampleRules: "Epistemic gate enforcement \u00b7 zero Savant APIs",
    sampleTrace: [
      "11:04:02 Dispatched parallel Tokens + Shell UI phase",
      "11:04:18 Verified 9-harness control plane lock",
      "11:04:36 Awaiting Worker Execution signoff"
    ],
    orb: "/assets/sprites/orbs/dark-working-64.png",
    mascot: "/assets/sprites/mascots/grokbot-blob-orange.svg",
    brandSvg: null,
    modelAsset: "/assets/models/engine-core.glb",
    mapped: false,
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    shortRole: "Deep reasoning",
    role: "Reasoning & research harness",
    roleClass: "verifier",
    cluster: "cloud",
    earthAnchorId: "deepseek",
    location: "Hangzhou, China",
    locationChip: "Hangzhou \u00b7 HQ",
    coords: "Illustrative cloud relay anchor; not an office or execution location",
    lat: 30.2741,
    lon: 120.1551,
    locationType: "APAC Cloud Relay (approximate location)",
    precision: "Illustrative cloud relay anchor; execution host unverified",
    source: "Illustrative Hangzhou anchor",
    harnessToken: "--hv-harness-hermes",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "amber",
    statusGlyph: "\u25b2",
    statusLabel: "Blocked",
    holoStatus: "attention",
    holoGlyph: "\u25b2",
    holoLabel: "Attention",
    gateState: "BLOCKED",
    workspaceMode: "branch",
    repairCount: "2/3",
    verifierName: "Codex",
    sampleLoadPct: 52,
    sampleLatency: "88 ms",
    sampleQueue: 1,
    sampleContextPct: "64%",
    sampleHeartbeat: "4m ago",
    sampleTask: "Model evaluation and reasoning review",
    sampleRoute: "Worker & test runner \u00b7 branch isolation",
    sampleQueueSummary: "1 queued \u00b7 blocked gate",
    sampleTools: "run_command \u00b7 read_file \u00b7 test_runner",
    sampleRules: "Repair budget capped at 3 attempts \u00b7 red-green SHA",
    sampleTrace: [
      "10:15:02 Executed test_design_system.py & test_engine_ui.cjs",
      "10:15:48 Gate BLOCKED \u2014 awaiting Codex re-verify (2/3)"
    ],
    orb: "/assets/sprites/orbs/dark-composing-64.png",
    mascot: "/assets/sprites/mascots/grokbot-icon.svg",
    brandSvg: null,
    modelAsset: null,
    mapped: true,
  },
  {
    id: "grok",
    name: "Grok",
    shortRole: "Reasoning & search",
    role: "Reasoning & search harness",
    roleClass: "root",
    cluster: "cloud",
    earthAnchorId: "xai",
    location: "US Cloud Relay",
    locationChip: "US \u00b7 Relay",
    coords: "Illustrative cloud relay anchor; not an office or execution location",
    lat: 35.1495,
    lon: -90.049,
    locationType: "US Cloud Relay (approximate location)",
    precision: "Illustrative cloud relay anchor; execution host unverified",
    source: "Illustrative Memphis anchor",
    harnessToken: "--hv-harness-antigravity",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "green",
    statusGlyph: "\u2713",
    statusLabel: "Verified",
    holoStatus: "working",
    holoGlyph: "\u25cf",
    holoLabel: "Working",
    gateState: "VERIFIED",
    workspaceMode: "inherit",
    repairCount: "0/3",
    verifierName: "Codex",
    sampleLoadPct: 72,
    sampleLatency: "33 ms",
    sampleQueue: 2,
    sampleContextPct: "47%",
    sampleHeartbeat: "19s ago",
    sampleTask: "Cross-model risk assessment",
    sampleRoute: "Orchestrator kernel \u00b7 run_workflow",
    sampleQueueSummary: "2 queued \u00b7 1 active",
    sampleTools: "run_workflow \u00b7 invoke_subagent \u00b7 send_message",
    sampleRules: "Epistemic gate enforcement \u00b7 zero Savant APIs",
    sampleTrace: [
      "11:04:02 Dispatched parallel Tokens + Shell UI phase",
      "11:04:18 Verified 9-harness control plane lock",
      "11:04:36 Awaiting Worker Execution signoff"
    ],
    orb: "/assets/sprites/orbs/dark-working-64.png",
    mascot: "/assets/sprites/mascots/grokbot-blob-orange.svg",
    brandSvg: null,
    modelAsset: "/assets/models/engine-core.glb",
    mapped: true,
  },
  {
    id: "opencode",
    name: "OpenCode",
    shortRole: "Coding agent",
    role: "Coding agent harness",
    roleClass: "engineer",
    cluster: "local",
    earthAnchorId: null,
    location: "Location unavailable",
    locationChip: "Unmapped",
    coords: "Withheld / Unmapped",
    lat: null,
    lon: null,
    locationType: "Location unavailable",
    precision: "Private / Unmapped",
    source: "Location unavailable",
    harnessToken: "--hv-harness-ollama",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 local runtime offline",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "neutral",
    statusGlyph: "\u2298",
    statusLabel: "Offline",
    holoStatus: "offline",
    holoGlyph: "\u2298",
    holoLabel: "Offline",
    gateState: "UNVERIFIED",
    workspaceMode: "inherit",
    repairCount: "0/3",
    verifierName: "Codex",
    sampleLoadPct: 0,
    sampleLatency: "\u2014",
    sampleQueue: 0,
    sampleContextPct: "0%",
    sampleHeartbeat: "\u2014",
    sampleTask: "phase: Release Signoff",
    sampleRoute: "Private local host \u00b7 coordinates withheld",
    sampleQueueSummary: "0 queued \u00b7 offline",
    sampleTools: "local_infer \u00b7 read_file",
    sampleRules: "Privacy safeguard \u00b7 coordinates never plotted on Earth",
    sampleTrace: [
      "09:12:00 Enforced private coordinate safeguard (unmapped)",
      "09:14:10 Local model runtime standing by"
    ],
    orb: "/assets/sprites/orbs/dark-breathing-64.png",
    mascot: "/assets/sprites/mascots/deepseek.svg",
    brandSvg: null,
    modelAsset: null,
    mapped: false,
  },
  {
    id: "hermes",
    name: "Hermes",
    shortRole: "Autonomous worker",
    role: "Autonomous worker & test runner",
    roleClass: "verifier",
    cluster: "cloud",
    earthAnchorId: null,
    location: "Location unavailable",
    locationChip: "Unmapped",
    coords: "Withheld / Unmapped",
    lat: null,
    lon: null,
    locationType: "Location unavailable",
    precision: "Unmapped",
    source: "Location unavailable",
    harnessToken: "--hv-harness-hermes",
    telemetryState: "Unavailable",
    telemetryDetail: "Unavailable \u2014 no live collector wired",
    tasksDetail: "Design sample only \u2014 no live backend",
    statusKey: "amber",
    statusGlyph: "\u25b2",
    statusLabel: "Blocked",
    holoStatus: "attention",
    holoGlyph: "\u25b2",
    holoLabel: "Attention",
    gateState: "AWAITING APPROVAL",
    workspaceMode: "branch",
    repairCount: "2/3",
    verifierName: "Codex",
    sampleLoadPct: 52,
    sampleLatency: "103 ms",
    sampleQueue: 1,
    sampleContextPct: "71%",
    sampleHeartbeat: "7m ago",
    sampleTask: "phase: Red-Green SHA Gate",
    sampleRoute: "Worker & test runner \u00b7 branch isolation",
    sampleQueueSummary: "1 queued \u00b7 blocked gate",
    sampleTools: "run_command \u00b7 read_file \u00b7 test_runner",
    sampleRules: "Repair budget capped at 3 attempts \u00b7 red-green SHA",
    sampleTrace: [
      "10:15:02 Executed test_design_system.py & test_engine_ui.cjs",
      "10:15:48 Gate BLOCKED \u2014 awaiting Codex re-verify (2/3)"
    ],
    orb: "/assets/sprites/orbs/dark-composing-64.png",
    mascot: "/assets/sprites/mascots/grokbot-icon.svg",
    brandSvg: null,
    modelAsset: null,
    mapped: false,
  }
] as const;

export const RECENT_RUNS = [
  {
    time: "11:04",
    title: "Verify pipeline",
    result: "pass",
    dur: "24s",
  },
  {
    time: "10:52",
    title: "Review changes",
    result: "pass",
    dur: "1m 12s",
  },
  {
    time: "10:36",
    title: "Run checks",
    result: "fail",
    dur: "48s",
  },
  {
    time: "10:18",
    title: "Inspect workspace",
    result: "pass",
    dur: "32s",
  },
  {
    time: "09:54",
    title: "Prepare dispatch",
    result: "pass",
    dur: "16s",
  },
  {
    time: "09:42",
    title: "Resolve dependencies",
    result: "pass",
    dur: "28s",
  },
  {
    time: "09:30",
    title: "Inspect build",
    result: "pass",
    dur: "41s",
  },
  {
    time: "09:12",
    title: "Validate handoff",
    result: "pass",
    dur: "23s",
  },
  {
    time: "08:56",
    title: "Review context",
    result: "pass",
    dur: "35s",
  },
  {
    time: "08:38",
    title: "Check deployment",
    result: "pass",
    dur: "19s",
  },
  {
    time: "08:21",
    title: "Prepare workspace",
    result: "pass",
    dur: "44s",
  },
  {
    time: "08:05",
    title: "Verify inputs",
    result: "pass",
    dur: "31s",
  }
] as const;

export const UNMAPPED_CLUSTER_IDS = ['antigravity', 'opencode', 'hermes'] as const;
// Header counts for the roster surfaces; derived from the roster so they track the fixture.
export const HARNESS_MAPPED_COUNT = HARNESS_PROVENANCE.filter((h) => h.mapped).length;
export const HARNESS_UNMAPPED_COUNT = HARNESS_PROVENANCE.filter((h) => !h.mapped).length;
export const HARNESS_TOTAL_COUNT = HARNESS_PROVENANCE.length;

export function gateBadge(gateState: string): { cls: string; glyph: string; label: string } {
  const normalized = String(gateState || 'UNVERIFIED').toUpperCase();
  if (normalized === 'VERIFIED') return { cls: 'is-green', glyph: '✓', label: 'VERIFIED' };
  if (normalized === 'AWAITING APPROVAL') return { cls: 'is-amber', glyph: '◆', label: 'AWAITING APPROVAL' };
  if (normalized === 'BLOCKED') return { cls: 'is-red', glyph: '▲', label: 'BLOCKED' };
  return { cls: 'is-neutral', glyph: '○', label: 'UNVERIFIED' };
}

export function buildSystemLoadSeries(seed: number, end: number): string {
  const pts: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const wave = Math.sin(i * 0.55 + seed) * 14 + Math.sin(i * 1.3 + seed * 2) * 6;
    const v = i === 24 ? end : Math.max(4, Math.min(96, end + wave * (1 - i / 30)));
    pts.push(`${i * 10},${(100 - v).toFixed(1)}`);
  }
  return pts.join(' ');
}

export const UNAVAILABLE_ID_PREFIX = 'unavailable:';

// A live harness name outside the roster (for example the retired Cursor) gets this record: label 'Unavailable harness',
// no sprite, not in any cluster filter. The raw name stays in the id; nothing is relabelled.
export function unavailableHarnessRecord(raw: string): HarnessProvenance {
  const base = HARNESS_PROVENANCE[0]!;
  const blank = Object.fromEntries(
    Object.entries(base).map(([k, v]) => [k, typeof v === 'string' ? '—' : Array.isArray(v) ? [] : typeof v === 'number' ? 0 : null]),
  ) as unknown as HarnessProvenance;
  return {
    ...blank,
    id: `${UNAVAILABLE_ID_PREFIX}${raw}`,
    name: UNAVAILABLE_HARNESS_LABEL,
    holoStatus: 'offline',
    holoLabel: UNAVAILABLE_HARNESS_LABEL,
    statusLabel: UNAVAILABLE_HARNESS_LABEL,
    cluster: 'unavailable',
    mapped: false,
    role: 'Outside the roster',
    shortRole: 'Outside roster',
    roleClass: 'unavailable',
    statusGlyph: '○',
    holoGlyph: '○',
    orb: '',
    brandSvg: null,
    mascot: null,
    mascotActive: null,
    modelAsset: null,
    earthAnchorId: null,
    lat: null,
    lon: null,
  };
}

export function liveHarnessNamesOf(tasks: readonly { harness?: string | null }[]): string[] {
  return [...new Set(tasks.map((t) => String(t.harness ?? '').trim()).filter(Boolean))];
}

// Roster plus one unavailable record per live name that is not in the roster.
export function harnessRecords(liveNames: readonly string[] = []): HarnessProvenance[] {
  const extra = [...new Set(liveNames.map((n) => n.trim()).filter(Boolean))]
    .filter((n) => !resolveHarnessRecord(n).spec)
    .map(unavailableHarnessRecord);
  return [...HARNESS_PROVENANCE, ...extra];
}
