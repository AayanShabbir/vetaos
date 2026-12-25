import type { SavantTask } from '../../../../data/savant';
import { eventId, type Causes } from './runModel';

/**
 * Sample data. The stores of this screen hold no failed run, so the autopsy has this made-up one to
 * work on. It uses the same eight tasks as the sample workspace and always shows as SAMPLE.
 */
export const FAILED_RUN = {
  id: 'sample-failed-0704',
  workspaceId: 'demo-ws-observatory',
  workspace: 'Harness Orchestration',
  time: '07:04',
  duration: '37m',
  cause: 'Engineer: worker core ran out of memory twice',
} as const;

/** The day of the sample snapshot. */
const DAY = '2026-11-26';

type Part = Pick<SavantTask, 'status' | 'gateState' | 'elapsed' | 'stepLog'>;

const PARTS: Record<string, Part> = {
  'demo-t01': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '06m 21s',
    stepLog: ['07:04:10 [plan] Goal, scope and checks written', '07:10:31 [done] Plan approved'],
  },
  'demo-t02': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '04m 42s',
    stepLog: [
      '07:11:20 [design] Two research questions cut',
      '07:16:02 [done] Briefs sent to both researchers',
    ],
  },
  'demo-t03': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '07m 50s',
    stepLog: [
      '07:16:40 [research] Compared three layout libraries',
      '07:21:15 [warn] Size limit of the graph not found, left open',
      '07:24:30 [done] Findings filed',
    ],
  },
  'demo-t04': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '07m 14s',
    stepLog: [
      '07:16:44 [research] Read earlier design notes',
      '07:23:58 [done] Two constraints found',
    ],
  },
  'demo-t05': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '05m 35s',
    stepLog: [
      '07:25:10 [design] Merged both reports',
      '07:27:02 [warn] Build brief written without a size limit',
      '07:30:45 [done] Build briefs ready',
    ],
  },
  'demo-t06': {
    status: 'failed',
    gateState: 'UNVERIFIED',
    elapsed: '10m 32s',
    stepLog: [
      '07:31:20 [build] Topological sort in place',
      '07:35:48 [warn] Sort ran out of memory at 5,000 nodes',
      '07:36:30 [retry] Second try with the same brief',
      '07:41:52 [fail] Out of memory again, stopped after 2 tries',
    ],
  },
  'demo-t07': {
    status: 'done',
    gateState: 'VERIFIED',
    elapsed: '06m 46s',
    stepLog: ['07:31:24 [build] Dock and control bar aligned', '07:38:10 [done] Gate check passed'],
  },
  'demo-t08': {
    status: 'blocked',
    gateState: 'BLOCKED',
    elapsed: '00m 00s',
    stepLog: ['07:41:52 [blocked] Never started, worker core failed'],
  },
};

const link = (task: string, clock: string) => eventId(task, clock);

/** Each event, and the event that led to it. */
export const FAILED_RUN_CAUSES: Causes = {
  [link('demo-t05', '07:27:02')]: link('demo-t03', '07:21:15'),
  [link('demo-t06', '07:35:48')]: link('demo-t05', '07:27:02'),
  [link('demo-t06', '07:41:52')]: link('demo-t06', '07:35:48'),
};

/** What the next try has to know, and this one did not. */
export const FAILED_RUN_LESSON = 'The graph has to hold 5,000 nodes within the memory limit';

/** The workspace's own tasks with what this run recorded for them. */
export function failedRunTasks(tasks: readonly SavantTask[]): SavantTask[] {
  return tasks.flatMap((task) => {
    const part = PARTS[String(task.task_id)];
    if (!part) return [];
    // The record of a run was last touched when that run wrote its last line.
    const last = part.stepLog.at(-1)?.slice(0, 8);
    return [{ ...task, ...part, updated_at: last ? `${DAY}T${last}Z` : '' }];
  });
}
