import { act, renderHook, waitFor } from '@testing-library/react';
import type { RegionId, Source } from '../../body/bodyTypes';
import { SAMPLE_AT, SAMPLE_LOG } from '../../stations/fitness/fit/sampleLog';
import { overviewBody, toFitLog, toText, unknownOverview } from '../adapters';
import type { RustMaths } from '../client';
import first from '../firstAnswer.json';
import type { FitLog, FitSet } from '../types';
import { makeUseBody, nameOf } from '../useBody';
import { localClient, LocalWorker, valueOf } from './local';

const SAMPLE: Source = { state: 'sample', asOf: SAMPLE_AT };
const AT = '2026-12-24T12:00:00.000Z';
const LIVE: Source = { state: 'live', asOf: AT };
const STORE = 'test.answer';
const hoursAfter = (hours: number) => new Date(Date.parse(AT) + hours * 3_600_000).toISOString();
const squat = (hours: number, part: Partial<FitSet> = {}): FitSet => ({
  exercise: 'back_squat',
  weight_g: 100_000,
  reps: 10,
  effort: 7,
  time: hoursAfter(-hours),
  ...part,
});
const MINE: FitLog = {
  sets: [squat(30 * 24), squat(10 * 24), squat(24)],
  body_weight_g: null,
  injuries: {},
};
const MORE: FitLog = { ...MINE, sets: [...MINE.sets, squat(1)] };

const NO_PLAN: FitSet[] = [];

type Ask = RustMaths['bodyOverview'];
const { client } = localClient();

/** The hook with the real module, and what it asked. */
function open(ask: Ask = client.bodyOverview) {
  const asked = vi.fn<Ask>(ask);
  return { useBody: makeUseBody(asked), asked };
}

beforeEach(() => localStorage.clear());

it('the first answer in the build is what the module says about the sample', async () => {
  const overview = await valueOf(client.bodyOverview(SAMPLE_LOG, SAMPLE_AT, 'quads'));
  const answer = {
    log: nameOf(toText(toFitLog(SAMPLE_LOG))),
    region: 'quads',
    plan: [],
    planText: '[]',
    at: SAMPLE_AT,
    overview,
  };
  // After a change of the sample or of rust/veta-fit: npx vitest run src/wasm -u
  await expect(`${JSON.stringify(answer)}\n`).toMatchFileSnapshot('../firstAnswer.json');
  expect(first).toEqual(answer);
});

describe('the first paint', () => {
  it('has the numbers of the sample and asks nobody', () => {
    const { useBody, asked } = open();
    const { result } = renderHook(() => useBody(SAMPLE_LOG, SAMPLE_AT, SAMPLE));
    expect(result.current.overview?.day.regions.quads.recovery).toEqual(expect.any(Number));
    expect(result.current).toMatchObject({ at: SAMPLE_AT, region: 'quads', source: SAMPLE });
    expect(asked).not.toHaveBeenCalled();
  });

  it('of an own log is unknown on the first visit only, and says how old its numbers are on the next', async () => {
    const one = open();
    const visit = renderHook(() => one.useBody(MINE, AT, LIVE, 'quads', NO_PLAN, STORE));
    expect(visit.result.current).toMatchObject({ overview: null, source: { state: 'unknown' } });
    await waitFor(() => expect(visit.result.current.overview).not.toBeNull());
    const { recovery } = visit.result.current.overview!.day.regions.quads;
    expect(visit.result.current.source).toEqual(LIVE);

    const two = open();
    const later = renderHook(() => two.useBody(MINE, hoursAfter(20), LIVE, 'quads', NO_PLAN, STORE));
    expect(later.result.current.overview!.day.regions.quads.recovery).toBe(recovery);
    expect(later.result.current).toMatchObject({ at: AT, source: { state: 'stale', asOf: AT } });
    await waitFor(() => expect(later.result.current.at).toBe(hoursAfter(20)));
    expect(later.result.current.source).toEqual(LIVE);
    expect(later.result.current.overview!.day.regions.quads.recovery).toBeGreaterThan(recovery!);
  });

  it('never shows the numbers of another log that was saved', async () => {
    const one = open();
    const visit = renderHook(() => one.useBody(MINE, AT, LIVE, 'quads', NO_PLAN, STORE));
    await waitFor(() => expect(visit.result.current.overview).not.toBeNull());
    const two = open();
    expect(renderHook(() => two.useBody(MORE, AT, LIVE, 'quads', NO_PLAN, STORE)).result.current.overview).toBeNull();
    localStorage.setItem(STORE, '{"log":');
    const three = open();
    expect(renderHook(() => three.useBody(MINE, AT, LIVE, 'quads', NO_PLAN, STORE)).result.current.overview).toBeNull();
  });

  it('keeps nothing in the browser without a name for it, and nothing of sets that are gone', async () => {
    const one = open();
    const silent = renderHook(() => one.useBody(MINE, AT, LIVE));
    await waitFor(() => expect(silent.result.current.overview).not.toBeNull());
    expect(localStorage).toHaveLength(0);

    const two = open();
    const { result, rerender } = renderHook(
      ({ log, source }: { log: FitLog; source: Source }) =>
        two.useBody(log, AT, source, 'quads', NO_PLAN, STORE),
      { initialProps: { log: MINE, source: LIVE } },
    );
    await waitFor(() => expect(result.current.overview).not.toBeNull());
    expect(localStorage.getItem(STORE)).not.toBeNull();
    const none: Source = { state: 'unknown', asOf: null, reason: 'No sets typed in yet.' };
    rerender({ log: { ...MINE, sets: [] }, source: none });
    await waitFor(() => expect(result.current.log.sets).toHaveLength(0));
    expect(localStorage).toHaveLength(0);
  });
});

