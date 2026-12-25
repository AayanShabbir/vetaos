import type { Reading } from '../../../components/deck';
import type { HarnessProvenance } from '../../../data/engineProvenance';
import { canonicalHarnessName, HARNESS_SPECS } from '../../../data/harnesses';
import type { HarnessSample } from '../overview/overviewSample';
import { sampleFor } from './fleetOverview';
import { LIMIT_WINDOW_DAYS, RACK_SAMPLE, type DayRuns } from './fleetRackSample';

export interface Burn {
  used: number;
  limit: number;
  /** Parts of the whole limit, 0 to 1. */
  usedPart: number;
  /** Where an even use of the limit would stand now. Null when the window is not known. */
  pacePart: number | null;
  /** Days without the tool before the limit starts again. Null when it lasts, or when that is not known. */
  shortDays: number | null;
}

export interface RackUnit {
  id: string;
  name: string;
  model: string;
  harness: HarnessProvenance;
  sample: HarnessSample | undefined;
  days: readonly (DayRuns | null)[];
  accepted: number;
  runs: number;
  /** Percent of the finished runs that were accepted. Null without runs: never 0. */
  acceptedPct: Reading;
  medianSeconds: Reading;
  cost: Reading;
  burn: Burn | null;
  limitLeftPct: Reading;
  queue: Reading;
  /** Why it cannot take work now, or null when it can. */
  hold: string | null;
}

export function burnOf(used: number | null, limit: number, passed: number | null): Burn | null {
  if (used === null || !(limit > 0)) return null;
  const usedPart = used / limit;
  if (passed === null || !(passed > 0)) return { used, limit, usedPart, pacePart: null, shortDays: null };
  const endsIn = used > 0 ? ((limit - used) / used) * passed : Infinity;
  const short = LIMIT_WINDOW_DAYS - passed - endsIn;
  return {
    used,
    limit,
    usedPart,
    pacePart: Math.min(1, passed / LIMIT_WINDOW_DAYS),
    shortDays: short >= 0.05 ? short : null,
  };
}

function holdOf(harness: HarnessProvenance, sample: HarnessSample | undefined): string | null {
  if (!sample) return 'Not in the roster';
  if (!sample.signedIn) return 'Signed out';
  if (harness.holoStatus === 'offline') return 'Offline';
  if (harness.holoStatus === 'attention') return 'Waits for you';
  if (sample.used !== null && sample.used >= sample.limit) return 'Limit used up';
  return null;
}

export function rackUnit(harness: HarnessProvenance): RackUnit {
  const sample = sampleFor(harness);
  const rack = sample ? RACK_SAMPLE[harness.id] : undefined;
  const days = rack?.days ?? [];
  const accepted = days.reduce((sum, day) => sum + (day?.accepted ?? 0), 0);
  const runs = days.reduce((sum, day) => sum + (day ? day.accepted + day.returned : 0), 0);
  const burn = sample ? burnOf(sample.used, sample.limit, rack?.windowDaysPassed ?? null) : null;
  return {
    id: harness.id,
    name: canonicalHarnessName(harness.name),
    model: HARNESS_SPECS.find((spec) => spec.id === harness.id)?.model ?? 'model not known',
    harness,
    sample,
    days,
    accepted,
    runs,
    acceptedPct: runs > 0 ? (accepted / runs) * 100 : null,
    medianSeconds: rack?.medianSeconds ?? null,
    cost: rack?.costPerAccepted ?? null,
    burn,
    limitLeftPct: burn ? Math.max(0, 1 - burn.usedPart) * 100 : null,
    // The record of an offline tool holds a placeholder 0, not a count.
    queue: sample && harness.holoStatus !== 'offline' ? harness.sampleQueue : null,
    hold: holdOf(harness, sample),
  };
}

/** Load and context in percent. An offline tool was not measured, so its zeros are not readings. */
export function loadOf(harness: HarnessProvenance): { load: Reading; context: Reading } {
  if (harness.holoStatus === 'offline') return { load: null, context: null };
  const context = Number.parseInt(harness.sampleContextPct, 10);
  return { load: harness.sampleLoadPct, context: Number.isNaN(context) ? null : Math.max(0, Math.min(100, context)) };
}

