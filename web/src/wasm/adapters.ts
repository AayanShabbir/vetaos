/** From the app's own types to the JSON of the two crates, and back. What is unknown stays null. */
import {
  REGION_IDS,
  unknownBody,
  type BodyState,
  type RegionId,
  type Source,
} from '../body/bodyTypes';
import type { RequestEvent, RequestRow, RequestRun } from '../requests/requestContract';
import type {
  Answer,
  FitDay,
  FitLog,
  FitOverview,
  FitReading,
  FitReason,
  FitSet,
  RunState,
} from './types';

const RUN_STATES: readonly string[] = [
  'queued',
  'running',
  'stopping',
  'succeeded',
  'failed',
  'cancelled',
  'unknown',
] satisfies RunState[];
const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The crate needs a time with its zone. A time without one is read as the app reads it, by Date. */
function withZone(time: string): string {
  if (WITH_ZONE.test(time)) return time;
  const ms = Date.parse(time);
  // A time that is none goes on as it is, so that the crate refuses it.
  return Number.isNaN(ms) ? time : new Date(ms).toISOString();
}

export const toFitSet = ({ exercise, weight_g, reps, effort, time }: FitSet) => ({
  exercise,
  weight_g,
  reps,
  effort,
  time: withZone(time),
});

/** The crate refuses keys that it does not know, so they are named one by one. */
export const toFitLog = (log: FitLog) => ({
  sets: log.sets.map(toFitSet),
  body_weight_g: log.body_weight_g === null ? null : Math.round(log.body_weight_g),
  // The crate knows no level 0: a region that is not hurt is left out.
  injuries: Object.fromEntries(Object.entries(log.injuries).filter(([, level]) => level)),
});

export const FIT_REASONS: Record<FitReason, string> = {
  short_history: 'The log is younger than 14 days. An estimate needs 14.',
  no_body_weight: 'A body-weight lift counts here and the body weight is not known.',
  no_weight: 'A set that counts here has no weight.',
  unknown_exercise: 'A set is of a lift that is not in the table.',
};

/**
 * What the body hologram reads. `source` says where the log is from. Without an answer the body is unknown.
 * The crate has no range for a usual day, so `usual` stays null.
 */
export function toBodyState(
  answer: Answer<FitDay>,
  log: Pick<FitLog, 'injuries'>,
  source: Source,
): BodyState {
  if (answer.state !== 'ok') return unknownBody(answer.reason);
  const { regions, overall } = answer.value;
  const reason = source.reason ?? (overall.reason ? FIT_REASONS[overall.reason] : undefined);
  return {
    source: reason === undefined ? source : { ...source, reason },
    estimate: true,
    regions: Object.fromEntries(
      REGION_IDS.map((id) => {
        const { strain, recovery, last_trained: lastTrained } = regions[id];
        return [
          id,
          { strain, recovery, lastTrained, ...(log.injuries[id] ? { injured: true } : {}) },
        ];
      }),
    ) as BodyState['regions'],
    overall: { recovered: overall.recovery, strain: overall.strain, usual: null },
  };
}

/** For a screen that has no answer yet: every value is null, and nothing is 0. */
export function unknownOverview(at: string, region: RegionId): FitOverview {
  const each = <T>(value: T) =>
    Object.fromEntries(REGION_IDS.map((id) => [id, value])) as Record<RegionId, T>;
  const reading: FitReading = {
    load_7d: null,
    load_28d_weekly: null,
    strain: null,
    recovery: null,
    effort_missing: false,
    last_trained: null,
    reason: null,
  };
  const end = Date.parse(at);
  const day = 86_400_000;
  const before = (days: number) => new Date(end - days * day).toISOString();
  const from = (count: number, days: number) =>
    Array.from({ length: count }, (_, i) => before((count - 1 - i) * days));
  return {
    day: { at, regions: each(reading), overall: reading, unknown_exercises: [] },
    weeks: from(12, 7).map((to) => ({ to, strain: each(null) })),
    usual_strain: null,
    recent: each(Array<null>(14).fill(null)),
    last_lift: each(null),
    detail: {
      region,
      hours: null,
      sets: null,
      sets_usual: null,
      lifts: [],
      best: null,
      last: null,
      felt: [],
      clear_at: null,
      days: from(28, 1).map((to) => ({ to, load: null, exercises: [] })),
      curve: { from: before(28), step_hours: 4, recovery: Array<null>(193).fill(null) },
    },
    preview: null,
  };
}

/**
 * The same from an overview, with the usual strain in it. `now` is the clock from which the hologram counts ages:
 * a sample stands still at its own moment, so its times are moved by the same distance.
 */
export function overviewBody(
  { day, usual_strain }: Pick<FitOverview, 'day' | 'usual_strain'>,
  log: Pick<FitLog, 'injuries'>,
  source: Source,
  now: number,
): BodyState {
  const body = toBodyState({ state: 'ok', value: day, ms: 0 }, log, source);
  const shift = source.state === 'sample' ? now - Date.parse(day.at) : 0;
  for (const region of Object.values(body.regions)) {
    if (region.lastTrained !== null)
      region.lastTrained = new Date(Date.parse(region.lastTrained) + shift).toISOString();
  }
  return { ...body, source, overall: { ...body.overall, usual: usual_strain } };
}

/** Only the payload keys that the crate reads. The rest does not have to travel. */
export function toEvent({ run_id, seq, type, state, at, payload }: RequestEvent) {
  return {
    run_id,
    seq,
    type,
    state,
    at,
    payload: payload && {
      data: payload.data,
      error: payload.error,
      code: payload.code,
      exit_code: payload.exit_code,
    },
  };
}

/** `request` is the row of the run's request. It helps to say who stopped a run. */
export const toRun = (run: RequestRun, request?: Pick<RequestRow, 'state'> | null) => ({
  run_id: run.run_id,
  parent_run_id: run.parent_run_id,
  harness: run.harness,
  kind: run.kind,
  // The app keeps any text here, the crate has seven states.
  state: RUN_STATES.includes(run.state) ? run.state : 'unknown',
  retry_of: run.retry_of,
  request_state: request?.state ?? null,
});

export const toRequest = ({ request_id, state, reason }: RequestRow) => ({
  request_id,
  state,
  reason,
});

/**
 * JSON for the crates. A run can print half of a UTF-16 pair, for example where a line was cut.
 * Rust cannot hold one, so it becomes the usual sign for a character that cannot be shown.
 */
export function toText(value: unknown): string {
  const text = JSON.stringify(value);
  if (!/\\ud[89a-f]/.test(text)) return text;
  return JSON.stringify(value, (_, item: unknown) =>
    typeof item === 'string' ? item.replace(/\p{Surrogate}/gu, '\uFFFD') : item,
  );
}
