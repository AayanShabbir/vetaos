export type Source = {
  state: 'live' | 'stale' | 'sample' | 'unknown';
  asOf: string | null;
  reason?: string;
};

export type ReactorToolState = 'running' | 'idle' | 'waiting' | 'failed' | 'signed-out' | 'unknown';

export type ReactorTool = {
  id: string;
  name: string;
  /** Part of today's work, 0 to 1. Null: not known. */
  share: number | null;
  /** Runs alive now. NaN: not known (the shape has no null here, and 0 would be a claim). */
  active: number;
  /** NaN: not measured. */
  eventsPerSecond: number;
  state: ReactorToolState;
  lastEventAt: string | null;
  /** Part of the tool's limit that is left, 0 to 1. Null: not known. */
  limitLeft: number | null;
};

export type ReactorStages = {
  waiting: number;
  running: number;
  checking: number;
  needsYou: number;
  doneToday: number;
};

export type ReactorState = {
  source: Source;
  tools: ReactorTool[];
  stages: ReactorStages | null;
  alive: number | null;
};

export type ReactorPulseKind = 'event' | 'done' | 'waiting' | 'failed';