export function sayTime(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole}s`;
  const rest = whole % 60;
  return rest ? `${Math.floor(whole / 60)}m ${String(rest).padStart(2, '0')}s` : `${whole / 60}m`;
}
export const sayMoney = (dollars: number) => `$${dollars.toFixed(2)}`;
export const sayPercent = (value: number) => `${Math.round(value)}%`;

export type MeasureId = 'accepted' | 'speed' | 'cost' | 'limit' | 'queue';

export interface Measure {
  id: MeasureId;
  label: string;
  better: 'high' | 'low';
  read: (unit: RackUnit) => Reading;
  say: (value: number) => string;
}

export const MEASURES: readonly Measure[] = [
  { id: 'accepted', label: 'Accepted', better: 'high', read: (u) => u.acceptedPct, say: sayPercent },
  { id: 'speed', label: 'Median time', better: 'low', read: (u) => u.medianSeconds, say: sayTime },
  { id: 'cost', label: 'Cost per accepted', better: 'low', read: (u) => u.cost, say: sayMoney },
  { id: 'limit', label: 'Limit left', better: 'high', read: (u) => u.limitLeftPct, say: sayPercent },
  { id: 'queue', label: 'In the queue', better: 'low', read: (u) => u.queue, say: String },
];

export type RankBy = Exclude<MeasureId, 'queue'>;
export const RANKS: readonly { value: RankBy; label: string; why: string }[] = [
  { value: 'accepted', label: 'Accepted', why: 'highest share of runs accepted' },
  { value: 'speed', label: 'Speed', why: 'shortest median time' },
  { value: 'cost', label: 'Cost', why: 'lowest cost per accepted change' },
  { value: 'limit', label: 'Limit left', why: 'most of the limit left' },
];
export const isRank = (value: string): value is RankBy => RANKS.some((rank) => rank.value === value);

export const measure = (id: MeasureId): Measure => MEASURES.find((item) => item.id === id)!;

/** Below 0 when `a` is better, above 0 when `b` is. A reading that is missing never wins. */
export function compareBy({ better, read }: Measure, a: RackUnit, b: RackUnit): number {
  const [x, y] = [read(a), read(b)];
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return better === 'high' ? y - x : x - y;
}

/** Tools that can take work first, best on top. The rest keep their order below them. */
export function rankUnits(units: readonly RackUnit[], by: RankBy): RackUnit[] {
  const chosen = measure(by);
  return [...units].sort(
    (a, b) =>
      Number(a.hold !== null) - Number(b.hold !== null) ||
      compareBy(chosen, a, b) ||
      compareBy(measure('accepted'), a, b),
  );
}

/** The tool on top, when it can take work and was measured. */
export function bestOf(ranked: readonly RackUnit[], by: RankBy): RackUnit | null {
  const top = ranked[0];
  return top && !top.hold && measure(by).read(top) !== null ? top : null;
}

/** Who stands in place B: the owner's choice, else the best tool that is not already in place A. */
export function rivalOf(ranked: readonly RackUnit[], chosenId: string, wanted: string | null): RackUnit | null {
  const others = ranked.filter((unit) => unit.id !== chosenId);
  return others.find((unit) => unit.id === wanted) ?? others[0] ?? null;
}

export type Lead = 'a' | 'b' | 'even' | 'unknown';

export function leadOf(item: Measure, a: RackUnit, b: RackUnit): Lead {
  const [x, y] = [item.read(a), item.read(b)];
  if (x === null || y === null) return 'unknown';
  // Two numbers that read the same on the screen are even.
  if (item.say(x) === item.say(y)) return 'even';
  return compareBy(item, a, b) < 0 ? 'a' : 'b';
}

/** Fewer shared measures than this say nothing about which tool is better. */
const ENOUGH = 3;

export function verdictOf(a: RackUnit, b: RackUnit): string {
  const leads = MEASURES.map((item) => leadOf(item, a, b));
  const count = (lead: Lead) => leads.filter((item) => item === lead).length;
  const known = MEASURES.length - count('unknown');
  if (known < ENOUGH) return `Too little is known: ${known} of ${MEASURES.length} measures`;
  const [forA, forB] = [count('a'), count('b')];
  if (forA === forB) return `Level: ${forA} each of ${known}`;
  return `${forA > forB ? a.name : b.name} is better on ${Math.max(forA, forB)} of ${known}`;
}
