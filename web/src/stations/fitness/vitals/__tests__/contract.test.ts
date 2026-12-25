import { describe, expect, it } from 'vitest';
import { LIVE_FOR_MS, SIGNAL_IDS, isBare, parseVitals, sourceNow, type Vitals } from '../contract';
import { sampleBroken, sampleFewNights, sampleStale, sampleVitals } from '../sample';
import importer from './importer.json';

type Loose = Record<string, unknown>;

function read(input: unknown): Vitals {
  const parsed = parseVitals(input);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.vitals;
}

const signal = (over: Loose = {}): Loose => ({
  id: 'resting_hr',
  unit: 'bpm',
  latest: { value: 60, day: '2026-03-10' },
  baseline: { median: 55, low: 52, high: 58, days: 40 },
  state: 'above',
  trend_28d: 1.5,
  series: [{ day: '2026-03-10', value: 60 }],
  why: 'Above.',
  ...over,
});

const file = (over: Loose = {}): Loose => ({
  version: 1,
  generated_at: '2026-03-10T08:00:00Z',
  range: { from: '2026-01-01', to: '2026-03-10' },
  source: { state: 'live', as_of: '2026-03-10T07:00:00Z' },
  signals: [signal()],
  readiness: { score: null, parts: [], missing: [] },
  workouts: [],
  notes: [],
  ...over,
});

const first = (over: Loose) => read(file({ signals: [signal(over)] })).signals[0]!;

