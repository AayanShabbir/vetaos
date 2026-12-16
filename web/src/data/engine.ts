import { HARNESS_PROVENANCE } from './engineProvenance';

export {
  HARNESS_COMM_SEED,
  HARNESS_PROVENANCE,
  RECENT_RUNS,
  UNMAPPED_CLUSTER_IDS,
  buildSystemLoadSeries,
  gateBadge,
  type CommMessage,
  type HarnessProvenance,
} from './engineProvenance';

export const RIG_SNAPSHOT = {
  host: 'thedon',
  os: 'Omarchy (Arch Linux)',
  uptime: '6 d 14 h',
  link: 'Linked · SSH tunnel',
  usage: {
    CPU: [34, '16 cores · 34%'] as const,
    GPU: [58, 'RTX 4090 · 58%'] as const,
    RAM: [47, '30 / 64 GB'] as const,
  },
};

export const SYSTEM_SECURITY_ITEMS = [
  '✓ Local only on 127.0.0.1',
  '✓ Read-only HTTP',
  '✓ No remote calls',
  '✓ Safe DOM rendering',
  '✓ Loopback host guard and same-origin assets',
] as const;

export const SYSTEM_STORAGE = {
  snapshotDate: '2026-11-27',
  cacheSize: '214 MB',
  knowledgeNotes: '14 notes',
  savantSync: 'Not connected',
  nextSync: 'When the rig link is live',
} as const;

export const ENGINE_STATUSBAR_METRICS = {
  totalHarnesses: HARNESS_PROVENANCE.length,
  mappedHarnesses: HARNESS_PROVENANCE.filter((h) => h.mapped).length,
  rigName: 'Rig thedon · linked',
} as const;

export const FLEET_DEMO_HISTORY = {
  hours: Array.from({ length: 48 }, (_, i) => (i * 24) / 47),
  outcomes: [
    [12, 14, 13, 16, 15, 18, 17],
    [4, 3, 5, 3, 4, 2, 3],
    [1, 2, 1, 2, 1, 2, 1],
  ],
} as const;

export const OVERVIEW_SAMPLE_SCHEDULE = [
  { pillClass: 'is-green', pillText: '✓ Done', title: 'phase: Intake & Lock · Antigravity', phase: 'VERIFIED' },
  { pillClass: 'is-green', pillText: '✓ Done', title: 'parallel: Tokens + Shell UI · Gemini', phase: 'VERIFIED' },
  { pillClass: 'is-blue', pillText: '● Active', title: 'pipeline: Worker Execution · Claude', phase: '1/3' },
  { pillClass: 'is-amber', pillText: '▲ Gate', title: 'phase: Red-Green SHA Gate · Hermes', phase: '2/3' },
  { pillClass: 'is-red', pillText: '▲ Blocked', title: 'phase: Independent Verify · Codex', phase: 'BLOCKED' },
  { pillClass: 'is-neutral', pillText: '○ Queued', title: 'phase: Release Signoff · OpenCode', phase: '0/3' },
] as const;

export const OVERVIEW_QUEUE_ITEMS = [
  { harness: 'Codex', title: 'phase: Independent Verify', reason: 'Codex · share', wsId: 'demo-ws-observatory', taskId: 'demo-t06' },
  { harness: 'Claude', title: 'pipeline: Worker Execution', reason: 'Claude · 1/3', wsId: 'demo-ws-observatory', taskId: 'demo-t03' },
  { harness: 'Hermes', title: 'phase: Red-Green SHA Gate', reason: 'Hermes · 2/3', wsId: 'demo-ws-observatory', taskId: 'demo-t05' },
  { harness: 'Antigravity', title: 'parallel: UI Polish & Local Lint', reason: 'Antigravity · share', wsId: 'demo-ws-observatory', taskId: 'demo-t04' },
  { harness: 'Antigravity', title: 'phase: Intake & Lock', reason: 'Antigravity · inherit', wsId: 'demo-ws-observatory', taskId: 'demo-t01' },
] as const;

export function getGateMeta(gateState: string): { cls: string; glyph: string; label: string } {
  const g = String(gateState || 'UNVERIFIED').toUpperCase();
  if (g === 'VERIFIED') return { cls: 'is-green', glyph: '✓', label: 'VERIFIED' };
  if (g === 'AWAITING APPROVAL') return { cls: 'is-amber', glyph: '◆', label: 'AWAITING APPROVAL' };
  if (g === 'BLOCKED') return { cls: 'is-red', glyph: '▲', label: 'BLOCKED' };
  return { cls: 'is-neutral', glyph: '○', label: 'UNVERIFIED' };
}
