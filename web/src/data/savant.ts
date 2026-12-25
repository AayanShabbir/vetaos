export type PipelineStageKey = 'blocked' | 'active' | 'todo' | 'done';
export type PipelineGateState = 'VERIFIED' | 'AWAITING APPROVAL' | 'BLOCKED' | 'UNVERIFIED';
export type PipelineEdgeState = 'critical' | 'done' | 'todo' | 'ready';

export interface SavantWorkspace {
  workspace_id: string;
  name: string;
  status: 'open' | 'closed' | string;
  description: string;
  priority: 'critical' | 'high' | 'medium' | 'low' | string;
  created_at: string;
  updated_at: string;
}

export interface SavantTask {
  task_id: string;
  workspace_id: string;
  title: string;
  status: string;
  priority: string;
  depends_on: string[];
  seq: number;
  harness: string;
  gateState: PipelineGateState | string;
  workspaceMode: string;
  verifier: string;
  elapsed: string;
  budget: string;
  stepLog: string[];
  created_at: string;
  updated_at: string;
}

export interface SavantSnapshot {
  status: string;
  source: string;
  metadata_only: boolean;
  read_only: boolean;
  note: string;
  fetched_at: string;
  summary: {
    workspaces_total: number;
    workspaces_open: number;
    tasks_total: number;
    dependency_edges: number;
  };
  workspaces: SavantWorkspace[];
  tasks: SavantTask[];
}

export interface WorkspaceStats extends SavantWorkspace {
  taskCount: number;
  edgeCount: number;
  doneCount: number;
  progressPct: number;
  isOpen: boolean;
}

export interface RecentRunItem {
  time: string;
  workspace: string;
  tone: 'green' | 'amber';
  outcome: string;
  duration: string;
  cause?: string;
}

export interface PipelineColHeader {
  depthIdx: number;
  label: string;
  count: number;
  x: number;
  y: number;
  width: number;
}