describe('parseVitals', () => {
  it('reads the samples without a single problem', () => {
    expect(read(sampleVitals()).problems).toEqual([]);
    expect(read(sampleFewNights()).problems).toEqual([]);
    expect(read(sampleStale()).problems).toEqual([]);
  });

  // Written by rust/veta-health from a made-up export: a year, a week, one that is 9 days old, and none.
  it('reads what the importer really writes without a single problem', () => {
    const full = read(importer.full);
    expect(full.problems).toEqual([]);
    expect(full.readiness.score).toBe(importer.full.readiness.score);
    expect(full.signals.filter((s) => s.baseline).length).toBeGreaterThan(6);
    expect(read(importer.few)).toMatchObject({ problems: [], readiness: { score: null, readable: true } });
    expect(read(importer.old)).toMatchObject({ problems: [], source: { state: 'stale' } });
    expect(read(importer.none).problems).toEqual([]);
    expect(isBare(read(importer.none))).toBe(true);
  });

  it('cuts a usual range at what can exist, and keeps the range', () => {
    const one = (over: Loose) => read(file({ signals: [signal(over)] })).signals.find((s) => s.id === over.id)!;
    const exercise = one({
      id: 'exercise_minutes',
      unit: 'min',
      baseline: { median: 9, low: -19, high: 38, days: 28 },
      state: 'above',
    });
    expect(exercise).toMatchObject({ baseline: { median: 9, low: 0, high: 38 }, state: 'above' });
    const oxygen = one({ id: 'spo2', unit: '%', baseline: { median: 98, low: 96, high: 101, days: 28 } });
    expect(oxygen.baseline).toMatchObject({ low: 96, high: 100 });
  });

  it('refuses a file it cannot place, with a reason', () => {
    for (const input of [undefined, null, 7, 'x', [], {}, file({ version: 2 }), file({ version: '1' })]) {
      expect(parseVitals(input).ok).toBe(false);
    }
    for (const range of [null, {}, { from: '2026-02-30', to: '2026-03-10' }, { from: '2026-04-01', to: '2026-03-10' }]) {
      expect(parseVitals(file({ range })).ok).toBe(false);
    }
    expect(parseVitals(file({ generated_at: 'today' })).ok).toBe(false);
  });

  it('survives any wrong shape in any block', () => {
    const junk = [undefined, null, 0, 'x', true, [], [null], [1], [{}], {}, { a: 1 }];
    for (const block of ['source', 'signals', 'readiness', 'workouts', 'notes']) {
      for (const value of junk) expect(read(file({ [block]: value })).signals).toHaveLength(SIGNAL_IDS.length);
    }
    for (const field of Object.keys(signal())) {
      for (const value of junk) expect(read(file({ signals: [signal({ [field]: value })] })).signals).toHaveLength(11);
    }
  });

  it('lists every signal, and one that is not in the file is unknown, not 0', () => {
    const steps = read(file()).signals.find((s) => s.id === 'steps')!;
    expect(steps).toMatchObject({ latest: null, baseline: null, state: 'unknown', trend: null, series: [] });
  });

  it('refuses numbers in another unit', () => {
    expect(first({ unit: 'Hz' })).toMatchObject({ latest: null, state: 'unknown', series: [] });
  });

  it('drops a wrong last value and does not repeat a sentence about it', () => {
    const got = first({ latest: { value: '60', day: '2026-03-10' } });
    expect(got).toMatchObject({ latest: null, state: 'unknown', why: 'The last value could not be read.' });
    expect(got.series).toHaveLength(1);
  });

  it('has no "usual" without a usual range', () => {
    expect(first({ baseline: null, state: 'usual' }).state).toBe('unknown');
    expect(first({ baseline: { median: 50, low: 55, high: 58, days: 9 } })).toMatchObject({ baseline: null, state: 'unknown' });
  });

  it('keeps the good days of a series, in order, and counts the bad ones', () => {
    const vitals = read(
      file({
        signals: [
          signal({
            series: [
              { day: '2026-03-02', value: 56 },
              { day: '2026-03-01', value: 55 },
              { day: '2026-03-02', value: 99 },
              { day: '2026-02-31', value: 55 },
              { day: '2099-01-01', value: 55 },
              { day: '2026-03-03', value: null },
              { day: '2026-03-04', value: -5 },
              'x',
            ],
          }),
        ],
      }),
    );
    expect(vitals.signals[0]!.series).toEqual([
      { day: '2026-03-01', value: 55 },
      { day: '2026-03-02', value: 56 },
    ]);
    expect(vitals.problems).toContain('Resting heart rate: 6 days could not be read.');
  });

  it('tells no score from a wrong score', () => {
    expect(read(file()).readiness).toMatchObject({ score: null, readable: true });
    for (const score of [101, -1, '80', undefined]) {
      expect(read(file({ readiness: { score, parts: [], missing: [] } })).readiness).toMatchObject({
        score: null,
        readable: false,
      });
    }
    expect(read(file({ readiness: { score: 0, parts: [], missing: [] } })).readiness.score).toBe(0);
  });

  it('tells no workouts from unreadable workouts', () => {
    expect(read(file()).workouts).toEqual([]);
    expect(read(file({ workouts: {} })).workouts).toBeNull();
    const workouts = [{ day: '2026-03-01', kind: 'Running', minutes: 30, kcal: null, avg_hr: null }, { day: '2026-03-02' }];
    const vitals = read(file({ workouts }));
    expect(vitals.workouts).toEqual([{ day: '2026-03-01', kind: 'Running', minutes: 30, kcal: null, avgHr: null }]);
    expect(vitals.problems).toEqual(['1 workout could not be read.']);
  });

  it('reads the good half of a broken file', () => {
    const vitals = read(sampleBroken());
    expect(vitals.source.state).toBe('unknown');
    expect(vitals.signals.find((s) => s.id === 'hrv_sdnn')!.state).toBe('unknown');
    expect(vitals.signals.find((s) => s.id === 'resting_hr')!.state).toBe('above');
  });

  it('knows a file with nothing in it', () => {
    expect(isBare(read(file({ signals: [] })))).toBe(true);
    expect(isBare(read(file()))).toBe(false);
  });
});

describe('sourceNow', () => {
  const asOf = '2026-03-10T07:00:00Z';
  const live = { state: 'live', asOf, reason: null } as const;
  it('calls a live file stale after two days, and unknown without a time', () => {
    expect(sourceNow(live, Date.parse(asOf) + LIVE_FOR_MS).state).toBe('live');
    expect(sourceNow(live, Date.parse(asOf) + 5 * 86_400_000)).toMatchObject({
      state: 'stale',
      reason: 'The last reading is 5 days old.',
    });
    expect(sourceNow({ ...live, asOf: null }, 0).state).toBe('unknown');
    expect(sourceNow({ ...live, state: 'sample' }, Date.now()).state).toBe('sample');
  });
});
