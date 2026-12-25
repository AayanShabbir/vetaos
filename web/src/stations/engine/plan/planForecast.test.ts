import { describe, expect, it } from 'vitest';
import { PLAN_SAMPLE } from '../../../data/enginePlan';
import { blockChain, doneBy, forecastPlan, hoursText, quantile, waitsForOwner, type KnownForecast } from './planForecast';
import { PAST_RUNS_SAMPLE } from './planRuns';

const step = (id: string, dependsOn: string[] = [], status = 'waiting') => ({ id, dependsOn, status });
const known = (forecast: ReturnType<typeof forecastPlan>) => {
  expect(forecast.state).toBe('known');
  return forecast as KnownForecast;
};

describe('plan forecast', () => {
  it('adds what is in a row and takes the longest of what runs side by side', () => {
    const plan = [step('a', [], 'ready'), step('b', ['a']), step('c', ['a']), step('d', ['b', 'c'])];
    const forecast = known(forecastPlan(plan, { a: [1], b: [2], c: [5], d: [1] }));
    expect(forecast.finish).toEqual({ early: 7, middle: 7, late: 7, last: 7 });
    expect(forecast.path).toEqual(['a', 'c', 'd']);
    expect(forecast.pathShare).toBe(1);
    const b = forecast.steps.find((item) => item.id === 'b')!;
    expect([b.start, b.end, b.spare, b.critical]).toEqual([1, 3, 3, 0]);
  });

  it('does not count what is done, and starts at zero', () => {
    const forecast = known(forecastPlan([step('a', [], 'complete'), step('b', ['a'], 'ready')], { b: [3] }));
    expect(forecast.steps.map((item) => item.id)).toEqual(['b']);
    expect(forecast.steps[0]!.start).toBe(0);
    expect(forecast.finish.middle).toBe(3);
  });

  it('gives a range that stays inside what the past runs allow, the same on every visit', () => {
    const first = known(forecastPlan(PLAN_SAMPLE.tasks, PAST_RUNS_SAMPLE));
    const { early, middle, late, last } = first.finish;
    const ends = (pick: (runs: readonly number[]) => number) =>
      pick(PAST_RUNS_SAMPLE['P-05']!) +
      Math.max(pick(PAST_RUNS_SAMPLE['P-06']!), pick(PAST_RUNS_SAMPLE['P-07']!)) +
      pick(PAST_RUNS_SAMPLE['P-08']!);
    expect(early).toBeGreaterThanOrEqual(ends((runs) => Math.min(...runs)) - 1e-9);
    expect(early).toBeLessThan(middle);
    expect(middle).toBeLessThan(late);
    expect(last).toBeLessThanOrEqual(ends((runs) => Math.max(...runs)) + 1e-9);
    expect(first.path).toEqual(['P-05', 'P-06', 'P-08']);
    expect(doneBy(first.draws, middle)).toBeGreaterThanOrEqual(0.5);
    expect(doneBy(first.draws, 0)).toBe(0);
    expect(doneBy(first.draws, last)).toBe(1);
    expect(known(forecastPlan(PLAN_SAMPLE.tasks, PAST_RUNS_SAMPLE)).finish).toEqual(first.finish);
  });

  it('says not known with the reason, never zero', () => {
    expect(forecastPlan([step('a', [], 'ready')], {})).toEqual({
      state: 'unknown',
      reason: 'No past runs to measure a by.',
    });
    expect(forecastPlan([step('a', ['x'])], { a: [1] })).toMatchObject({ state: 'unknown' });
    expect(forecastPlan([], {})).toMatchObject({ state: 'unknown' });
    expect(forecastPlan([step('a', [], 'complete')], {})).toEqual({ state: 'done' });
  });

  it('says a plan cannot finish when two steps wait for each other', () => {
    const plan = [step('a', [], 'ready'), step('b', ['a', 'c']), step('c', ['b'])];
    expect(forecastPlan(plan, { a: [1], b: [1], c: [1] })).toEqual({ state: 'stuck', ids: ['b', 'c'] });
    expect(blockChain(plan, null).at(-1)).toEqual({ ids: ['b', 'c'], waitsFor: [], loop: true });
  });

  it('keeps a step that only waits for a loop out of the loop', () => {
    const plan = [step('a', [], 'ready'), step('b', ['a', 'c']), step('c', ['b']), step('d', ['b'])];
    expect(forecastPlan(plan, {})).toEqual({ state: 'stuck', ids: ['b', 'c'] });
    expect(blockChain(plan, null)).toEqual([
      { ids: ['a'], waitsFor: [] },
      { ids: ['b', 'c'], waitsFor: [], loop: true },
      { ids: ['d'], waitsFor: ['b'] },
    ]);
  });

  it('says a loop cannot finish, also when something is missing from the plan', () => {
    const plan = [step('a', ['gone'], 'ready'), step('b', ['c']), step('c', ['b'])];
    expect(forecastPlan(plan, {})).toEqual({ state: 'stuck', ids: ['b', 'c'] });
  });

  it('waits for the owner only when everything before a ready step is there and done', () => {
    const plan = [step('a', [], 'complete'), step('b', [], 'waiting')];
    const waits = (dependsOn: string[], status = 'ready') => waitsForOwner(step('x', dependsOn, status), plan);
    expect([waits([]), waits(['a']), waits(['b']), waits(['gone']), waits(['a', 'gone']), waits(['a'], 'waiting')]).toEqual(
      [true, true, false, false, false, false],
    );
  });

  it('tells two loops apart, and knows a step that waits for itself', () => {
    const plan = [step('a', ['b']), step('b', ['a']), step('c', ['b', 'd']), step('d', ['c']), step('e', ['e'])];
    expect(forecastPlan(plan, {})).toEqual({ state: 'stuck', ids: ['a', 'b', 'c', 'd', 'e'] });
    expect(blockChain(plan, null).map((level) => level.ids)).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(blockChain(plan, null).every((level) => level.loop)).toBe(true);
  });

  it('follows what blocks a step back to its root', () => {
    expect(blockChain(PLAN_SAMPLE.tasks, 'P-08')).toEqual([
      { ids: ['P-05'], waitsFor: [] },
      { ids: ['P-06', 'P-07'], waitsFor: ['P-05'] },
      { ids: ['P-08'], waitsFor: ['P-06', 'P-07'] },
    ]);
    expect(blockChain(PLAN_SAMPLE.tasks, 'P-07').flatMap((level) => level.ids)).toEqual(['P-05', 'P-07']);
    expect(blockChain(PLAN_SAMPLE.tasks, 'P-01')).toEqual([]);
  });

  it('writes hours the way people say them', () => {
    expect([hoursText(0.5), hoursText(1), hoursText(4.1), hoursText(1.99)]).toEqual([
      '30 min',
      '1 h',
      '4 h 05 min',
      '2 h',
    ]);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
});
