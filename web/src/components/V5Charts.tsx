import { useId, type ReactNode } from 'react';
import {
  EVIDENCE_CHARTS_EXAMPLE,
  type CalendarCell,
  type CellState,
  type EvidenceChartsData,
  type LatencyStatus,
  type RosterRow,
  type RunLane,
} from '../data/evidenceCharts';
import '../tokens/v4r4-dark.css';
import styles from './V5Charts.module.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOWS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LANES: readonly RunLane[] = ['completed', 'running', 'queued', 'unknown'];
const LATENCY_TICKS = [0, 0.25, 0.5, 0.75, 1];

// Measurement magnitudes are never negative; negative input is invalid data, treated like missing.
function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const CELL_STATES: readonly string[] = ['measured', 'zero', 'missing'];

function isCellState(state: unknown): state is CellState {
  return typeof state === 'string' && CELL_STATES.includes(state);
}

function readCell(value: unknown, state: unknown): { missing: boolean; zero: boolean; value: number | null } {
  const missing =
    !isCellState(state) ||
    state === 'missing' ||
    !isNum(value) ||
    (state === 'zero' && value !== 0);
  const numeric = missing ? null : (value as number);
  return { missing, zero: !missing && numeric === 0, value: numeric };
}

function fmtNum(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function cellValue(value: unknown, zeroLabel = '0 measured'): string {
  if (!isNum(value)) return 'Missing gap';
  if (value === 0) return zeroLabel;
  return fmtNum(value);
}

const STATUS_LABEL: Record<LatencyStatus, string> = {
  measured: 'Measured',
  zero: 'Zero (measured)',
  missing: 'Missing gap',
  breach: 'Breach',
};

function statusLabel(status: LatencyStatus): string {
  return STATUS_LABEL[status] ?? 'Missing gap';
}

function stateText(state: unknown, value: unknown, zeroLabel: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'GAP (missing)';
  if (state === 'missing') return 'GAP (missing)';
  if (!isCellState(state) || !isNum(value) || (state === 'zero' && value !== 0)) return 'GAP (unavailable)';
  if (value === 0 || state === 'zero') return zeroLabel;
  return 'Measured';
}

function shortDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!match) return String(iso);
  const month = MONTHS[Number(match[2]) - 1] ?? '';
  return `${month} ${Number(match[3])}`;
}

function resetLabel(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso));
  if (!match) return String(iso);
  const month = MONTHS[Number(match[2]) - 1] ?? '';
  return `${Number(match[3])} ${month} · ${match[4]}:${match[5]} UTC`;
}

function useHatchId(kind: string): string {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return `v5hatch-${kind}-${raw}`;
}

function HatchPattern({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={8} height={8} className={styles.hatchBg} />
        <line x1={0} y1={0} x2={0} y2={8} className={styles.hatchLine} />
      </pattern>
    </defs>
  );
}

function ChartFrame({
  kind,
  title,
  subtitle,
  answer,
  children,
}: {
  kind: string;
  title: string;
  subtitle: string;
  answer: string;
  children: ReactNode;
}) {
  return (
    <figure className={styles.chart} data-v5-chart={kind} data-testid={`v5-chart-${kind}`}>
      <div className={styles.chartHead}>
        <div>
          <h3 className={styles.chartTitle}>{title}</h3>
          <p className={styles.chartSub}>{subtitle}</p>
        </div>
        <span className={styles.exampleTag}>EXAMPLE DATA</span>
      </div>
      <p className={styles.answer}>{answer}</p>
      {children}
    </figure>
  );
}