export interface PipelineNodeLayout {
  task: SavantTask;
  depth: number;
  stageKey: PipelineStageKey;
  inCount: number;
  outCount: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PipelineEdgeLayout {
  sourceId: string;
  targetId: string;
  d: string;
  edgeState: PipelineEdgeState;
}

export interface PipelineLayoutResult {
  layoutMode: 'dag' | 'constellation';
  colHeaders: PipelineColHeader[];
  nodes: PipelineNodeLayout[];
  edges: PipelineEdgeLayout[];
  unlinkedTasks: SavantTask[];
  depthMap: Map<string, number>;
  bounds: {
    width: number;
    height: number;
  };
}

export interface GateBadgeInfo {
  cls: 'is-green' | 'is-amber' | 'is-red' | 'is-neutral';
  glyph: string;
  label: string;
  shortLabel: string;
}

export const STAGES: ReadonlyArray<{ key: PipelineStageKey; label: string }> = [
  { key: 'blocked', label: 'Blocked' },
  { key: 'active', label: 'Ready / In Progress' },
  { key: 'todo', label: 'Todo' },
  { key: 'done', label: 'Done' },
];

export const NODE_W = 184;
export const NODE_H = 132;
export const COL_GAP = 32;
export const CONSTELLATION_COL_GAP = 48;
export const ROW_GAP = 20;
export const HEADER_Y = 0;
export const HEADER_H = 34;
export const NODES_TOP_Y = 54;
export const WORLD_PAD = 24;

export const RECENT_RUNS: readonly RecentRunItem[] = [
  { time: '11:04', workspace: 'Harness Orchestration', tone: 'green', outcome: 'Succeeded', duration: '14m' },
  { time: '10:48', workspace: 'Elbow Sensor Calibration', tone: 'green', outcome: 'Succeeded', duration: '8m' },
  {
    time: '10:16',
    workspace: 'Harness Orchestration',
    tone: 'amber',
    outcome: 'Stopped',
    duration: '22m',
    cause: 'Paused for approval at Engineer: worker core',
  },
  { time: '09:52', workspace: 'Elbow Sensor Calibration', tone: 'green', outcome: 'Succeeded', duration: '6m' },
  { time: '09:32', workspace: 'Harness Orchestration', tone: 'green', outcome: 'Succeeded', duration: '13m' },
  {
    time: '09:04',
    workspace: 'Empty Sandbox Workspace',
    tone: 'amber',
    outcome: 'Stopped',
    duration: '1m',
    cause: 'Workspace has no tasks to run',
  },
  { time: '08:40', workspace: 'Elbow Sensor Calibration', tone: 'green', outcome: 'Succeeded', duration: '9m' },
  { time: '08:12', workspace: 'Harness Orchestration', tone: 'green', outcome: 'Succeeded', duration: '16m' },
];

export const DEMO_SNAPSHOT: SavantSnapshot = {
  status: 'ok',
  source: 'design_sample',
  metadata_only: true,
  read_only: true,
  note: 'Illustrative dataset. run_workflow topological flow only, zero backend wiring.',
  fetched_at: '2026-11-26T00:00:00Z',
  summary: {
    workspaces_total: 4,
    workspaces_open: 3,
    tasks_total: 14,
    dependency_edges: 12,
  },
  workspaces: [
    {
      workspace_id: 'demo-ws-observatory',
      name: 'Harness Orchestration',
      status: 'open',
      description: 'Illustrative pipeline: plan, architect, two researchers, architect, engineers, verifier.',
      priority: 'high',
      created_at: '2026-11-20T09:00:00Z',
      updated_at: '2026-11-26T00:00:00Z',
    },
    {
      workspace_id: 'demo-ws-shader',
      name: 'Elbow Sensor Calibration',
      status: 'open',
      description: 'Illustrative plan and sequential calibration chain.',
      priority: 'medium',
      created_at: '2026-11-21T11:30:00Z',
      updated_at: '2026-11-25T18:15:00Z',
    },
    {
      workspace_id: 'demo-ws-inventory',
      name: 'Inventory cleanup',
      status: 'closed',
      description: 'Illustrative workspace with zero dependency edges.',
      priority: 'low',
      created_at: '2026-11-18T14:00:00Z',
      updated_at: '2026-11-19T16:40:00Z',
    },
    {
      workspace_id: 'demo-ws-empty',
      name: 'Empty Sandbox Workspace',
      status: 'open',
      description: 'Illustrative empty workspace state.',
      priority: 'low',
      created_at: '2026-11-22T08:00:00Z',
      updated_at: '2026-11-22T08:00:00Z',
    },
  ],
  tasks: [
    {
      task_id: 'demo-t01',
      workspace_id: 'demo-ws-observatory',
      title: 'Plan: lock goal and scope',
      status: 'done',
      priority: 'high',
      depends_on: [],
      seq: 1,
      harness: 'Claude',
      gateState: 'VERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Codex',
      elapsed: '08m 12s',
      budget: '15m',
      stepLog: [
        '09:10:02 [plan] Goal, scope and checks written',
        '09:18:14 [done] Plan approved',
      ],
      created_at: '2026-11-20T09:10:00Z',
      updated_at: '2026-11-25T10:00:00Z',
    },
    {
      task_id: 'demo-t02',
      workspace_id: 'demo-ws-observatory',
      title: 'Architect: split the work',
      status: 'done',
      priority: 'high',
      depends_on: ['demo-t01'],
      seq: 2,
      harness: 'Codex',
      gateState: 'VERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Claude',
      elapsed: '07m 05s',
      budget: '15m',
      stepLog: [
        '09:22:11 [design] Two research questions cut',
        '09:29:16 [done] Briefs sent to both researchers',
      ],
      created_at: '2026-11-20T09:30:00Z',
      updated_at: '2026-11-25T11:00:00Z',
    },
    {
      task_id: 'demo-t03',
      workspace_id: 'demo-ws-observatory',
      title: 'Researcher: library options',
      status: 'done',
      priority: 'medium',
      depends_on: ['demo-t02'],
      seq: 3,
      harness: 'DeepSeek',
      gateState: 'VERIFIED',
      workspaceMode: 'share',
      verifier: 'Codex',
      elapsed: '11m 05s',
      budget: '20m',
      stepLog: [
        '09:31:02 [research] Compared three layout libraries',
        '09:42:07 [done] Findings filed',
      ],
      created_at: '2026-11-20T09:35:00Z',
      updated_at: '2026-11-25T12:00:00Z',
    },
    {
      task_id: 'demo-t04',
      workspace_id: 'demo-ws-observatory',
      title: 'Researcher: prior decisions',
      status: 'done',
      priority: 'medium',
      depends_on: ['demo-t02'],
      seq: 4,
      harness: 'Hermes',
      gateState: 'VERIFIED',
      workspaceMode: 'share',
      verifier: 'Codex',
      elapsed: '09m 50s',
      budget: '20m',
      stepLog: [
        '09:31:05 [research] Read earlier design notes',
        '09:40:55 [done] Two constraints found',
      ],
      created_at: '2026-11-20T09:35:00Z',
      updated_at: '2026-11-25T12:05:00Z',
    },
    {
      task_id: 'demo-t05',
      workspace_id: 'demo-ws-observatory',
      title: 'Architect: merge findings',
      status: 'done',
      priority: 'high',
      depends_on: ['demo-t03', 'demo-t04'],
      seq: 5,
      harness: 'Codex',
      gateState: 'VERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Claude',
      elapsed: '07m 15s',
      budget: '15m',
      stepLog: [
        '09:44:10 [design] Merged both reports',
        '09:51:25 [done] Build briefs ready',
      ],
      created_at: '2026-11-21T16:00:00Z',
      updated_at: '2026-11-25T15:20:00Z',
    },
    {
      task_id: 'demo-t06',
      workspace_id: 'demo-ws-observatory',
      title: 'Engineer: worker core',
      status: 'in-progress',
      priority: 'critical',
      depends_on: ['demo-t05'],
      seq: 6,
      harness: 'Claude',
      gateState: 'AWAITING APPROVAL',
      workspaceMode: 'branch',
      verifier: 'DeepSeek',
      elapsed: '14m 20s',
      budget: '30m',
      stepLog: [
        '11:02:14 [build] Topological sort in place',
        '11:02:19 [test] Unit tests pass',
        '11:02:24 [state] Waiting for your approval',
      ],
      created_at: '2026-11-21T16:10:00Z',
      updated_at: '2026-11-26T20:10:00Z',
    },
    {
      task_id: 'demo-t07',
      workspace_id: 'demo-ws-observatory',
      title: 'Engineer: shell polish',
      status: 'ready',
      priority: 'medium',
      depends_on: ['demo-t05'],
      seq: 7,
      harness: 'AGY',
      gateState: 'UNVERIFIED',
      workspaceMode: 'share',
      verifier: 'DeepSeek',
      elapsed: '04m 48s',
      budget: '15m',
      stepLog: [
        '11:10:05 [build] Dock and control bar aligned',
        '11:14:53 [ready] Gate check pending',
      ],
      created_at: '2026-11-21T16:15:00Z',
      updated_at: '2026-11-26T21:00:00Z',
    },
    {
      task_id: 'demo-t08',
      workspace_id: 'demo-ws-observatory',
      title: 'Verifier: independent check',
      status: 'blocked',
      priority: 'critical',
      depends_on: ['demo-t06', 'demo-t07'],
      seq: 8,
      harness: 'DeepSeek',
      gateState: 'BLOCKED',
      workspaceMode: 'share',
      verifier: 'Codex',
      elapsed: '00m 00s',
      budget: '15m',
      stepLog: [
        '11:28:16 [blocked] Waiting on both engineers',
      ],
      created_at: '2026-11-22T10:00:00Z',
      updated_at: '2026-11-26T22:30:00Z',
    },
    {
      task_id: 'demo-s00',
      workspace_id: 'demo-ws-shader',
      title: 'Plan: scope the sensor pass',
      status: 'done',
      priority: 'medium',
      depends_on: [],
      seq: 1,
      harness: 'Claude',
      gateState: 'VERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Codex',
      elapsed: '05m 10s',
      budget: '10m',
      stepLog: [
        '11:50:00 [plan] Three calibration steps agreed',
      ],
      created_at: '2026-11-21T11:40:00Z',
      updated_at: '2026-11-21T12:00:00Z',
    },
    {
      task_id: 'demo-s01',
      workspace_id: 'demo-ws-shader',
      title: 'Calibrate the encoder zero on both motors',
      status: 'done',
      priority: 'medium',
      depends_on: ['demo-s00'],
      seq: 2,
      harness: 'AGY',
      gateState: 'VERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Claude',
      elapsed: '09m 30s',
      budget: '15m',
      stepLog: [
        '12:00:04 [sensor] Aligned both encoders to one index mark',
        '12:09:34 [done] Locked encoder offset table',
      ],
      created_at: '2026-11-21T12:00:00Z',
      updated_at: '2026-11-22T12:00:00Z',
    },
    {
      task_id: 'demo-s02',
      workspace_id: 'demo-ws-shader',
      title: 'Smooth the slow-speed torque falloff',
      status: 'in-progress',
      priority: 'high',
      depends_on: ['demo-s01'],
      seq: 3,
      harness: 'Hermes',
      gateState: 'AWAITING APPROVAL',
      workspaceMode: 'branch',
      verifier: 'Codex',
      elapsed: '07m 44s',
      budget: '20m',
      stepLog: [
        '13:01:12 [sensor] Isolated the ripple below ten turns a minute',
        '13:08:56 [active] Profiling low speed smoothness',
      ],
      created_at: '2026-11-22T13:00:00Z',
      updated_at: '2026-11-23T14:00:00Z',
    },
    {
      task_id: 'demo-s03',
      workspace_id: 'demo-ws-shader',
      title: 'Validate the encoder fallback on one line',
      status: 'todo',
      priority: 'medium',
      depends_on: ['demo-s02'],
      seq: 4,
      harness: 'Codex',
      gateState: 'UNVERIFIED',
      workspaceMode: 'share',
      verifier: 'AGY',
      elapsed: '00m 00s',
      budget: '10m',
      stepLog: ['15:00:00 [queued] Pending the slow-speed torque falloff'],
      created_at: '2026-11-23T15:00:00Z',
      updated_at: '2026-11-23T18:15:00Z',
    },
    {
      task_id: 'demo-i01',
      workspace_id: 'demo-ws-inventory',
      title: 'Catalog legacy surface tokens',
      status: 'done',
      priority: 'low',
      depends_on: [],
      seq: 1,
      harness: 'AGY',
      gateState: 'VERIFIED',
      workspaceMode: 'share',
      verifier: 'AGY',
      elapsed: '05m 12s',
      budget: '10m',
      stepLog: [
        '14:10:00 [inventory] Indexed 124 legacy CSS variables',
        '14:15:12 [done] Mapped compatibility aliases',
      ],
      created_at: '2026-11-18T14:10:00Z',
      updated_at: '2026-11-19T12:00:00Z',
    },
    {
      task_id: 'demo-i02',
      workspace_id: 'demo-ws-inventory',
      title: 'Archive retired V2 telemetry notes',
      status: 'todo',
      priority: 'low',
      depends_on: [],
      seq: 2,
      harness: 'OpenCode',
      gateState: 'UNVERIFIED',
      workspaceMode: 'inherit',
      verifier: 'Codex',
      elapsed: '00m 00s',
      budget: '10m',
      stepLog: ['15:00:00 [queued] Pending local host verification'],
      created_at: '2026-11-18T15:00:00Z',
      updated_at: '2026-11-19T16:40:00Z',
    },
  ],
};

export function mapTaskStage(rawStatus: string | null | undefined): PipelineStageKey {
  const s = String(rawStatus ?? '').trim().toLowerCase();
  if (s === 'blocked' || s === 'hold' || s === 'on-hold') return 'blocked';
  if (
    s === 'ready' ||
    s === 'in-progress' ||
    s === 'in_progress' ||
    s === 'active' ||
    s === 'running'
  ) {
    return 'active';
  }
  if (s === 'done' || s === 'completed' || s === 'closed') return 'done';
  return 'todo';
}

export function stageDisplayLabel(stageKey: PipelineStageKey): string {
  if (stageKey === 'done') return 'Done';
  if (stageKey === 'blocked') return 'Blocked';
  if (stageKey === 'active') return 'Active';
  return 'Todo';
}

export function formatStatusLabel(rawStatus: string | null | undefined): string {
  const s = String(rawStatus ?? 'todo').trim().toLowerCase();
  if (!s) return 'Todo';
  return s.replace(/[-_]/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatPriorityLabel(rawPriority: string | null | undefined): string {
  const p = String(rawPriority ?? 'medium').trim().toLowerCase();
  return p.charAt(0).toUpperCase() + p.slice(1);
}

export function formatTimestamp(raw: string | null | undefined): string {
  if (!raw) return 'Unavailable';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

export function gateBadgeInfo(gateState: string | null | undefined): GateBadgeInfo {
  const g = String(gateState ?? 'UNVERIFIED').toUpperCase();
  if (g === 'VERIFIED') {
    return { cls: 'is-green', glyph: '✓', label: 'VERIFIED', shortLabel: 'VERIFIED' };
  }
  if (g === 'AWAITING APPROVAL') {
    return { cls: 'is-amber', glyph: '◆', label: 'AWAITING APPROVAL', shortLabel: 'AWAITING' };
  }
  if (g === 'BLOCKED') {
    return { cls: 'is-red', glyph: '▲', label: 'BLOCKED', shortLabel: 'BLOCKED' };
  }
  return { cls: 'is-neutral', glyph: '○', label: 'UNVERIFIED', shortLabel: 'UNVERIFIED' };
}

export function computeWorkspaceStats(dataset: SavantSnapshot | null): {
  workspaces: WorkspaceStats[];
  tasksByWs: Map<string, SavantTask[]>;
  edgesByWs: Map<string, number>;
} {
  if (!dataset || !Array.isArray(dataset.workspaces)) {
    return { workspaces: [], tasksByWs: new Map(), edgesByWs: new Map() };
  }
  const tasksByWs = new Map<string, SavantTask[]>();
  const edgesByWs = new Map<string, number>();
  const tasks = Array.isArray(dataset.tasks) ? dataset.tasks : [];

  tasks.forEach((task) => {
    const wid = String(task.workspace_id || '');
    if (!tasksByWs.has(wid)) tasksByWs.set(wid, []);
    tasksByWs.get(wid)?.push(task);
    const deps = Array.isArray(task.depends_on) ? task.depends_on : [];
    edgesByWs.set(wid, (edgesByWs.get(wid) || 0) + deps.length);
  });

  const workspaces: WorkspaceStats[] = dataset.workspaces.map((ws) => {
    const wid = String(ws.workspace_id || '');
    const wsTasks = tasksByWs.get(wid) || [];
    const wsEdges = edgesByWs.get(wid) || 0;
    const doneCount = wsTasks.filter((t) => mapTaskStage(t.status) === 'done').length;
    const progressPct = wsTasks.length ? Math.round((doneCount / wsTasks.length) * 100) : 0;
    return {
      ...ws,
      workspace_id: wid,
      taskCount: wsTasks.length,
      edgeCount: wsEdges,
      doneCount,
      progressPct,
      isOpen: String(ws.status || '').trim().toLowerCase() === 'open',
    };
  });

  workspaces.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if ((b.edgeCount > 0) !== (a.edgeCount > 0)) return b.edgeCount > 0 ? 1 : -1;
    if (b.edgeCount !== a.edgeCount) return b.edgeCount - a.edgeCount;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  return { workspaces, tasksByWs, edgesByWs };
}

export function pickDefaultWorkspaceId(workspaces: readonly WorkspaceStats[]): string | null {
  if (!workspaces.length) return null;
  const anyWithEdges = workspaces.find((w) => w.edgeCount > 0);
  if (anyWithEdges) return anyWithEdges.workspace_id;
  const firstOpen = workspaces.find((w) => w.isOpen);
  return firstOpen ? firstOpen.workspace_id : (workspaces[0]?.workspace_id ?? null);
}

export function getFilteredWorkspaces(
  workspaces: readonly WorkspaceStats[],
  tasksByWs: Map<string, SavantTask[]>,
  workspaceFilter: string,
  searchQuery: string,
): WorkspaceStats[] {
  const q = searchQuery.trim().toLowerCase();
  return workspaces.filter((ws) => {
    if (workspaceFilter === 'open' && !ws.isOpen) return false;
    if (workspaceFilter === 'edges' && ws.edgeCount === 0) return false;
    if (!q) return true;
    const wsMatch =
      String(ws.name || '').toLowerCase().includes(q) ||
      String(ws.workspace_id || '').toLowerCase().includes(q) ||
      String(ws.description || '').toLowerCase().includes(q);
    if (wsMatch) return true;
    const wsTasks = tasksByWs.get(ws.workspace_id) || [];
    return wsTasks.some((t) => String(t.title || '').toLowerCase().includes(q));
  });
}

export function getFilteredTasks(
  wsTasks: readonly SavantTask[],
  statusFilters: ReadonlySet<string>,
  priorityFilters: ReadonlySet<string>,
): SavantTask[] {
  const hasStatus = statusFilters.size > 0;
  const hasPriority = priorityFilters.size > 0;
  return wsTasks.filter((t) => {
    const stageKey = mapTaskStage(t.status);
    const priorityKey = String(t.priority || 'medium').trim().toLowerCase();
    if (hasStatus && !statusFilters.has(stageKey)) return false;
    if (hasPriority && !priorityFilters.has(priorityKey)) return false;
    return true;
  });
}

export function wrapTitleLines(title: string, maxChars = 24): string[] {
  const words = String(title || 'Untitled task').trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length === 1) {
        const rest = words.slice(i).join(' ');
        lines.push(rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}…` : rest);
        return lines;
      }
      current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

export function computeEdgePath(
  src: { x: number; y: number; w: number; h: number },
  dst: { x: number; y: number; w: number; h: number },
): string {
  const x1 = src.x + src.w;
  const y1 = src.y + src.h / 2;
  const x2 = dst.x;
  const y2 = dst.y + dst.h / 2;

  if (x2 > x1 + 8) {
    const mid = (x1 + x2) / 2;
    const radius = Math.min(8, Math.abs(y2 - y1) / 2, (x2 - x1) / 4);
    const sign = Math.sign(y2 - y1);
    if (!sign) return `M ${x1} ${y1} H ${x2}`;
    return `M ${x1} ${y1} H ${mid - radius} Q ${mid} ${y1} ${mid} ${y1 + sign * radius} V ${y2 - sign * radius} Q ${mid} ${y2} ${mid + radius} ${y2} H ${x2}`;
  }
  const arcY = Math.min(src.y, dst.y) - 32;
  const sx = src.x + src.w / 2;
  const ex = dst.x + dst.w / 2;
  return `M ${sx} ${src.y} V ${arcY + 8} Q ${sx} ${arcY} ${sx + 8} ${arcY} H ${ex - 8} Q ${ex} ${arcY} ${ex} ${arcY + 8} V ${dst.y}`;
}

export function buildZeroEdgeConstellationLayout(
  allWsTasks: readonly SavantTask[],
): PipelineLayoutResult {
  const buckets = new Map<PipelineStageKey, SavantTask[]>(STAGES.map((s) => [s.key, []]));
  allWsTasks.forEach((t) => {
    buckets.get(mapTaskStage(t.status))?.push(t);
  });

  const colHeaders: PipelineColHeader[] = [];
  const nodes: PipelineNodeLayout[] = [];
  const depthMap = new Map<string, number>();
  let colIdx = 0;
  let maxRows = 1;

  STAGES.forEach((st) => {
    const list = buckets.get(st.key) || [];
    if (!list.length) return;
    maxRows = Math.max(maxRows, list.length);
    const x = WORLD_PAD + colIdx * (NODE_W + CONSTELLATION_COL_GAP);

    colHeaders.push({
      depthIdx: colIdx,
      label: st.label,
      count: list.length,
      x,
      y: HEADER_Y,
      width: NODE_W,
    });

    list.forEach((t, rowIdx) => {
      const tid = String(t.task_id);
      depthMap.set(tid, 0);
      nodes.push({
        task: t,
        depth: 0,
        stageKey: st.key,
        inCount: 0,
        outCount: 0,
        x,
        y: NODES_TOP_Y + rowIdx * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });
    });

    colIdx += 1;
  });

  const totalWidth =
    WORLD_PAD * 2 +
    Math.max(1, colIdx) * NODE_W +
    Math.max(0, colIdx - 1) * CONSTELLATION_COL_GAP;
  const totalHeight =
    NODES_TOP_Y + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP + WORLD_PAD;

  return {
    layoutMode: 'constellation',
    colHeaders,
    nodes,
    edges: [],
    unlinkedTasks: [],
    depthMap,
    bounds: {
      width: Math.max(480, totalWidth),
      height: Math.max(260, totalHeight),
    },
  };
}

export function buildTopologicalFlowLayout(
  allWsTasks: readonly SavantTask[],
  includeUnlinked = false,
  customPositions: Record<string, { x: number; y: number }> = {},
): PipelineLayoutResult {
  const byId = new Map(allWsTasks.map((t) => [String(t.task_id), t]));
  const inEdges = new Map<string, string[]>();
  const outEdges = new Map<string, string[]>();
  const rawEdges: Array<{ sourceId: string; targetId: string }> = [];

  allWsTasks.forEach((t) => {
    const tid = String(t.task_id);
    inEdges.set(tid, []);
    outEdges.set(tid, []);
  });

  allWsTasks.forEach((t) => {
    const targetId = String(t.task_id);
    const deps = Array.isArray(t.depends_on) ? t.depends_on : [];
    deps.forEach((rawDep) => {
      const sourceId = String(rawDep);
      if (byId.has(sourceId) && sourceId !== targetId) {
        const targetIn = inEdges.get(targetId);
        if (targetIn && !targetIn.includes(sourceId)) {
          targetIn.push(sourceId);
          outEdges.get(sourceId)?.push(targetId);
          rawEdges.push({ sourceId, targetId });
        }
      }
    });
  });

  if (rawEdges.length === 0) {
    return buildZeroEdgeConstellationLayout(allWsTasks);
  }

  const connectedIds = new Set<string>();
  rawEdges.forEach(({ sourceId, targetId }) => {
    connectedIds.add(sourceId);
    connectedIds.add(targetId);
  });

  const connectedTasks = includeUnlinked
    ? [...allWsTasks]
    : allWsTasks.filter((t) => connectedIds.has(String(t.task_id)));
  const unlinkedTasks = includeUnlinked
    ? []
    : allWsTasks.filter((t) => !connectedIds.has(String(t.task_id)));

  const depthMap = new Map<string, number>();
  const remainingIn = new Map<string, number>();
  connectedTasks.forEach((t) => {
    const tid = String(t.task_id);
    depthMap.set(tid, 0);
    remainingIn.set(tid, (inEdges.get(tid) || []).length);
  });

  const queue: string[] = [];
  connectedTasks.forEach((t) => {
    const tid = String(t.task_id);
    if ((remainingIn.get(tid) || 0) === 0) queue.push(tid);
  });

  const topoOrder: string[] = [];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift() as string;
    if (visited.has(u)) continue;
    visited.add(u);
    topoOrder.push(u);

    const children = outEdges.get(u) || [];
    children.forEach((v) => {
      const candidateDepth = (depthMap.get(u) || 0) + 1;
      if (candidateDepth > (depthMap.get(v) || 0)) {
        depthMap.set(v, candidateDepth);
      }
      const nextIn = (remainingIn.get(v) || 0) - 1;
      remainingIn.set(v, nextIn);
      if (nextIn <= 0 && !visited.has(v)) {
        queue.push(v);
      }
    });
  }

  connectedTasks.forEach((t) => {
    const tid = String(t.task_id);
    if (!visited.has(tid)) {
      topoOrder.push(tid);
    }
  });

  const distToLeaf = new Map<string, number>();
  for (let i = topoOrder.length - 1; i >= 0; i -= 1) {
    const u = topoOrder[i];
    if (!u) continue;
    const children = (outEdges.get(u) || []).filter(
      (v) => (depthMap.get(v) || 0) > (depthMap.get(u) || 0),
    );
    if (children.length === 0) {
      distToLeaf.set(u, 0);
    } else {
      let maxChild = 0;
      children.forEach((v) => {
        maxChild = Math.max(maxChild, 1 + (distToLeaf.get(v) || 0));
      });
      distToLeaf.set(u, maxChild);
    }
  }

  let globalMaxChain = 0;
  topoOrder.forEach((u) => {
    globalMaxChain = Math.max(globalMaxChain, (depthMap.get(u) || 0) + (distToLeaf.get(u) || 0));
  });

  const criticalEdgeKeys = new Set<string>();
  rawEdges.forEach(({ sourceId, targetId }) => {
    const tTask = byId.get(targetId);
    const sDepth = depthMap.get(sourceId) || 0;
    const tDepth = depthMap.get(targetId) || 0;
    const tTail = distToLeaf.get(targetId) || 0;
    const onLongestChain = sDepth + 1 + tTail >= globalMaxChain && tDepth === sDepth + 1;
    const isBlockedOrActiveFlow =
      mapTaskStage(tTask?.status) === 'blocked' ||
      (mapTaskStage(tTask?.status) === 'active' &&
        String(tTask?.priority).toLowerCase() === 'critical');

    if (onLongestChain || isBlockedOrActiveFlow) {
      criticalEdgeKeys.add(`${sourceId}->${targetId}`);
    }
  });

  const maxDepth = Math.max(0, ...Array.from(depthMap.values()));
  const columns: SavantTask[][] = Array.from({ length: maxDepth + 1 }, () => []);
  connectedTasks.forEach((t) => {
    const d = depthMap.get(String(t.task_id)) || 0;
    columns[d]?.push(t);
  });

  const nodePositions = new Map<string, PipelineNodeLayout>();
  let maxRows = 1;

  columns.forEach((col, depthIdx) => {
    if (depthIdx === 0) {
      col.sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0));
    } else {
      col.sort((a, b) => {
        const avgParentY = (task: SavantTask) => {
          const parents = inEdges.get(String(task.task_id)) || [];
          const ys = parents
            .map((pid) => nodePositions.get(pid)?.y)
            .filter((y): y is number => typeof y === 'number');
          if (!ys.length) return 99999;
          return ys.reduce((acc, v) => acc + v, 0) / ys.length;
        };
        const diff = avgParentY(a) - avgParentY(b);
        if (Math.abs(diff) > 1) return diff;
        return (Number(a.seq) || 0) - (Number(b.seq) || 0);
      });
    }

    maxRows = Math.max(maxRows, col.length);
    col.forEach((t, rowIdx) => {
      const tid = String(t.task_id);
      const x = WORLD_PAD + depthIdx * (NODE_W + COL_GAP);
      const y = NODES_TOP_Y + rowIdx * (NODE_H + ROW_GAP);
      nodePositions.set(tid, {
        task: t,
        depth: depthIdx,
        stageKey: mapTaskStage(t.status),
        inCount: (inEdges.get(tid) || []).length,
        outCount: (outEdges.get(tid) || []).length,
        x,
        y,
        w: NODE_W,
        h: NODE_H,
      });
    });
  });

  const tallestHeight = maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP;
  columns.forEach((col) => {
    if (col.length < maxRows) {
      const colHeight = col.length * NODE_H + Math.max(0, col.length - 1) * ROW_GAP;
      const yShift = Math.round((tallestHeight - colHeight) / 2);
      col.forEach((t) => {
        const pos = nodePositions.get(String(t.task_id));
        if (pos) pos.y += yShift;
      });
    }
  });

  nodePositions.forEach((pos, tid) => {
    const saved = customPositions[tid];
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      pos.x = saved.x;
      pos.y = saved.y;
    }
  });

  const colHeaders: PipelineColHeader[] = columns.map((col, depthIdx) => {
    // A column is named for its role ("Engineer: …") when every task in it shares one.
    const roles = new Set(col.map((t) => /^([A-Z]\w*):/.exec(String(t.title))?.[1] ?? ''));
    const label = (roles.size === 1 && [...roles][0]) || `Step ${depthIdx + 1}`;
    return {
      depthIdx,
      label,
      count: col.length,
      x: WORLD_PAD + depthIdx * (NODE_W + COL_GAP),
      y: HEADER_Y,
      width: NODE_W,
    };
  });

  const nodes = Array.from(nodePositions.values());
  const routedEdges: PipelineEdgeLayout[] = rawEdges
    .map(({ sourceId, targetId }) => {
      const src = nodePositions.get(sourceId);
      const dst = nodePositions.get(targetId);
      if (!src || !dst) return null;

      const d = computeEdgePath(src, dst);
      const key = `${sourceId}->${targetId}`;
      let edgeState: PipelineEdgeState = 'ready';
      if (criticalEdgeKeys.has(key)) {
        edgeState = 'critical';
      } else if (src.stageKey === 'done' && dst.stageKey === 'done') {
        edgeState = 'done';
      } else if (dst.stageKey === 'todo') {
        edgeState = 'todo';
      }

      return { sourceId, targetId, d, edgeState };
    })
    .filter((e): e is PipelineEdgeLayout => e !== null);

  const maxNodeRight = nodes.reduce((acc, n) => Math.max(acc, n.x + n.w), 0);
  const maxNodeBottom = nodes.reduce((acc, n) => Math.max(acc, n.y + n.h), 0);
  const totalWidth = Math.max(
    WORLD_PAD * 2 + columns.length * NODE_W + Math.max(0, columns.length - 1) * COL_GAP,
    maxNodeRight + WORLD_PAD,
  );
  const totalHeight = Math.max(NODES_TOP_Y + tallestHeight + WORLD_PAD, maxNodeBottom + WORLD_PAD);

  return {
    layoutMode: 'dag',
    colHeaders,
    nodes,
    edges: routedEdges,
    unlinkedTasks,
    depthMap,
    bounds: {
      width: Math.max(480, totalWidth),
      height: Math.max(260, totalHeight),
    },
  };
}
