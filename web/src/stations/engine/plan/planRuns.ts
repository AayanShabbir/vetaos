/**
 * SAMPLE. How long earlier steps of the same kind took, in hours of work, by plan step.
 * No store records step times yet. Show anything made from this under a SAMPLE badge only.
 */
export type PastRuns = Readonly<Record<string, readonly number[]>>;

export const PAST_RUNS_SAMPLE: PastRuns = {
  'P-05': [0.9, 1.2, 1.4, 1.1, 1.6, 2.2, 1.3, 1.2, 1.5],
  'P-06': [1.3, 1.6, 1.8, 1.5, 2.7, 1.9, 1.7, 3.2, 1.4, 2.0],
  'P-07': [1.0, 1.3, 1.1, 1.7, 1.2, 2.4, 0.9, 1.5],
  'P-08': [0.6, 0.8, 0.7, 1.1, 0.9, 0.7, 1.4, 0.8, 1.0],
};
