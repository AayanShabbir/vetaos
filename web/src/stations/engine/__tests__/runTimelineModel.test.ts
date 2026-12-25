import { DEMO_SNAPSHOT } from '../../../data/savant';
import { buildTimeline, fmtDuration } from '../pipelines/parts/runTimelineModel';
import { autopsyOf } from '../pipelines/run/autopsy';
import { FAILED_RUN_CAUSES, failedRunTasks } from '../pipelines/run/failedRunSample';
import { buildRun, criticalPath, eventsUntil, handoverAt, phaseAt, spentAt } from '../pipelines/run/runModel';

const clock = (h: number, m: number, s: number) => h * 3600 + m * 60 + s;

describe('run timeline model', () => {
  const tasks = DEMO_SNAPSHOT.tasks.filter((t) => t.workspace_id === 'demo-ws-observatory');

  it('draws waits from the latest finished dependency to the task start', () => {
    const model = buildTimeline(tasks);
    const byId = new Map(model.rows.map((row) => [String(row.task.task_id), row]));

    // Plan ends 09:18:14; Architect: split the work starts 09:22:11.
    expect(byId.get('demo-t02')?.wait).toEqual({
      from: clock(9, 18, 14),
      to: clock(9, 22, 11),
      seconds: 237,
    });
    // Latest of the two researchers ends 09:42:07; merge starts 09:44:10.
    expect(byId.get('demo-t05')?.wait).toEqual({
      from: clock(9, 42, 7),
      to: clock(9, 44, 10),
      seconds: 123,
    });
    // Engineer: worker core waits 1h 10m from the merge ending.
    expect(byId.get('demo-t06')?.wait?.seconds).toBe(4249);
    expect(fmtDuration(4249)).toBe('1h 10m');
    // First task has no prerequisite, so no wait.
    expect(byId.get('demo-t01')?.wait).toBeNull();
  });

  it('keeps queued or future clocks out of the axis and picks the longest chain', () => {
    const model = buildTimeline(tasks);
    const byId = new Map(model.rows.map((row) => [String(row.task.task_id), row]));

    // Blocked Verifier logs 11:28:16 after the last real end at 11:16:34.
    expect(byId.get('demo-t08')?.start).toBeNull();
    expect(byId.get('demo-t08')?.queued).toBe(true);
    expect(model.maxEnd).toBe(clock(11, 16, 34));
    expect(model.snapshot).toBe(model.maxEnd);

    // t01 -> t02 -> t03 -> t05 -> t06 carries the most elapsed time.
    expect([...model.criticalIds].sort()).toEqual(
      ['demo-t01', 'demo-t02', 'demo-t03', 'demo-t05', 'demo-t06'].sort(),
    );
    expect(byId.get('demo-t04')?.critical).toBe(false);
    expect(byId.get('demo-t07')?.critical).toBe(false);
    expect(byId.get('demo-t08')?.critical).toBe(false);
  });
});

describe('a run at one moment', () => {
  const tasks = DEMO_SNAPSHOT.tasks.filter((t) => t.workspace_id === 'demo-ws-observatory');
  const run = buildRun(tasks);

  it('knows the state and the time spent of a task at any moment', () => {
    expect(phaseAt(run, 'demo-t03', clock(9, 37, 20))).toBe('running');
    expect(phaseAt(run, 'demo-t03', clock(9, 50, 0))).toBe('done');
    // Before its start a task has no time. That is not the same as 0.
    expect(spentAt(run, 'demo-t03', clock(9, 0, 0))).toBeNull();
    expect(spentAt(run, 'demo-t02', clock(9, 23, 11))).toBe(60);
    expect(spentAt(run, 'demo-t06', null)).toBe(860);
  });

  it('moves a handover from the end of one task to the start of the next', () => {
    expect(handoverAt(run, 'demo-t01', 'demo-t02', clock(9, 12, 0)).state).toBe('idle');
    const half = handoverAt(run, 'demo-t01', 'demo-t02', clock(9, 20, 12));
    expect(half.state).toBe('moving');
    if (half.state === 'moving') expect(half.share).toBeCloseTo(0.5, 1);
    expect(handoverAt(run, 'demo-t01', 'demo-t02', clock(9, 22, 11)).state).toBe('delivered');
  });

  it('hides the lines that come later', () => {
    const { shown, later } = eventsUntil(run, clock(9, 18, 14));
    expect(shown.map((event) => event.clock)).toEqual(['09:10:02', '09:18:14']);
    expect(shown.length + later).toBe(run.events.length);
  });

  it('adds up the work and the waits on the critical path', () => {
    const path = criticalPath(run);
    expect(path.ids).toEqual(['demo-t01', 'demo-t02', 'demo-t03', 'demo-t05', 'demo-t06']);
    expect(path.longestWait).toEqual({ taskId: 'demo-t06', seconds: 4249 });
  });

  it('follows a failure back to its first bad event, and says when no cause is recorded', () => {
    const failed = buildRun(failedRunTasks(tasks), FAILED_RUN_CAUSES);
    const found = autopsyOf(failed, 'demo-t06')!;
    expect(found.causeKnown).toBe(true);
    expect(found.chain.map((event) => event.taskId)).toEqual(['demo-t03', 'demo-t05', 'demo-t06', 'demo-t06']);
    expect(found.lastGood?.clock).toBe('07:16:02');
    expect(autopsyOf(failed, 'demo-t01')).toBeNull();

    const silent = autopsyOf(buildRun(failedRunTasks(tasks)), 'demo-t06')!;
    expect(silent.causeKnown).toBe(false);
  });

  it('dates the tasks of the failed run by that run, not by the one after it', () => {
    const failed = failedRunTasks(tasks);
    expect(failed.find((task) => task.task_id === 'demo-t06')?.updated_at).toBe('2026-11-26T07:41:52Z');
    expect(failed.every((task) => task.updated_at < '2026-11-26T07:42')).toBe(true);
  });
});
