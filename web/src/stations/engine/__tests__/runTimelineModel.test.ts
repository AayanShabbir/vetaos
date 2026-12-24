import { DEMO_SNAPSHOT } from '../../../data/savant';
import { buildTimeline, fmtDuration } from '../pipelines/parts/runTimelineModel';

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