it('leaves the reason of an empty log as it is', () => {
  const none: Source = { state: 'unknown', asOf: null, reason: 'No sets typed in yet.' };
  const { useBody } = open(async () => ({ state: 'unavailable', reason: 'no module' }));
  const { result } = renderHook(() => useBody({ ...MINE, sets: [] }, AT, none));
  expect(result.current).toMatchObject({ overview: null, source: none });
});

it('keeps all that is drawn together while another log, region or plan is on its way', async () => {
  const { useBody } = open();
  const PLAN = [squat(0)];
  const { result, rerender } = renderHook(
    ({
      log,
      source,
      at,
      region,
      plan,
    }: {
      log: FitLog;
      source: Source;
      at: string;
      region: RegionId;
      plan?: FitSet[];
    }) => useBody(log, at, source, region, plan),
    { initialProps: { log: SAMPLE_LOG, source: SAMPLE, at: SAMPLE_AT, region: 'quads' } },
  );
  const sample = result.current;
  rerender({ log: MINE, source: LIVE, at: AT, region: 'quads' });
  // Not the numbers of the sample under the word LIVE.
  expect(result.current).toBe(sample);
  await waitFor(() => expect(result.current.log).toBe(MINE));
  expect(result.current).toMatchObject({ source: LIVE, at: AT });

  rerender({ log: MINE, source: LIVE, at: AT, region: 'calves' });
  expect(result.current.region).toBe('quads');
  expect(result.current.overview!.detail.region).toBe('quads');
  await waitFor(() => expect(result.current.region).toBe('calves'));
  expect(result.current.overview!.detail.region).toBe('calves');

  rerender({ log: MINE, source: LIVE, at: AT, region: 'calves', plan: PLAN });
  expect(result.current.plan).toEqual([]);
  await waitFor(() => expect(result.current.plan).toBe(PLAN));
  expect(result.current.overview!.preview!.regions.quads.added).toBeCloseTo(450, 6);
  // A question that was asked before is answered at once.
  rerender({ log: MINE, source: LIVE, at: AT, region: 'quads' });
  expect(result.current).toMatchObject({ region: 'quads', plan: [] });
  expect(result.current.overview!.preview).toBeNull();
});

it('an answer that comes too late does not take the place of a newer one', async () => {
  const late: Array<() => void> = [];
  const { useBody } = open(async (...input) => {
    const answer = await client.bodyOverview(...input);
    await new Promise<void>((resolve) => late.push(resolve));
    return answer;
  });
  const { result, rerender } = renderHook(({ log }) => useBody(log, AT, LIVE), {
    initialProps: { log: MINE },
  });
  await waitFor(() => expect(late).toHaveLength(1));
  rerender({ log: MORE });
  await waitFor(() => expect(late).toHaveLength(2));
  await act(async () => late[1]!());
  expect(result.current.log).toBe(MORE);
  await act(async () => late[0]!());
  expect(result.current.log).toBe(MORE);
});

