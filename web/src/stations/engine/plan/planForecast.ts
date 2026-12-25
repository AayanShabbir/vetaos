/** When a plan finishes and what is in the way, worked out from its steps and the times of past runs. */
import type { PastRuns } from './planRuns';

export interface PlanStep {
  id: string;
  status: string;
  dependsOn: readonly string[];
}

export interface StepForecast {
  id: string;
  /** Hours after the start: the middle draw, and the end that 9 of 10 draws stay under. */
  start: number;
  end: number;
  late: number;
  /** Share of the draws in which this step decided the finish. */
  critical: number;
  /** Hours between the end of this step and the first thing that waits for it, in the middle draws. */
  spare: number;
  runs: readonly number[];
}

export interface KnownForecast {
  state: 'known';
  /** In the order they are drawn: what comes first on top, the critical step of a group last. */
  steps: readonly StepForecast[];
  /** The path that decided the finish most often, and how often. */
  path: readonly string[];
  pathShare: number;
  finish: { early: number; middle: number; late: number; last: number };
  /** Every finish that was drawn, sorted. */
  draws: Float64Array;
  runCount: number;
}

export type Forecast =
  | KnownForecast
  | { state: 'done' }
  /** These steps wait for each other, so the plan cannot finish. `loopsOf` says which with which. */
  | { state: 'stuck'; ids: readonly string[] }
  | { state: 'unknown'; reason: string };

const DRAWS = 5000;
const isDone = (step: PlanStep) => step.status === 'complete';

/** What the step depends on and the plan does not hold. Nothing is known about it, so it is not done. */
export const missingOf = (step: PlanStep, steps: readonly PlanStep[]): string[] =>
  step.dependsOn.filter((id) => !steps.some((item) => item.id === id));

/** Ready, and everything it depends on is in the plan and done: only the owner is missing. */
export const waitsForOwner = (step: PlanStep, steps: readonly PlanStep[]): boolean =>
  step.status === 'ready' && step.dependsOn.every((id) => steps.some((item) => item.id === id && isDone(item)));

/** The value that a share of the sorted values stays under. */
export function quantile(sorted: ArrayLike<number>, share: number): number {
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

/** Share of the draws that are finished `hours` after the start. */
export function doneBy(draws: Float64Array, hours: number): number {
  let low = 0;
  let high = draws.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (draws[middle]! <= hours + 1e-9) low = middle + 1;
    else high = middle;
  }
  return draws.length ? low / draws.length : 0;
}

/**
 * Open steps that wait for each other, one list for each loop. A step that only waits for a loop is held
 * up by it and is not part of it.
 */
export function loopsOf(steps: readonly PlanStep[]): string[][] {
  const open = new Map(steps.filter((step) => !isDone(step)).map((step) => [step.id, step]));
  const reach = new Map<string, Set<string>>();
  for (const id of open.keys()) {
    const seen = new Set<string>();
    const next = [id];
    while (next.length)
      for (const dep of open.get(next.pop()!)!.dependsOn)
        if (open.has(dep) && !seen.has(dep)) {
          seen.add(dep);
          next.push(dep);
        }
    reach.set(id, seen);
  }
  const loops: string[][] = [];
  for (const [id, seen] of reach) {
    if (!seen.has(id) || loops.some((loop) => loop.includes(id))) continue;
    loops.push([...open.keys()].filter((other) => seen.has(other) && reach.get(other)!.has(id)));
  }
  return loops;
}

/** Open steps, each one after everything it waits for. Steps in a loop, and behind one, never get a place. */
function inOrder(open: readonly PlanStep[]) {
  const ids = new Set(open.map((step) => step.id));
  const placed = new Set<string>();
  const order: PlanStep[] = [];
  let left = [...open];
  while (left.length) {
    const free = left.filter((step) => step.dependsOn.every((id) => !ids.has(id) || placed.has(id)));
    if (!free.length) break;
    for (const step of free) placed.add(step.id);
    order.push(...free);
    left = left.filter((step) => !placed.has(step.id));
  }
  return { order, stuck: left.length > 0 };
}

/** The same numbers on every screen and every visit: the draws start from a fixed seed. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Runs the rest of the plan many times. Each draw takes one past run for every open step, so the range
 * is as wide as the past was. Time counts from the moment the first open step starts.
 */
