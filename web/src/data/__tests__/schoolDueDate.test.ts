import { execFileSync } from 'node:child_process';
import { schoolDueDate, type SchoolDueItem } from '../school';

function item(patch: Partial<SchoolDueItem>): SchoolDueItem {
  return { id: 'x', course: 'CHEM-107', text: 'Task', meta: 'CHEM-107', done: false, ...patch };
}

function inTimezone(tz: string, dueDate: string, iso: string) {
  const source = `import { schoolDueDate } from './src/data/school.ts'; const d = schoolDueDate(${JSON.stringify({ id: 'x', course: 'CHEM-107', text: 'Task', meta: 'CHEM-107', done: false, dueDate })}, new Date(${JSON.stringify(iso)})); console.log(d ? [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()].join('-') : 'null');`;
  return execFileSync(process.execPath, ['--import', 'tsx', '-e', source], {
    cwd: process.cwd(),
    env: { ...process.env, TZ: tz },
    encoding: 'utf8',
  }).trim();
}

describe('schoolDueDate date-only and timestamp semantics', () => {
  it('parses YYYY-MM-DD as the same local calendar day in every time zone', () => {
    expect(inTimezone('America/New_York', '2026-12-04', '2026-12-01T15:00:00')).toBe('2026-12-4-0');
    expect(inTimezone('UTC', '2026-12-04', '2026-12-01T15:00:00')).toBe('2026-12-4-0');
    expect(inTimezone('Asia/Tokyo', '2026-12-04', '2026-12-01T15:00:00')).toBe('2026-12-4-0');
  });

  it('keeps timestamp strings as instants resolved to the local calendar day', () => {
    expect(inTimezone('America/New_York', '2026-12-04T23:30:00-05:00', '2026-12-01T15:00:00')).toBe('2026-12-4-0');
    expect(inTimezone('UTC', '2026-12-04T23:30:00-05:00', '2026-12-01T15:00:00')).toBe('2026-12-5-0');
  });

  it('rejects an impossible date-only string instead of rolling it forward', () => {
    expect(schoolDueDate(item({ dueDate: '2026-02-31' }), new Date(2026, 11, 1))).toBeNull();
  });

  it('still resolves dueOffset and invalid timestamps as before', () => {
    const now = new Date(2026, 11, 1, 15);
    const offset = schoolDueDate(item({ dueOffset: 2 }), now);
    expect([offset?.getFullYear(), offset?.getMonth(), offset?.getDate()]).toEqual([2026, 11, 3]);
    expect(schoolDueDate(item({ dueDate: 'not-a-date' }), now)).toBeNull();
    expect(schoolDueDate(item({}), now)).toBeNull();
  });
});