it('without a module an own log is unknown, and numbers that were there are old', async () => {
  let broken = true;
  const reason = 'The module could not be loaded: HTTP 404.';
  const { useBody, asked } = open(async (...input) =>
    broken ? { state: 'unavailable', reason } : client.bodyOverview(...input),
  );
  const { result, rerender } = renderHook(({ at, log }) => useBody(log, at, LIVE), {
    initialProps: { at: AT, log: SAMPLE_LOG },
  });
  rerender({ at: AT, log: MINE });
  await waitFor(() => expect(result.current.source.reason).toBe(reason));
  expect(result.current).toMatchObject({
    overview: null,
    log: MINE,
    source: { state: 'unknown', asOf: null },
  });

  // It is tried again with the next minute.
  broken = false;
  rerender({ at: hoursAfter(1), log: MINE });
  await waitFor(() => expect(result.current.source).toEqual(LIVE));
  broken = true;
  rerender({ at: hoursAfter(1.02), log: MINE });
  await waitFor(() => expect(result.current.source.state).toBe('stale'));
  expect(result.current).toMatchObject({
    at: hoursAfter(1),
    source: { asOf: hoursAfter(1), reason },
  });
  expect(result.current.overview).not.toBeNull();
  expect(asked.mock.calls.length).toBeLessThan(6);
});

it('does not go round in circles when the caller makes a new log each time', async () => {
  const { useBody, asked } = open();
  const { result } = renderHook(() => useBody({ ...MINE }, AT, LIVE));
  await waitFor(() => expect(result.current.overview).not.toBeNull());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  expect(asked.mock.calls.length).toBeLessThanOrEqual(2);
});

it('has the shape of an answer while there is none, with no number in it', async () => {
  const EMPTY: FitLog = { sets: [], body_weight_g: null, injuries: {} };
  const empty = await valueOf(client.bodyOverview(EMPTY, AT, 'lats'));
  const none = unknownOverview(AT, 'lats');
  const shape = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(shape)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort()
              .map(([key, item]) => [key, shape(item)]),
          )
        : null;
  expect(shape(none)).toEqual(shape(empty));
  const numbers = JSON.stringify({
    ...none,
    detail: { ...none.detail, curve: none.detail.curve.recovery },
  }).match(/":-?\d/g);
  expect(numbers).toBeNull();
  expect(none.weeks.map((week) => Date.parse(week.to))).toEqual(
    empty.weeks.map((week) => Date.parse(week.to)),
  );
  expect(Date.parse(none.detail.days[0]!.to)).toBe(Date.parse(empty.detail.days[0]!.to));
});

it('gives the hologram the usual strain, and a sample its own ages', async () => {
  const overview = await valueOf(client.bodyOverview(SAMPLE_LOG, SAMPLE_AT, 'quads'));
  const now = Date.parse('2027-03-04T05:06:07.000Z');
  const body = overviewBody(overview, SAMPLE_LOG, SAMPLE, now);
  const trained = Date.parse(overview.day.regions.quads.last_trained!);
  expect(now - Date.parse(body.regions.quads.lastTrained!)).toBe(Date.parse(SAMPLE_AT) - trained);
  expect(body.overall.usual).toEqual(overview.usual_strain);
  expect(body.overall.usual![0]).toBeLessThanOrEqual(body.overall.usual![1]);
  const live = overviewBody(overview, SAMPLE_LOG, LIVE, now);
  expect(Date.parse(live.regions.quads.lastTrained!)).toBe(trained);
});

it('the hook of the app works with a stand-in for the worker', async () => {
  vi.stubGlobal('Worker', LocalWorker);
  const { useBody } = await import('..');
  const { result } = renderHook(() => useBody(MINE, AT, LIVE));
  await waitFor(() => expect(result.current.source).toEqual(LIVE));
  vi.unstubAllGlobals();
});