function Legend({ items }: { items: Array<{ label: string; swatch: string | undefined }> }) {
  return (
    <ul className={styles.legend} aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className={styles.legendItem}>
          <span className={[styles.swatch, item.swatch].filter(Boolean).join(' ')} aria-hidden="true" />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

function DataTable({
  caption,
  headers,
  rows,
}: {
  caption: string;
  headers: string[];
  rows: string[][];
}) {
  return (
    <details className={styles.table}>
      <summary className={styles.tableSummary}>Data table · {caption}</summary>
      <div className={styles.tableWrap}>
        <table className={styles.tableGrid}>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {headers.map((header) => (
                <th key={header} scope="col">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const LATENCY_GEOMETRY = { width: 640, height: 240, left: 58, right: 18, top: 18, bottom: 36 };

function LatencyChart({ data }: { data: EvidenceChartsData }) {
  const hatchId = useHatchId('latency');
  const points = data.latency_throughput;
  const { width, height, left, right, top, bottom } = LATENCY_GEOMETRY;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const numericValues: number[] = [];
  for (const point of points) {
    for (const value of [point.p50_ms, point.p95_ms, point.p99_ms]) {
      if (isNum(value)) numericValues.push(value);
    }
  }
  const yMax = Math.max(50, Math.ceil(Math.max(...numericValues, data.slo.p95_ms, 1) / 50) * 50);
  const x = (index: number) => left + (points.length <= 1 ? 0 : (index / (points.length - 1)) * plotW);
  const y = (value: number) => top + (1 - value / yMax) * plotH;

  const pathFor = (key: 'p50_ms' | 'p95_ms' | 'p99_ms'): string => {
    let d = '';
    let pen = false;
    points.forEach((point, index) => {
      const value = point[key];
      if (isNum(value)) {
        d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)} `;
        pen = true;
      } else {
        pen = false;
      }
    });
    return d.trim();
  };

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = points.filter((_, index) => index % 3 === 0 || index === points.length - 1);
  const band = points.length > 1 ? plotW / (points.length - 1) : plotW;
  const zeroPoint = points.find(
    (point) => point.status === 'zero' || (point.p95_ms === 0 && isNum(point.p95_ms)),
  );
  const zeroIndex = zeroPoint ? points.indexOf(zeroPoint) : -1;
  const breachPoint =
    points.find((point) => point.status === 'breach' && isNum(point.p95_ms)) ??
    points.find((point) => isNum(point.p95_ms) && (point.p95_ms as number) > data.slo.p95_ms);
  const answerPoint = points.find((point) => point.ts === '11:00') ?? breachPoint;
  const answer =
    answerPoint && isNum(answerPoint.p95_ms)
      ? `At ${answerPoint.ts} UTC, 95% of requests finished within ${fmtNum(answerPoint.p95_ms)} ms. Target: ${data.slo.p95_ms} ms.`
      : 'No measured p95 bucket. Missing buckets stay GAP.';

  const rows = points.map((point) => [
    point.ts,
    cellValue(point.p50_ms),
    cellValue(point.p95_ms),
    cellValue(point.p99_ms),
    cellValue(point.req_s),
    statusLabel(point.status),
  ]);

  return (
    <ChartFrame
      kind="latency"
      title="Request latency"
      subtitle={`p50 / p95 / p99 with target · ${data.window}`}
      answer={answer}
    >
      <Legend
        items={[
          { label: 'p50', swatch: styles.swatchP50 },
          { label: 'p95', swatch: styles.swatchP95 },
          { label: 'p99', swatch: styles.swatchP99 },
          { label: 'SLO p95 target', swatch: styles.swatchSlo },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Request latency in milliseconds by hour, ${data.window}; missing buckets are GAP and measured zero is marked.`}>
        <HatchPattern id={hatchId} />
        <text x={left} y={top - 5} className={styles.axisLabel}>
          Latency (ms)
        </text>
        <text x={left + plotW} y={height - 4} textAnchor="end" className={styles.axisLabel}>
          Hour (UTC)
        </text>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={left + plotW} y1={y(tick)} y2={y(tick)} className={styles.gridLine} />
            <text x={left - 6} y={y(tick) + 3} textAnchor="end" className={styles.tick}>
              {fmtNum(tick)}
            </text>
          </g>
        ))}
        <line x1={left} x2={left} y1={top} y2={top + plotH} className={styles.axisLine} />
        <line x1={left} x2={left + plotW} y1={top + plotH} y2={top + plotH} className={styles.axisLine} />

        <line
          x1={left}
          x2={left + plotW}
          y1={y(data.slo.p95_ms)}
          y2={y(data.slo.p95_ms)}
          className={styles.sloLine}
        />
        <text x={left + plotW} y={y(data.slo.p95_ms) - 4} textAnchor="end" className={styles.sloText}>
          {data.slo.label}
        </text>

        {points.map((point, index) =>
          !isNum(point.p50_ms) && !isNum(point.p95_ms) && !isNum(point.p99_ms) ? (
            <g key={`gap-${point.ts}`} data-gap-marker="true">
              <rect
                x={x(index) - band / 2}
                y={top}
                width={band}
                height={plotH}
                fill={`url(#${hatchId})`}
                className={styles.gapBand}
              />
              <text x={x(index)} y={top + plotH / 2 + 3} textAnchor="middle" className={styles.gapText}>
                GAP
              </text>
            </g>
          ) : null,
        )}

        <path data-series="p50" d={pathFor('p50_ms')} className={styles.seriesP50} />
        <path data-series="p95" d={pathFor('p95_ms')} className={styles.seriesP95} />
        <path data-series="p99" d={pathFor('p99_ms')} className={styles.seriesP99} />

        {zeroIndex >= 0 ? (
          <g data-zero-point="true">
            <circle cx={x(zeroIndex)} cy={y(0)} r={3.5} className={styles.zeroRing} />
            <text x={x(zeroIndex)} y={y(0) - 8} textAnchor="middle" className={styles.markText}>
              0 measured
            </text>
          </g>
        ) : null}

        {breachPoint && isNum(breachPoint.p95_ms) ? (
          <g data-breach="true">
            <circle
              cx={x(points.indexOf(breachPoint))}
              cy={y(breachPoint.p95_ms)}
              r={4}
              className={styles.breachPoint}
            />
            <text
              x={x(points.indexOf(breachPoint)) - 6}
              y={y(breachPoint.p95_ms) - 8}
              textAnchor="end"
              className={styles.breachText}
            >
              Breach {fmtNum(breachPoint.p95_ms)} ms
            </text>
          </g>
        ) : null}

        {xTicks.map((point) => (
          <text key={point.ts} x={x(points.indexOf(point))} y={height - 18} textAnchor="middle" className={styles.tick}>
            {point.ts}
          </text>
        ))}
      </svg>
      <DataTable
        caption="Latency and throughput by hour (ms, req/s)"
        headers={['Time (UTC)', 'p50 (ms)', 'p95 (ms)', 'p99 (ms)', 'Traffic (req/s)', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

function ThroughputChart({ data }: { data: EvidenceChartsData }) {
  const hatchId = useHatchId('throughput');
  const points = data.latency_throughput;
  const width = 640;
  const height = 200;
  const left = 44;
  const right = 52;
  const top = 18;
  const bottom = 36;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const values = points.map((point) => point.req_s).filter(isNum);
  const yMax = Math.max(5, Math.ceil(Math.max(...values, 1) / 10) * 10);
  const x = (index: number) => left + (points.length <= 1 ? 0 : (index / (points.length - 1)) * plotW);
  const y = (value: number) => top + (1 - value / yMax) * plotH;

  let d = '';
  let pen = false;
  points.forEach((point, index) => {
    if (isNum(point.req_s)) {
      d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.req_s).toFixed(1)} `;
      pen = true;
    } else {
      pen = false;
    }
  });

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = points.filter((_, index) => index % 3 === 0 || index === points.length - 1);
  const band = points.length > 1 ? plotW / (points.length - 1) : plotW;
  const zeroIndex = points.findIndex(
    (point) => point.status === 'zero' || (point.req_s === 0 && isNum(point.req_s)),
  );
  const breachIndex = points.findIndex((point) => point.status === 'breach');
  const answerPoint = points.find((point) => point.ts === '11:00') ?? points[breachIndex];
  const answer =
    answerPoint && isNum(answerPoint.req_s)
      ? `At ${answerPoint.ts} UTC, traffic was ${fmtNum(answerPoint.req_s)} requests/s.`
      : 'No measured throughput bucket. Missing buckets stay GAP.';
  const rows = points.map((point) => [
    point.ts,
    cellValue(point.req_s),
    statusLabel(point.status),
  ]);

  return (
    <ChartFrame
      kind="throughput"
      title="Throughput"
      subtitle={`Requests per second on the same hourly geometry · ${data.window}`}
      answer={answer}
    >
      <Legend
        items={[
          { label: 'Requests/s', swatch: styles.swatchP95 },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Requests per second by hour, ${data.window}; missing buckets break the line.`}>
        <HatchPattern id={hatchId} />
        <text x={left + plotW} y={top - 5} textAnchor="end" className={styles.axisLabel}>
          Requests (req/s)
        </text>
        <text x={left + plotW} y={height - 4} textAnchor="end" className={styles.axisLabel}>
          Hour (UTC)
        </text>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={left + plotW} y1={y(tick)} y2={y(tick)} className={styles.gridLine} />
            <text x={left + plotW + 6} y={y(tick) + 3} textAnchor="start" className={styles.tick}>
              {fmtNum(tick)}
            </text>
          </g>
        ))}
        <line x1={left} x2={left} y1={top} y2={top + plotH} className={styles.axisLine} />
        <line x1={left} x2={left + plotW} y1={top + plotH} y2={top + plotH} className={styles.axisLine} />
        {points.map((point, index) =>
          !isNum(point.req_s) ? (
            <g key={`gap-${point.ts}`} data-gap-marker="true">
              <rect
                x={x(index) - band / 2}
                y={top}
                width={band}
                height={plotH}
                fill={`url(#${hatchId})`}
                className={styles.gapBand}
              />
              <text x={x(index)} y={top + plotH / 2 + 3} textAnchor="middle" className={styles.gapText}>
                GAP
              </text>
            </g>
          ) : null,
        )}
        <path data-series="req_s" d={d.trim()} className={styles.seriesReq} />
        {zeroIndex >= 0 ? (
          <g data-zero-point="true">
            <circle cx={x(zeroIndex)} cy={y(0)} r={3.5} className={styles.zeroRing} />
            <text x={x(zeroIndex)} y={y(0) - 8} textAnchor="middle" className={styles.markText}>
              0 measured
            </text>
          </g>
        ) : null}
        {breachIndex >= 0 && isNum(points[breachIndex]?.req_s) ? (
          <circle
            cx={x(breachIndex)}
            cy={y(points[breachIndex].req_s as number)}
            r={4}
            className={styles.breachPoint}
          />
        ) : null}
        {xTicks.map((point) => (
          <text key={point.ts} x={x(points.indexOf(point))} y={height - 18} textAnchor="middle" className={styles.tick}>
            {point.ts}
          </text>
        ))}
      </svg>
      <DataTable
        caption="Throughput by hour (req/s)"
        headers={['Time (UTC)', 'Traffic (req/s)', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

function SwimlaneChart({ data }: { data: EvidenceChartsData }) {
  const runs = data.runs;
  const width = 640;
  const height = 236;
  const left = 82;
  const right = 18;
  const top = 16;
  const bottom = 34;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const laneH = plotH / LANES.length;
  const maxStart = Math.max(
    10,
    ...runs.map((run) => {
      const start = isNum(run.start_min) ? run.start_min : 0;
      const duration = isNum(run.duration_min) ? run.duration_min : 0;
      return start + duration;
    }),
  );
  const maxMin = Math.ceil(maxStart / 20) * 20;
  const x = (minutes: number) => left + (Math.min(Math.max(minutes, 0), maxMin) / maxMin) * plotW;
  const ticks = LATENCY_TICKS.map((t) => Math.round(maxMin * t));
  const unknownRuns = runs.filter((run) => !isNum(run.duration_min));
  const counts = LANES.map((lane) => `${runs.filter((run) => run.lane === lane).length} ${lane}`).join(' · ');
  const answer = `${counts} · unknown duration draws a start marker only${
    unknownRuns.length ? ` (${unknownRuns.map((run) => run.id).join(', ')})` : ''
  }.`;

  const rows = runs.map((run) => [
    run.id,
    run.label,
    run.lane,
    isNum(run.start_min) ? fmtNum(run.start_min) : 'Missing',
    isNum(run.duration_min) ? fmtNum(run.duration_min) : 'Missing duration',
    isNum(run.duration_min) ? 'Recorded bar' : 'Unknown · marker only',
  ]);

  return (
    <ChartFrame
      kind="swimlane"
      title="Run swimlane"
      subtitle="Completed · running · queued · unknown by minutes since start"
      answer={answer}
    >
      <Legend
        items={[
          { label: 'Recorded duration', swatch: styles.swatchBar },
          { label: 'Planned (queued)', swatch: styles.swatchBarPlanned },
          { label: 'Start only (duration unknown)', swatch: styles.swatchMarker },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Run swimlane by lane: completed, running, queued, unknown. Unknown duration draws a start marker and no duration bar.">
        <text x={left} y={top - 4} className={styles.axisLabel}>
          Minutes since start (minutes)
        </text>
        {LANES.map((lane, laneIndex) => {
          const laneY = top + laneIndex * laneH;
          return (
            <g key={lane}>
              <line x1={left} x2={left + plotW} y1={laneY + laneH / 2} y2={laneY + laneH / 2} className={styles.gridLine} />
              <text x={8} y={laneY + laneH / 2 + 3} className={styles.laneLabel}>
                {lane.charAt(0).toUpperCase() + lane.slice(1)}
              </text>
            </g>
          );
        })}
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={x(tick)} x2={x(tick)} y1={top} y2={top + plotH} className={styles.gridLine} />
            <text x={x(tick)} y={height - 18} textAnchor="middle" className={styles.tick}>
              {tick}
            </text>
          </g>
        ))}
        <line x1={left} x2={left} y1={top} y2={top + plotH} className={styles.axisLine} />
        <line x1={left} x2={left + plotW} y1={top + plotH} y2={top + plotH} className={styles.axisLine} />

        {runs.map((run) => {
          const laneIndex = Math.max(0, LANES.indexOf(run.lane));
          const centerY = top + laneIndex * laneH + laneH / 2;
          const start = isNum(run.start_min) ? run.start_min : null;
          if (start === null) {
            return (
              <g key={run.id} data-run-id={run.id} data-start-unknown="true">
                <text x={left + 4} y={centerY + 4} className={styles.runUnknownText}>
                  {run.label} · start unknown · GAP · no bar
                </text>
              </g>
            );
          }
          const hasDuration = isNum(run.duration_min);
          if (!hasDuration) {
            const markerX = x(start);
            return (
              <g key={run.id} data-run-id={run.id} data-duration-unknown="true">
                <path
                  data-run-marker="true"
                  d={`M${markerX},${centerY - 5} L${markerX + 5},${centerY} L${markerX},${centerY + 5} L${markerX - 5},${centerY} Z`}
                  className={styles.runMarker}
                />
                <text x={markerX + 10} y={centerY + 4} className={styles.runUnknownText}>
                  {run.label} · duration unknown · GAP · no duration bar
                </text>
              </g>
            );
          }
          const duration = run.duration_min as number;
          const barY = centerY - 8;
          const barX = x(start);
          const barW = Math.max(4, x(start + duration) - barX);
          return (
            <g key={run.id} data-run-id={run.id}>
              <rect
                data-run-bar="true"
                x={barX}
                y={barY}
                width={barW}
                height={16}
                rx={2}
                className={run.lane === 'queued' ? styles.runBarPlanned : styles.runBar}
              />
              <text x={barX + 5} y={barY + 12} className={styles.runBarText}>
                {run.label}
              </text>
            </g>
          );
        })}
      </svg>
      <DataTable
        caption="Run swimlane by start and duration (minutes)"
        headers={['Run', 'Label', 'Lane', 'Start (min)', 'Duration (min)', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

function quotaLevel(used: number, cap: number): number {
  if (cap <= 0 || used <= 0) return 0;
  const ratio = used / cap;
  if (ratio <= 0.4) return 1;
  if (ratio <= 0.65) return 2;
  if (ratio <= 0.85) return 3;
  return 4;
}

const HEAT_LEVEL_CLASS = {
  0: styles.heatZero,
  1: styles.heatLevel1,
  2: styles.heatLevel2,
  3: styles.heatLevel3,
  4: styles.heatLevel4,
} as const;

function QuotaChart({ data }: { data: EvidenceChartsData }) {
  const cells = data.hourly_quota;
  const unit = cells[0]?.unit ?? 'calls';
  let peak: { value: number; cap: number; hour: string } | undefined;
  for (const cell of cells) {
    const value = readCell(cell.used, cell.state).value;
    if (value !== null && (!peak || value > peak.value)) peak = { value, cap: cell.cap, hour: cell.hour };
  }
  const answer = peak
    ? `Peak ${peak.value} of ${peak.cap} ${unit} at ${peak.hour}; missing hours show GAP and measured zero stays zero.`
    : 'No measured quota hours. Missing hours show GAP.';

  const rows = cells.map((cell) => [
    cell.hour,
    cellValue(readCell(cell.used, cell.state).value),
    String(cell.cap),
    cell.unit,
    stateText(cell.state, cell.used, '0 measured'),
  ]);

  return (
    <ChartFrame
      kind="quota"
      title="Hourly quota"
      subtitle={`Used of cap · ${data.quota_window}`}
      answer={answer}
    >
      <Legend
        items={[
          { label: 'Low', swatch: styles.swatchHeat1 },
          { label: 'Medium', swatch: styles.swatchHeat2 },
          { label: 'High', swatch: styles.swatchHeat3 },
          { label: 'Near cap', swatch: styles.swatchHeat4 },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <p className={styles.axisNote}>
        Hour (UTC) · used of cap ({unit} of cap)
      </p>
      <div className={styles.heatGrid} role="img" aria-label={`Hourly quota heatmap in ${unit} of cap; missing hours are GAP, measured zero is labeled 0 measured.`}>
        {cells.map((cell) => {
          const { missing, zero, value } = readCell(cell.used, cell.state);
          const level = missing || zero || value === null ? 0 : quotaLevel(value, cell.cap);
          const cellClass = missing
            ? styles.heatGap
            : zero
              ? HEAT_LEVEL_CLASS[0]
              : HEAT_LEVEL_CLASS[level as 1 | 2 | 3 | 4];
          const valueText = missing ? 'GAP' : zero ? '0 measured' : `${fmtNum(value as number)}/${cell.cap}`;
          return (
            <div
              key={cell.hour}
              className={`${styles.heatCell} ${cellClass}`}
              data-quota-hour={cell.hour}
              data-state={missing ? 'missing' : zero ? 'zero' : 'measured'}
              data-level={level}
            >
              <span className={styles.heatHour}>{cell.hour}</span>
              <span className={styles.heatValue}>{valueText}</span>
            </div>
          );
        })}
      </div>
      <DataTable
        caption={`Hourly quota (${unit} of cap)`}
        headers={['Hour (UTC)', `Used (${unit})`, `Cap (${unit})`, 'Unit', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

interface RankedBudget {
  row: RosterRow;
  ratio: number;
  missing: boolean;
  zero: boolean;
}

function BudgetsChart({ data }: { data: EvidenceChartsData }) {
  const ranked: RankedBudget[] = data.roster.map((row) => {
    const missing = !isNum(row.budget_used);
    const zero = !missing && row.budget_used === 0;
    const ratio =
      !missing && isNum(row.budget_used) && row.budget_limit > 0
        ? row.budget_used / row.budget_limit
        : -1;
    return { row, ratio, missing, zero };
  });
  ranked.sort((a, b) => b.ratio - a.ratio);
  const unit = data.roster[0]?.unit ?? 'calls';
  const answer = `Ranked by share of ${unit} limit used · ${ranked.length} harnesses · reset times in UTC; missing and zero stay distinct.`;

  const rows = ranked.map((item, index) => {
    const { row, missing, zero } = item;
    return [
      String(index + 1),
      row.name,
      cellValue(row.budget_used, 'measured zero'),
      String(row.budget_limit),
      row.unit,
      resetLabel(row.reset_utc),
      missing ? 'GAP (missing)' : zero ? 'measured zero' : 'Measured',
    ];
  });

  return (
    <ChartFrame
      kind="budgets"
      title="Ranked budgets"
      subtitle={`Share of limit used with UTC reset time · unit: ${unit}`}
      answer={answer}
    >
      <Legend
        items={[
          { label: 'Used share', swatch: styles.swatchBar },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <p className={styles.axisNote}>Budget used of limit (%) · reset time in UTC</p>
      <ol className={styles.budgetList}>
        {ranked.map(({ row, ratio, missing, zero }) => {
          const pct = missing ? 0 : Math.min(100, Math.max(0, Math.round(ratio * 100)));
          const valueText = missing
            ? `GAP · ${row.budget_limit} ${row.unit} limit`
            : zero
              ? `measured zero · 0 / ${row.budget_limit} ${row.unit}`
              : `${fmtNum(row.budget_used as number)} / ${row.budget_limit} ${row.unit} · ${pct}%`;
          return (
            <li key={row.name} className={styles.budgetRow} data-budget-row={row.name}>
              <span className={styles.budgetName}>{row.name}</span>
              <span className={styles.budgetTrack}>
                {missing ? (
                  <span className={styles.budgetGap}>GAP</span>
                ) : (
                  <i className={styles.budgetFill} style={{ width: `${pct}%` }} aria-hidden="true" />
                )}
              </span>
              <span className={styles.budgetValue}>{valueText}</span>
              <span className={styles.budgetMeta}>
                Resets {resetLabel(row.reset_utc)} · {row.state_note}
              </span>
            </li>
          );
        })}
      </ol>
      <DataTable
        caption={`Ranked budgets (${unit} of limit, reset UTC)`}
        headers={['Rank', 'Harness', 'Used', 'Limit', 'Unit', 'Reset (UTC)', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

function CalendarChart({ data }: { data: EvidenceChartsData }) {
  const hatchId = useHatchId('calendar');
  const cells = data.calendar_7x4;
  const width = 640;
  const height = 244;
  const left = 56;
  const top = 28;
  const cellW = 132;
  const cellH = 26;
  const byWeek = new Map<number, CalendarCell[]>();
  for (const cell of cells) {
    const list = byWeek.get(cell.week) ?? [];
    list.push(cell);
    byWeek.set(cell.week, list);
  }
  const weeks = Array.from(byWeek.keys()).sort((a, b) => a - b);
  const weekLabels = weeks.map((week) => {
    const monday = (byWeek.get(week) ?? []).find((cell) => cell.dow === 0) ?? byWeek.get(week)?.[0];
    return monday ? shortDate(monday.date) : `W${week + 1}`;
  });
  const missingCount = cells.filter((cell) => readCell(cell.count, cell.state).missing).length;
  const zeroCount = cells.filter((cell) => readCell(cell.count, cell.state).zero).length;
  const answer = `${weeks.length} weeks · ${cells.length} days · ${missingCount} missing GAP days · ${zeroCount} measured zero days · unit: events per day.`;

  const rows = cells.map((cell) => [
    cell.date,
    `W${cell.week + 1}`,
    DOWS[cell.dow] ?? cell.label,
    cellValue(readCell(cell.count, cell.state).value, '0 recorded'),
    stateText(cell.state, cell.count, '0 recorded'),
  ]);

  return (
    <ChartFrame
      kind="calendar"
      title="7×N activity calendar"
      subtitle={`Events per day · ${data.calendar_window}`}
      answer={answer}
    >
      <Legend
        items={[
          { label: '1–2 events', swatch: styles.swatchHeat1 },
          { label: '3–4 events', swatch: styles.swatchHeat2 },
          { label: '5+ events', swatch: styles.swatchHeat3 },
          { label: '0 recorded', swatch: styles.swatchZero },
          { label: 'GAP', swatch: styles.swatchGap },
        ]}
      />
      <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`7 by ${weeks.length} activity calendar in events per day; missing days are GAP and measured zero days say 0 recorded.`}>
        <HatchPattern id={hatchId} />
        <text x={left} y={top - 12} className={styles.axisLabel}>
          Day of week · week starting (UTC) · events per day
        </text>
        {DOWS.map((dow, index) => (
          <text key={dow} x={left - 8} y={top + index * cellH + cellH / 2 + 3} textAnchor="end" className={styles.tick}>
            {dow}
          </text>
        ))}
        {weeks.map((week, weekIndex) => (
          <text
            key={week}
            x={left + weekIndex * cellW + cellW / 2}
            y={top - 2}
            textAnchor="middle"
            className={styles.tick}
          >
            {weekLabels[weekIndex]}
          </text>
        ))}
        {cells.map((cell) => {
          const col = weeks.indexOf(cell.week);
          const x = left + col * cellW;
          const y = top + cell.dow * cellH;
          const { missing, zero, value } = readCell(cell.count, cell.state);
          const count = value ?? 0;
          const level = zero ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : 3;
          const levelClass = missing
            ? styles.calGap
            : zero
              ? styles.calZero
              : level === 1
                ? styles.calLevel1
                : level === 2
                  ? styles.calLevel2
                  : styles.calLevel3;
          const textClass = missing
            ? styles.calTextMissing
            : zero
              ? styles.calTextZero
              : level === 1
                ? styles.calTextLight
                : styles.calTextDark;
          const label = missing
            ? `${shortDate(cell.date)} · GAP`
            : zero
              ? `${shortDate(cell.date)} · 0 recorded`
              : `${shortDate(cell.date)} · ${fmtNum(count)}`;
          return (
            <g key={cell.date} data-calendar-date={cell.date} data-state={missing ? 'missing' : zero ? 'zero' : 'measured'}>
              <rect
                x={x}
                y={y}
                width={cellW - 2}
                height={cellH - 2}
                rx={2}
                className={levelClass}
                fill={missing ? `url(#${hatchId})` : undefined}
              />
              <text x={x + 5} y={y + cellH / 2 + 2} className={textClass}>
                {label}
              </text>
            </g>
          );
        })}
        <line x1={left} x2={left + weeks.length * cellW - 2} y1={top + 7 * cellH - 1} y2={top + 7 * cellH - 1} className={styles.axisLine} />
      </svg>
      <DataTable
        caption={`Activity calendar (${cells.length} days, events per day)`}
        headers={['Date', 'Week', 'Day', 'Count (events)', 'State']}
        rows={rows}
      />
    </ChartFrame>
  );
}

export interface V5ChartsProps {
  data?: EvidenceChartsData;
}

export function V5Charts({ data = EVIDENCE_CHARTS_EXAMPLE }: V5ChartsProps) {
  return (
    <section className={styles.section} data-testid="v5-charts" aria-label="Run evidence charts">
      <header className={styles.sectionHeader}>
        <h3 className={styles.sectionTitle}>Run evidence charts</h3>
        <p className={styles.sectionMeta}>
          charts-v5 contract · R4 dark tokens · offline example fixture · zero live readings · as
          of {data.as_of_utc} · {data.label}
        </p>
      </header>
      <div className={styles.grid}>
        <LatencyChart data={data} />
        <ThroughputChart data={data} />
        <SwimlaneChart data={data} />
        <QuotaChart data={data} />
        <BudgetsChart data={data} />
        <CalendarChart data={data} />
      </div>
    </section>
  );
}
