import type { RegionId } from '../body/bodyTypes';

/**
 * What every function here gives. Only `ok` has a value.
 * `refused`: the module does not accept the input, in its own words. `unavailable`: there is no module to ask.
 */
export type Answer<T> =
  | { state: 'ok'; value: T; /** Time in Rust, from text to text. */ ms: number }
  | { state: 'refused'; reason: string }
  | { state: 'unavailable'; reason: string };

export type Failure = Exclude<Answer<never>, { state: 'ok' }>;

// rust/veta-fit. Null means not known, and then `reason` says why.

export type FitReason = 'short_history' | 'no_body_weight' | 'no_weight' | 'unknown_exercise';

/** Loads are in kilogram x reps. */
export interface FitReading {
  load_7d: number | null;
  load_28d_weekly: number | null;
  /** 0.5 is a usual week, 1 is double or more. */
  strain: number | null;
  recovery: number | null;
  effort_missing: boolean;
  last_trained: string | null;
  reason: FitReason | null;
}

export interface FitDay {
  at: string;
  regions: Record<RegionId, FitReading>;
  overall: FitReading;
  unknown_exercises: string[];
}

export interface FitWeekReading {
  load: number | null;
  strain: number | null;
  reason: FitReason | null;
}

export interface FitWeek {
  to: string;
  regions: Record<RegionId, FitWeekReading>;
  overall: FitWeekReading;
  unknown_exercises: string[];
}

export interface FitChange {
  added: number | null;
  strain_before: number | null;
  strain_after: number | null;
  recovery_before: number | null;
  recovery_after: number | null;
  reason: FitReason | null;
}

export interface FitPreview {
  at: string;
  regions: Record<RegionId, FitChange>;
  overall: FitChange;
  injured: RegionId[];
  unknown_exercises: string[];
}

// rust/veta-analyze. Null means not known.

export type RunState =
  'queued' | 'running' | 'stopping' | 'succeeded' | 'failed' | 'cancelled' | 'unknown';
export type Cause =
  | 'time_limit'
  | 'sign_in'
  | 'quota'
  | 'test_failed'
  | 'tool_crash'
  | 'stopped_by_owner'
  | 'lost_machine'
  | 'unknown';
export type Certainty = 'proven' | 'likely';

/** Points at an event. The text of the event stays out. */
export interface EventRef {
  seq: number;
  type: string;
  at: string;
}

export interface Autopsy {
  run_id: string;
  harness: string;
  kind: string;
  state: RunState;
  /** Null when the run did not break. */
  cause: Cause | null;
  stopped: boolean;
  certainty: Certainty | null;
  code: string | null;
  exit_code: number | null;
  first_bad: EventRef | null;
  /** From the end back to the first bad event. */
  chain: Array<{ event: EventRef; why: string; proves: boolean }>;
  last_good: EventRef | null;
  shape: string | null;
}

export interface PathTask {
  task_key: string;
  predecessors: readonly string[];
  minutes: number | null;
}

export interface CriticalPath {
  minutes: number | null;
  at_least_minutes: number | null;
  chain: string[];
  tasks: Array<{ task_key: string; slack_minutes: number | null }>;
  savings: Array<{ task_key: string; minutes: number }>;
  cycles: string[][];
  cycle_groups: string[][];
  unknown_minutes: string[];
  missing: string[];
}

export interface ForecastInput {
  /** `used` counts up since the last reset. */
  samples: ReadonlyArray<{ at: string; used: number | null }>;
  limit: number | null;
  reset: string | null;
}

export interface Forecast {
  as_of: string;
  used: number;
  burn_per_hour: { low: number; likely: number; high: number };
  outlook: 'already_out' | 'will_run_out' | 'may_run_out' | 'will_not' | 'unknown';
  runs_out: { earliest: string; latest: string | null } | null;
  sure: 'low' | 'medium' | 'high';
  samples: number;
  span_minutes: number;
}

export interface Since {
  finished: string[];
  broke: Array<{ run_id: string; cause: Cause; certainty: Certainty | null; code: string | null }>;
  stopped: string[];
  waits: Array<{ run_id: string; state: RunState | null }>;
  /** Null when no list of requests was given. */
  needs_owner: Array<{ request_id: string; reason: string | null }> | null;
  facts: [finished: string, broke: string, waits: string, fresh: string];
}

/** Null means unknown, an empty list means none. */
export interface ChangeFacts {
  changed_files: readonly string[] | null;
  protected: readonly string[] | null;
  changed_lines: number | null;
  reviews: ReadonlyArray<{ reviewer: string; verdict: 'PASS' | 'FAIL' | null }> | null;
  new_dependencies: readonly string[] | null;
  /** Null: judged by the file names. */
  test_touched: boolean | null;
}

export interface Risk {
  /** Null while a fact is unknown. Then the truth is from `at_least` to `at_most`. */
  score: number | null;
  at_least: number;
  at_most: number;
  reasons: Array<{ name: string; weight: number; why: string; proof: string[] }>;
  unknown: string[];
}

export interface BlastInput {
  edges: ReadonlyArray<{ caller: string; callee: string; caller_is_test: boolean | null }>;
  changed: readonly string[];
}

export interface Blast {
  reached: Array<{ symbol: string; distance: number; tested: boolean | null }>;
  tests: Array<{ symbol: string; distance: number }>;
  untested: number;
  unknown: number;
  not_in_graph: string[];
}

export interface EventWaterfall {
  from: string | null;
  to: string | null;
  bin_ms: number | null;
  max: number | null;
  /** In `heat` null is a gap: no event at all. */
  lanes: Array<{
    run_id: string;
    heat: Array<number | null>;
    bad: number[];
    first_bin: number | null;
    last_bin: number | null;
  }>;
  not_drawn: number;
}
