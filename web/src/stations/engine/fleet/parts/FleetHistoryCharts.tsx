import { useEffect, useMemo, useRef, useState } from 'react';
import { useFontsReady } from '../../../../components/Chart';
import { FLEET_DEMO_HISTORY } from '../../../../data/engine';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { CHART_PALETTE } from '../../../../tokens/palette';
import styles from '../EngineFleetView.module.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const GATE_GRID_TICKS = [0, 5, 10, 15, 20, 25] as const;
const GATE_COLORS = [
  CHART_PALETTE.fleetLatencyActive,
  CHART_PALETTE.fleetGatesUnverified,
  CHART_PALETTE.fleetGatesBlocked,
] as const;

export interface FleetHistoryChartsProps {
  allHarnesses: HarnessProvenance[];
  selectedHarnessId: string;
  hidden: boolean;
}

export function FleetHistoryCharts({
  allHarnesses,
  selectedHarnessId,
  hidden,
}: FleetHistoryChartsProps) {
  const lineHostRef = useRef<HTMLDivElement | null>(null);
  const barHostRef = useRef<HTMLDivElement | null>(null);
  const fontsReady = useFontsReady();
  const [lineSize, setLineSize] = useState({ width: 0, height: 0 });
  const [barSize, setBarSize] = useState({ width: 320, height: 120 });

  const selectedIndex = Math.max(
    0,
    allHarnesses.findIndex((h) => h.id === selectedHarnessId),
  );

  const latency = useMemo(
    () =>
      allHarnesses.map((h, i) => {
        const base = Number.parseFloat(h.sampleLatency) || 20;
        return FLEET_DEMO_HISTORY.hours.map((_, j) =>
          Math.max(
            0,
            base +
              Math.sin(j / 6 + i) * 2 +
              Math.sin(j / 13 + i * 2) * 1.5 +
              Math.sin(j * 0.7 + i) * 0.35,
          ),
        );
      }),
    [allHarnesses],
  );

  useEffect(() => {
    const lineEl = lineHostRef.current;
    const barEl = barHostRef.current;
    if (typeof ResizeObserver !== 'function') return undefined;

    const updateLine = () => {
      if (!lineEl) return;
      const w = Math.floor(lineEl.clientWidth);
      const h = Math.max(100, Math.floor(lineEl.clientHeight));
      if (w > 0) {
        setLineSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    const updateBar = () => {
      if (!barEl) return;
      const w = Math.floor(barEl.clientWidth);
      const h = Math.max(100, Math.floor(barEl.clientHeight));
      if (w > 0) {
        setBarSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    updateLine();
    updateBar();

    const ro = new ResizeObserver(() => {
      updateLine();
      updateBar();
    });
    if (lineEl) ro.observe(lineEl);
    if (barEl) ro.observe(barEl);

    return () => ro.disconnect();
  }, [hidden]);

  useEffect(() => {
    const host = lineHostRef.current;
    if (hidden || !host || lineSize.width <= 0 || typeof window === 'undefined' || !window.uPlot) {
      return undefined;
    }

    host.replaceChildren();
    const series: Record<string, unknown>[] = [
      {},
      ...latency.map((_, i) => ({
        stroke:
          i === selectedIndex
            ? CHART_PALETTE.fleetLatencyActive
            : CHART_PALETTE.fleetLatencyMuted,
        width: i === selectedIndex ? 2 : 1,
        points: { show: false },
      })),
    ];

    const chart = new window.uPlot(
      {
        width: lineSize.width,
        height: Math.max(100, lineSize.height),
        legend: { show: false },
        cursor: { show: false },
        scales: {
          x: { time: false, range: [0, 24] },
          y: {
            range: (_u: unknown, _lo: number, hi: number) => [0, Math.ceil(hi / 20) * 20],
          },
        },
        series,
        axes: [
          {
            stroke: CHART_PALETTE.muted,
            font: '12px Geist Mono, monospace',
            size: 24,
            grid: { show: false },
            splits: () => [0, 6, 12, 18, 24],
            values: (_u: unknown, values: number[]) =>
              values.map((v) => String(v).padStart(2, '0')),
          },
          {
            stroke: CHART_PALETTE.muted,
            font: '12px Geist Mono, monospace',
            size: 32,
            grid: { stroke: CHART_PALETTE.grid, width: 1 },
          },
        ],
      },
      [FLEET_DEMO_HISTORY.hours, ...latency],
      host,
    );

    return () => {
      chart.destroy();
    };
  }, [fontsReady, hidden, latency, lineSize.height, lineSize.width, selectedIndex]);

  const barW = barSize.width || 320;
  const barH = Math.max(100, barSize.height || 120);
  const left = 30;
  const bottom = 24;
  const top = 8;
  const maxVal = 25;
  const ph = Math.max(20, barH - top - bottom);
  const pw = Math.max(40, barW - left - 8);
  const cell = pw / 7;

  return (
    <div id="fleet-history" className={`fleet-history ${styles.fleetHistory}`} hidden={hidden}>
      <section className={`fleet-chart-panel ${styles.chartPanel}`}>
        <header>
          <h2>Latency · last 24h</h2>
          <span>ms</span>
        </header>
        <div
          id="fleet-latency-chart"
          ref={lineHostRef}
          className={`fleet-chart ${styles.fleetChart}`}
          role="img"
          aria-label="Demo latency over 24 hours in milliseconds, by harness"
        />
      </section>
      <section className={`fleet-chart-panel ${styles.chartPanel}`}>
        <header>
          <h2>Gate outcomes · 7 days</h2>
          <span>runs</span>
        </header>
        <div className={`fleet-chart-legend ${styles.chartLegend}`}>
          <span>● Verified</span>
          <span>● Unverified</span>
          <span>● Blocked</span>
        </div>
        <div
          id="fleet-gates-chart"
          ref={barHostRef}
          className={`fleet-chart ${styles.fleetChart}`}
          role="img"
          aria-label="Demo gate outcomes by day in runs, stacked from zero"
        >
          <svg width={barW} height={barH} viewBox={`0 0 ${barW} ${barH}`}>
            {GATE_GRID_TICKS.map((v) => {
              const y = top + ph * (1 - v / maxVal);
              return (
                <g key={v}>
                  <line x1={left} x2={barW - 8} y1={y} y2={y} stroke={CHART_PALETTE.grid} />
                  <text
                    x={left - 6}
                    y={y + 3}
                    fill={CHART_PALETTE.muted}
                    textAnchor="end"
                    fontSize="12"
                    fontFamily="monospace"
                  >
                    {v}
                  </text>
                </g>
              );
            })}
            {WEEKDAYS.map((day, i) => {
              const x = left + cell * i + cell * 0.2;
              const w = cell * 0.6;
              let offset = 0;
              return (
                <g key={day}>
                  {FLEET_DEMO_HISTORY.outcomes.map((values, j) => {
                    const h = (ph * (values[i] ?? 0)) / maxVal;
                    offset += h;
                    return (
                      <rect
                        key={j}
                        x={x}
                        y={top + ph - offset}
                        width={w}
                        height={h}
                        fill={GATE_COLORS[j]}
                      />
                    );
                  })}
                  <text
                    x={x + w / 2}
                    y={barH - 5}
                    fill={CHART_PALETTE.muted}
                    textAnchor="middle"
                    fontSize="12"
                    fontFamily="monospace"
                  >
                    {day}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    </div>
  );
}