export function forecastPlan(steps: readonly PlanStep[], past: PastRuns, draws = DRAWS): Forecast {
  const open = steps.filter((step) => !isDone(step));
  if (!open.length) return steps.length ? { state: 'done' } : { state: 'unknown', reason: 'The plan has no steps.' };
  // A loop is certain, whatever else is missing.
  const { order, stuck } = inOrder(open);
  if (stuck) return { state: 'stuck', ids: loopsOf(open).flat() };
  for (const step of open) {
    const lost = missingOf(step, steps)[0];
    if (lost) return { state: 'unknown', reason: `${step.id} waits for ${lost}, and ${lost} is not in this plan.` };
  }
  const bare = order.filter((step) => !past[step.id]?.length).map((step) => step.id);
  if (bare.length) return { state: 'unknown', reason: `No past runs to measure ${bare.join(', ')} by.` };

  const count = order.length;
  const index = new Map(order.map((step, i) => [step.id, i]));
  const before = order.map((step) => step.dependsOn.flatMap((id) => index.get(id) ?? []));
  const starts = order.map(() => new Float64Array(draws));
  const ends = order.map(() => new Float64Array(draws));
  const finishes = new Float64Array(draws);
  const critical = new Array<number>(count).fill(0);
  const paths = new Map<string, number>();
  const random = seeded(7);

  for (let draw = 0; draw < draws; draw += 1) {
    let last = 0;
    for (let i = 0; i < count; i += 1) {
      const runs = past[order[i]!.id]!;
      let start = 0;
      for (const j of before[i]!) start = Math.max(start, ends[j]![draw]!);
      starts[i]![draw] = start;
      ends[i]![draw] = start + runs[Math.floor(random() * runs.length)]!;
      if (ends[i]![draw]! > ends[last]![draw]!) last = i;
    }
    finishes[draw] = ends[last]![draw]!;
    // Back from the last step to the start, along whatever ended last each time.
    const path: number[] = [];
    for (let at: number | undefined = last; at !== undefined; ) {
      path.unshift(at);
      critical[at]! += 1;
      let next: number | undefined;
      for (const j of before[at]!) if (next === undefined || ends[j]![draw]! > ends[next]![draw]!) next = j;
      at = next;
    }
    const key = path.join(' ');
    paths.set(key, (paths.get(key) ?? 0) + 1);
  }

  for (const list of [...starts, ...ends, finishes]) list.sort();
  const [key, hits] = [...paths].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  const middle = quantile(finishes, 0.5);
  const startOf = starts.map((list) => quantile(list, 0.5));
  const depth: number[] = [];
  before.forEach((list) => depth.push(Math.max(-1, ...list.map((j) => depth[j]!)) + 1));

  const found = order.map((step, i): StepForecast => {
    const end = quantile(ends[i]!, 0.5);
    const waiting = startOf.filter((_, j) => before[j]!.includes(i));
    return {
      id: step.id,
      start: startOf[i]!,
      end,
      late: quantile(ends[i]!, 0.9),
      critical: critical[i]! / draws,
      spare: Math.max(0, Math.min(middle, ...waiting) - end),
      runs: past[step.id]!,
    };
  });
  return {
    state: 'known',
    steps: found
      .map((step, i) => ({ step, depth: depth[i]! }))
      .sort((a, b) => a.depth - b.depth || a.step.critical - b.step.critical)
      .map(({ step }) => step),
    path: key.split(' ').map((i) => order[Number(i)]!.id),
    pathShare: hits / draws,
    finish: {
      early: quantile(finishes, 0.1),
      middle,
      late: quantile(finishes, 0.9),
      last: finishes[draws - 1]!,
    },
    draws: finishes,
    runCount: found.reduce((sum, step) => sum + step.runs.length, 0),
  };
}

export interface ChainLevel {
  /** Steps that are free at the same moment. The first level is what has to move first. */
  ids: readonly string[];
  /** Open steps they wait for. Empty for the first level. */
  waitsFor: readonly string[];
  /** These steps wait for each other, so none of them can ever start. */
  loop?: boolean;
}

/** Everything open that has to end before `target` can start, root cause first and `target` last. */
export function blockChain(steps: readonly PlanStep[], target: string | null): ChainLevel[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const wanted = new Set<string>();
  const visit = (id: string) => {
    const step = byId.get(id);
    if (!step || isDone(step) || wanted.has(id)) return;
    wanted.add(id);
    step.dependsOn.forEach(visit);
  };
  if (target === null) steps.forEach((step) => visit(step.id));
  else visit(target);

  const loops = loopsOf(steps.filter((step) => wanted.has(step.id)));
  const levels: ChainLevel[] = [];
  const passed = new Set<string>();
  while (passed.size < wanted.size) {
    const free = [...wanted].filter(
      (id) => !passed.has(id) && byId.get(id)!.dependsOn.every((dep) => !wanted.has(dep) || passed.has(dep)),
    );
    if (!free.length) {
      // Only a loop can hold everything up. First the one that waits for nothing but itself, then what is behind it.
      const loop = loops.find(
        (ids) =>
          !passed.has(ids[0]!) &&
          ids.every((id) => byId.get(id)!.dependsOn.every((dep) => !wanted.has(dep) || passed.has(dep) || ids.includes(dep))),
      )!;
      levels.push({ ids: loop, waitsFor: [], loop: true });
      for (const id of loop) passed.add(id);
      continue;
    }
    const waitsFor = [...new Set(free.flatMap((id) => byId.get(id)!.dependsOn.filter((dep) => wanted.has(dep))))];
    levels.push({ ids: free, waitsFor });
    for (const id of free) passed.add(id);
  }
  return levels;
}

/** "4 h 10 min". Steps of 5 minutes: past runs do not carry more than that. */
export function hoursText(hours: number): string {
  const minutes = Math.round((hours * 60) / 5) * 5;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}
