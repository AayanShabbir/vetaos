export {
  HARNESS_PROVENANCE,
  RECENT_RUNS,
  UNMAPPED_CLUSTER_IDS,
  buildSystemLoadSeries,
  type HarnessProvenance,
} from './engineProvenance';

/** Only what is known about the rig. Nothing reads it live yet, so the rest says so. */
export const RIG_SNAPSHOT = {
  host: 'thedon',
  os: 'Omarchy (Arch Linux)',
  gpu: 'GTX 1660 · 6 GB',
  uptime: 'Not read yet',
  link: 'Not read yet',
  load: 'Not read yet',
};

export const SYSTEM_SECURITY_ITEMS = [
  '✓ Local only on 127.0.0.1',
  '✓ Read-only HTTP',
  '✓ No remote calls',
  '✓ Safe DOM rendering',
  '✓ Loopback host guard and same-origin assets',
] as const;

export const SYSTEM_STORAGE = {
  snapshotDate: 'Not read yet',
  cacheSize: 'Not read yet',
  knowledgeNotes: 'Not read yet',
  savantSync: 'Not connected',
  nextSync: 'When the rig link is live',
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
  { pillClass: 'is-green', pillText: '✓ Done', title: 'Plan: lock goal and scope · Claude', phase: 'VERIFIED' },
  { pillClass: 'is-green', pillText: '✓ Done', title: 'Architect: split the work · Codex', phase: 'VERIFIED' },
  { pillClass: 'is-blue', pillText: '● Active', title: 'Engineer: worker core · Claude', phase: '1/3' },
  { pillClass: 'is-neutral', pillText: '○ Ready', title: 'Engineer: shell polish · Antigravity', phase: 'UNVERIFIED' },
  { pillClass: 'is-red', pillText: '▲ Blocked', title: 'Verifier: independent check · Gemini', phase: 'BLOCKED' },
  { pillClass: 'is-neutral', pillText: '○ Queued', title: 'Validate 2D SVG fallback label clearances · Codex', phase: '0/3' },
] as const;

export const OVERVIEW_QUEUE_ITEMS = [
  { harness: 'Gemini', title: 'Verifier: independent check', reason: 'Gemini · share', wsId: 'demo-ws-observatory', taskId: 'demo-t08' },
  { harness: 'Claude', title: 'Engineer: worker core', reason: 'Claude · 1/3', wsId: 'demo-ws-observatory', taskId: 'demo-t06' },
  { harness: 'Antigravity', title: 'Engineer: shell polish', reason: 'Antigravity · share', wsId: 'demo-ws-observatory', taskId: 'demo-t07' },
  { harness: 'Codex', title: 'Architect: merge findings', reason: 'Codex · inherit', wsId: 'demo-ws-observatory', taskId: 'demo-t05' },
  { harness: 'Claude', title: 'Plan: lock goal and scope', reason: 'Claude · inherit', wsId: 'demo-ws-observatory', taskId: 'demo-t01' },
] as const;

export function getGateMeta(gateState: string): { cls: string; glyph: string; label: string } {
  const g = String(gateState || 'UNVERIFIED').toUpperCase();
  if (g === 'VERIFIED') return { cls: 'is-green', glyph: '✓', label: 'VERIFIED' };
  if (g === 'AWAITING APPROVAL') return { cls: 'is-amber', glyph: '◆', label: 'AWAITING APPROVAL' };
  if (g === 'BLOCKED') return { cls: 'is-red', glyph: '▲', label: 'BLOCKED' };
  return { cls: 'is-neutral', glyph: '○', label: 'UNVERIFIED' };
}
