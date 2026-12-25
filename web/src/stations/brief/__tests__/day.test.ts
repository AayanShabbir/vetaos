import { describe, expect, it } from 'vitest';
import { blockTag, blockWords, dayAt, dayWords, tally, threads, type DayItem } from '../day';
import { SAMPLE_DAY } from '../sampleDay';

const item = (plan: DayItem['plan'], real: DayItem['real'], id = 'x'): DayItem => ({
  id,
  side: 'you',
  title: 'Study',
  plan,
  real,
  place: { path: '/life' },
});
const one = (plan: DayItem['plan'], real: DayItem['real'], now = 24) =>
  dayAt([item(plan, real)], now)[0]!;

describe('dayAt', () => {
  it.each([
    ['on time', [9, 10], [9.1, 10.1]],
    ['late', [9, 10], [9.5, 10.5]],
    ['late', [9, 10], [9, 11]],
    ['cut short', [9, 11], [9, 10]],
    ['not done', [9, 10], null],
    ['not planned', null, [9, 10]],
  ] as const)('judges %s', (outcome, plan, real) => {
    expect(one(plan, real).outcome).toBe(outcome);
  });

  it('never shows what lies ahead as happened', () => {
    for (const now of [6, 8.2, 12, 17, 21.5]) {
      for (const block of dayAt(SAMPLE_DAY, now)) {
        if (block.real) expect(block.real[1]).toBeLessThanOrEqual(now);
        if (block.outcome === 'ahead') expect(block.real).toBeNull();
      }
    }
    expect(one([9, 10], [9, 10], 9.5)).toMatchObject({ outcome: 'runs', real: [9, 9.5] });
    expect(dayAt([item(null, [9, 10])], 8)).toEqual([]);
  });
});

describe('threads', () => {
  it('stand upright on time and lean when late', () => {
    expect(
      threads(one([9, 10], [9, 10]), 24).every(({ from, to, reach }) => from === to && reach === 1),
    ).toBe(true);
    expect(threads(one([9, 10], [10, 11]), 24).every(({ from, to }) => to > from)).toBe(true);
  });

  it('do not arrive when nothing happened', () => {
    expect(threads(one([9, 10], null), 24).every(({ reach }) => reach < 1)).toBe(true);
    expect(threads(one([9, 10], null, 8), 8).every(({ reach }) => reach < 1)).toBe(true);
    const cut = threads(one([9, 11], [9, 10]), 24);
    expect(cut.filter(({ reach }) => reach === 1)).toHaveLength(13);
    expect(cut.filter(({ reach }) => reach < 1)).toHaveLength(12);
  });
});

it('gives each way of not arriving a length of its own', () => {
  const least = (plan: DayItem['plan'], real: DayItem['real'], now: number) =>
    Math.min(...threads(one(plan, real, now), now).map(({ reach }) => reach));
  const lengths = [
    least([9, 10], null, 8),
    least([9, 10], null, 24),
    least([9, 11], [9, 10], 24),
    least([9, 11], [9, 11], 10),
  ];
  expect(new Set(lengths).size).toBe(4);
  expect(Math.max(...lengths)).toBeLessThan(1);
});

describe('the words', () => {
  it('say the plan, the fact and the difference', () => {
    const late = one([16, 17.5], [16.8, 18.6]);
    expect(blockWords(late)).toBe('planned 16:00 to 17:30, happened 16:48 to 18:36, 48 min late');
    expect(blockTag(late)).toBe('+48 min');
    expect(blockTag(one([9, 10], [9, 11]))).toBe('+60 min');
    expect([blockTag(late, 5), blockTag(late, 2)]).toEqual(['+48', null]);
    expect(blockTag(one([9, 11], [9, 10]), 4)).toBe('cut');
  });

  it('count each block once', () => {
    const blocks = dayAt(SAMPLE_DAY, 21.5);
    expect(Object.values(tally(blocks)).reduce((a, b) => a + b, 0)).toBe(blocks.length);
  });

  it('look ahead in the morning and back at night', () => {
    expect(dayWords(dayAt(SAMPLE_DAY, 7.7))).toMatch(/lie ahead\. TIDE-101 is next, at 08:30\.$/);
    expect(dayWords(dayAt(SAMPLE_DAY, 21.5))).toMatch(/^6 of 13 plans went on time\./);
    expect(dayWords([])).toBe('No plan is recorded for today.');
  });
});
