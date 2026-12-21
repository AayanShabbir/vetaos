/**
 * charts-v5 data contract carried into the React client.
 *
 * The bundled fixture is the accepted charts-v5 offline example (example-data-v5.json,
 * pinned in PH/03-shared/p2r3-v4-r4/charts-v5/SHA256SUMS.txt). It is example data only:
 * `offline_only` is true and `contains_live_readings` is false, and the UI shows the
 * EXAMPLE DATA tag on every chart. A live Engine feed can replace this adapter later.
 */
import example from './evidenceCharts.example.json';

export type LatencyStatus = 'measured' | 'zero' | 'missing' | 'breach';
export type RunLane = 'completed' | 'running' | 'queued' | 'unknown';
/** Closed state vocabulary for measured cells; the renderer rejects any other string at runtime. */
export type CellState = 'measured' | 'zero' | 'missing';

export interface LatencyPoint {
  ts: string;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  req_s: number | null;
  status: LatencyStatus;
}

export interface EvidenceRun {
  id: string;
  label: string;
  lane: RunLane;
  harness_id?: string;
  start_min: number;
  duration_min: number | null;
  depends_on?: string[];
  approval_id?: string | null;
  detail?: string;
}

export interface QuotaCell {
  hour: string;
  used: number | null;
  cap: number;
  unit: string;
  state: CellState;
}

export interface RosterRow {
  id?: string;
  name: string;
  status?: string;
  budget_used: number | null;
  budget_limit: number;
  unit: string;
  reset_utc: string;
  state_note: string;
}

export interface CalendarCell {
  date: string;
  week: number;
  dow: number;
  label: string;
  count: number | null;
  state: CellState;
}

export interface EvidenceChartsData {
  schema: string;
  dataset_id?: string;
  label: string;
  offline_only: boolean;
  contains_live_readings: boolean;
  as_of_utc: string;
  window: string;
  quota_window: string;
  calendar_window: string;
  notes: string;
  slo: { p95_ms: number; p99_ms: number; label: string };
  latency_throughput: LatencyPoint[];
  runs: EvidenceRun[];
  hourly_quota: QuotaCell[];
  calendar_7x4: CalendarCell[];
  roster: RosterRow[];
}

export const EVIDENCE_CHARTS_EXAMPLE: EvidenceChartsData =
  example as unknown as EvidenceChartsData;
