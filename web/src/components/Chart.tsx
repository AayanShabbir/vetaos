import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CHART_PALETTE } from '../tokens/palette';
import { HEAT_CSS, HEAT_STEPS, heatStep } from './deck/heat';
import chamferStyles from './chamfer.module.css';
import styles from './Chart.module.css';

export interface LineChartSpec {
  kind: 'line';
  label: string;
  unit?: string;
  times: number[];
  values: Array<number | null>;
  area?: boolean;
  digits?: number;
  accent?: string;
}

export interface SvgLineChartSpec {
  kind: 'svg-line';
  label: string;
  unit?: string;
  labels: string[];
  values: Array<number | null>;
  digits?: number;
  nice?: boolean;
  fill?: boolean;
  fillColor?: string;
  accent?: string;
}

export interface BarChartSpec {
  kind: 'bar';
  label: string;
  unit?: string;
  labels: string[];
  values: Array<number | null>;
  goal?: number;
  ticks?: number[];
  nice?: boolean;
  fill?: boolean;
  hideUnit?: boolean;
  lifeFocus?: boolean;
  highlightIndex?: number;
  accent?: string;
  hud?: boolean;
}

export interface BulletChartSpec {
  kind: 'bullet';
  label: string;
  value: number | null;
  target: number | null;
  unit?: string;
  digits?: number;
  accent?: string;
  hud?: boolean;
}

export interface HeatmapChartSpec {
  kind: 'heatmap';
  label: string;
  rows?: number;
  cols?: number;
  values: Array<number | null>;
  rowLabels?: string[];
  colLabels?: string[];
  start?: string | number;
}

export interface RingsChartSpec {
  kind: 'rings';
  rings: Array<{ label: string; value: number; goal: number; unit?: string }>;
}

export interface PriceChartSpec {
  kind: 'price';
  label: string;
  times: number[];
  values: Array<number | null>;
  prevClose?: number;
  accent?: string;
  fill?: string;
  digits?: number;
  ticks?: number[];
  tickLabel?: (ts: number) => string;
}

export type ChartSpec =
  | LineChartSpec
  | SvgLineChartSpec
  | BarChartSpec
  | BulletChartSpec
  | HeatmapChartSpec
  | RingsChartSpec
  | PriceChartSpec;

export interface ChartClassNames {
  frame?: string;
  plot?: string;
  rings?: string;
  ringValues?: string;
}

export interface ChartProps {
  id?: string;
  spec: ChartSpec;
  loading?: boolean;
  error?: string;
  className?: string;
  testId?: string;
  hideSummary?: boolean;
  classNames?: ChartClassNames;
}

declare global {
  interface Window {
    uPlot?: new (
      opts: Record<string, unknown>,
      data: unknown[],
      target: HTMLElement,
    ) => { destroy: () => void; width: number };
  }
}

// SVG charts take the theme's own ink, so they follow dark and light.
// Data is steel: ice is kept for what can be acted on.
const SERIES = 'var(--hv-status-working)';
const INK = 'var(--hv-text-primary)';
const MUTED = 'var(--hv-text-secondary)';
const GRID = 'var(--hv-card-border)';
const AXIS_FONT = "12px 'Geist Mono', ui-monospace, monospace";
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// uPlot draws on a canvas, which cannot read a CSS variable: take its value from the element.
function themeInk(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

let measureCtx: CanvasRenderingContext2D | null = null;

function formatNum(value: number | null | undefined, digits?: number): string {
  if (value == null || Number.isNaN(value)) return 'No data';
  const n = Number(value);
  const magnitude = Math.abs(n);
  if (magnitude >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (magnitude >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  const d = digits ?? (Number.isInteger(n) ? 0 : 1);
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function measureTextWidth(text: string): number {
  if (typeof document === 'undefined') return text.length * 7.2;
  if (!measureCtx) {
    try {
      measureCtx = document.createElement('canvas').getContext('2d');
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return text.length * 7.2;
  measureCtx.font = AXIS_FONT;
  return Math.ceil(measureCtx.measureText(String(text)).width);
}

function axisSize(values: Array<unknown> | null | undefined, floor = 48): number {
  let max = floor;
  if (!Array.isArray(values)) return max;
  for (const value of values) {
    const text = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value ?? '');
    max = Math.max(max, measureTextWidth(text) + 16);
  }
  return max;
}

function yTicks(min: number, max: number, count = 4): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(min + ((max - min) * i) / (count - 1));
  }
  return out;
}

function niceStep(span: number, count = 4): number {
  const raw = span / Math.max(1, count - 1);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  let step = 1;
  if (n > 5) step = 10;
  else if (n > 2) step = 5;
  else if (n > 1) step = 2;
  return step * pow;
}

function niceTickList(min: number, max: number, count = 5) {
  const step = niceStep(max - min, count);
  let end = Math.ceil((max - 1e-9) / step) * step;
  if (end <= min) end = min + step;
  const ticks: number[] = [];
  let guard = 0;
  for (let val = min; val <= end + step * 0.01 && guard < 12; val += step, guard += 1) {
    ticks.push(Math.round(val * 1000) / 1000);
  }
  return { max: end, ticks, step };
}

function plotBox(containerWidth: number, ySize: number, height = 168) {
  const width = Math.max(containerWidth, 240 + ySize);
  return { width, height, plotW: width - ySize, plotH: 112 };
}

function dateLabel(index: number, spec: HeatmapChartSpec): string {
  if (spec.colLabels?.[index]) return spec.colLabels[index];
  // No date was given, so none is made up: the columns are counted.
  if (!spec.start) return String(index + 1);
  const start = new Date(spec.start);
  const day = new Date(start.getTime());
  day.setDate(start.getDate() + index);
  return `${day.getMonth() + 1}/${day.getDate()}`;
}

function useContainerSize(ref: React.RefObject<HTMLDivElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 640, height: 168 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const nextW = el.clientWidth >= 32 ? el.clientWidth : null;
      const nextH = el.clientHeight > 80 ? el.clientHeight : null;
      if (nextW !== null || nextH !== null) {
        setSize((prev) => {
          const width = nextW ?? prev.width;
          const height = nextH ?? prev.height;
          return prev.width === width && prev.height === height ? prev : { width, height };
        });
      }
    };
    update();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [ref]);

  return size;
}

function useContainerWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  return useContainerSize(ref).width;
}

export function useFontsReady(): number {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts) return;
    let active = true;
    const bump = () => {
      if (active) setVersion((v) => v + 1);
    };
    if (fonts.status === 'loading' && fonts.ready) {
      void fonts.ready.then(bump, () => {});
    }
    fonts.addEventListener?.('loadingdone', bump);
    return () => {
      active = false;
      fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  return version;
}

function UPlotChart({ spec, classNames }: { spec: LineChartSpec | PriceChartSpec; classNames?: ChartClassNames }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<HTMLDivElement | null>(null);
  const readoutRef = useRef<HTMLDivElement | null>(null);
  const { width: containerWidth, height: containerHeight } = useContainerSize(frameRef);
  const fontsReady = useFontsReady();

  const known = spec.values.filter((v): v is number => v != null);
  const hasUPlot = typeof window !== 'undefined' && typeof window.uPlot === 'function';

  useEffect(() => {
    const plotEl = plotRef.current;
    const frameEl = frameRef.current;
    const currentKnown = spec.values.filter((v): v is number => v != null);
    if (!plotEl || !frameEl || !currentKnown.length || !hasUPlot || !window.uPlot) return;

    let chartInstance: { destroy: () => void } | null = null;
    const muted = themeInk(plotEl, '--hv-text-secondary', CHART_PALETTE.muted);
    const grid = themeInk(plotEl, '--hv-card-border', CHART_PALETTE.grid);

    if (spec.kind === 'line') {
      const min = Math.min(...currentKnown);
      const max = Math.max(...currentKnown);
      const preview = yTicks(min, max, 4).map((v) => formatNum(v, spec.digits));
      const ySize = axisSize(preview, 56);
      const box = plotBox(containerWidth, ySize);
      const accent = spec.accent || themeInk(plotEl, '--hv-status-working', CHART_PALETTE.appleGreen);
      const opts = {
        width: box.width,
        height: box.height,
        cursor: { show: true },
        legend: { show: false },
        padding: [8, 8, 0, 0],
        series: [
          {},
          {
            label: spec.label || 'Series',
            stroke: accent,
            fill: spec.area ? CHART_PALETTE.lineAreaFill : undefined,
            width: 1,
            spanGaps: false,
          },
        ],
        axes: [
          {
            stroke: muted,
            font: AXIS_FONT,
            grid: { show: false },
            ticks: { show: false },
            size: (_u: unknown, values: unknown[]) => axisSize(values, 28),
          },
          {
            stroke: muted,
            font: AXIS_FONT,
            label: spec.unit || '',
            labelSize: 28,
            labelFont: AXIS_FONT,
            gap: 8,
            grid: { stroke: grid, width: 1 },
            size: (_u: unknown, values: unknown[]) => axisSize(values, ySize),
            splits: (_u: unknown, _idx: number, lo: number, hi: number) => yTicks(lo, hi, 4),
            values: (_u: unknown, vals: number[]) =>
              vals.map((v) => formatNum(v, spec.digits)),
          },
        ],
      };
      chartInstance = new window.uPlot(opts, [spec.times, spec.values.slice()], plotEl);
    } else {
      const height = frameEl.clientHeight || 200;
      if (containerWidth < 32 || height < 80) return;
      const digits = spec.digits ?? 2;
      const prevClose = spec.prevClose;
      const prev = spec.values.map(() => prevClose ?? null);
      const yPreview = [...currentKnown, ...(prevClose == null ? [] : [prevClose])];
      const ySize = axisSize(
        yPreview.map((v) => `$${Number(v).toFixed(digits)}`),
        56,
      );
      const accent = spec.accent || CHART_PALETTE.appleGreen;
      const fill = spec.fill || CHART_PALETTE.priceUpFill;
      const formatTick = (ts: number) => {
        if (spec.tickLabel) return spec.tickLabel(ts);
        return new Date(ts * 1000).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'America/New_York',
        });
      };
      const opts = {
        width: containerWidth,
        height,
        cursor: { show: true, x: true, y: true, points: { show: true, size: 5, fill: accent, stroke: accent } },
        legend: { show: false },
        padding: [12, 8, 0, 24],
        series: [
          {},
          { label: spec.label || 'Price', stroke: accent, fill, width: 1, points: { show: false }, spanGaps: false },
          {
            label: 'Previous close',
            stroke: CHART_PALETTE.prevCloseStroke,
            width: 1,
            dash: [4, 4],
            points: { show: false },
            spanGaps: true,
          },
        ],
        axes: [
          {
            stroke: muted,
            font: AXIS_FONT,
            grid: { show: false },
            ticks: { stroke: muted, size: 4, width: 1 },
            size: 28,
            space: 72,
            splits: spec.ticks ? () => spec.ticks : undefined,
            values: (_u: unknown, vals: number[]) => vals.map(formatTick),
          },
          {
            side: 1,
            stroke: muted,
            font: AXIS_FONT,
            grid: { stroke: grid, width: 1 },
            ticks: { show: false },
            size: ySize,
            gap: 8,
            values: (_u: unknown, vals: Array<number | null>) =>
              vals.map((v) => (v == null ? '' : `$${Number(v).toFixed(digits)}`)),
          },
        ],
        hooks: {
          setCursor: [
            (u: {
              cursor: { idx: number | null; left?: number; top?: number };
              data: [number[], Array<number | null>];
              width: number;
            }) => {
              const readout = readoutRef.current;
              if (!readout) return;
              const idx = u.cursor.idx;
              const price = idx == null ? null : u.data[1][idx];
              const ts = idx == null ? null : u.data[0][idx];
              if (price == null || ts == null) {
                readout.textContent = '';
                readout.style.opacity = '0';
                return;
              }
              readout.style.opacity = '1';
              readout.textContent = `$${Number(price).toFixed(digits)}  ${formatTick(ts)}`;
              let left = (u.cursor.left || 0) + 12;
              const top = Math.max(8, (u.cursor.top || 0) - 32);
              if (left > u.width - 160) left = Math.max(8, (u.cursor.left || 0) - 148);
              readout.style.left = `${left}px`;
              readout.style.top = `${top}px`;
            },
          ],
        },
      };
      chartInstance = new window.uPlot(opts, [spec.times, spec.values.slice(), prev], plotEl);
    }

    return () => {
      chartInstance?.destroy();
    };
  }, [containerWidth, containerHeight, fontsReady, hasUPlot, spec]);

  return (
    <div ref={frameRef} className={[styles.frame, classNames?.frame ?? ''].filter(Boolean).join(' ')}>
      <div
        ref={plotRef}
        className={[styles.plot, classNames?.plot ?? ''].filter(Boolean).join(' ')}
        role="img"
        aria-label={spec.label || (spec.kind === 'price' ? 'Price' : 'Time series')}
      >
        {!known.length ? (
          <p className={styles.empty}>No data for {spec.label || 'this series'}.</p>
        ) : !hasUPlot ? (
          <p className={styles.empty}>Chart did not load. Reload the page.</p>
        ) : null}
      </div>
      {spec.kind === 'price' ? (
        <div ref={readoutRef} className={styles.readout} aria-live="polite" />
      ) : null}
    </div>
  );
}

function SvgLineChart({ spec, classNames }: { spec: SvgLineChartSpec; classNames?: ChartClassNames }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { width: containerWidth, height: containerHeight } = useContainerSize(frameRef);
  useFontsReady();
  const digits = spec.digits ?? 1;
  const known = spec.values.filter((v): v is number => v != null);

  if (!known.length) {
    return (
      <div ref={frameRef} className={[styles.frame, classNames?.frame ?? ''].filter(Boolean).join(' ')}>
        <p className={styles.empty}>No data for {spec.label || 'this series'}.</p>
      </div>
    );
  }

  const dataMin = Math.min(...known);
  const dataMax = Math.max(...known);
  const span = dataMax - dataMin || 1;
  let min = dataMin - span * 0.12;
  let max = dataMax + span * 0.12;
  if (spec.nice) {
    const step = niceStep(max - min, 4);
    min = Math.floor(min / step) * step;
    max = Math.ceil(max / step) * step;
    if (max === min) max = min + step;
  }
  const height = spec.fill && containerHeight > 80 ? containerHeight : 168;
  const tickNums: number[] = [];
  const tickStep = niceStep(max - min, 4);
  for (let tick = min, guard = 0; tick <= max + tickStep * 0.01 && guard < 8; tick += tickStep, guard += 1) {
    tickNums.push(Math.round(tick * 1000) / 1000);
  }
  const ySize = axisSize([...tickNums.map((v) => formatNum(v, digits)), spec.unit || 'lb'], 48);
  const width = Math.max(containerWidth, 240);
  const padL = ySize;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const plotW = Math.max(32, width - padL - padR);
  const plotH = Math.max(32, height - padT - padB);
  const xAt = (i: number) =>
    spec.values.length <= 1 ? padL + plotW / 2 : padL + (i / (spec.values.length - 1)) * plotW;
  const yAt = (v: number) => padT + plotH - ((v - min) / (max - min)) * plotH;

  const maxLabels = Math.max(2, Math.floor(plotW / 64));
  const count = Math.min(spec.values.length, maxLabels);
  const labelIndexes: number[] = [];
  for (let n = 0; n < count; n += 1) {
    labelIndexes.push(Math.round((n * (spec.values.length - 1)) / Math.max(1, count - 1)));
  }

  let line = '';
  let area = '';
  let drawing = false;
  let lastIndex = -1;
  spec.values.forEach((value, idx) => {
    if (value == null) {
      // Each stretch between two gaps is closed on the base line, or the fill runs across the gap.
      if (drawing) area += `L${xAt(lastIndex)} ${padT + plotH} Z `;
      drawing = false;
      return;
    }
    lastIndex = idx;
    const x = xAt(idx);
    const y = yAt(value);
    line += `${drawing ? 'L' : 'M'}${x} ${y} `;
    if (!drawing) area += `M${x} ${padT + plotH} L${x} ${y} `;
    else area += `L${x} ${y} `;
    drawing = true;
  });
  if (drawing) area += `L${xAt(lastIndex)} ${padT + plotH} Z`;

  return (
    <div ref={frameRef} className={[styles.frame, classNames?.frame ?? ''].filter(Boolean).join(' ')}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label={`${spec.label || 'Line chart'}${spec.unit ? `, ${spec.unit}` : ''}`}
      >
        {tickNums.map((val) => {
          const y = yAt(val);
          return (
            <Fragment key={val}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke={GRID} />
              <text
                x={padL - 8}
                y={y + 4}
                fill={MUTED}
                textAnchor="end"
                fontSize="12"
              >
                {formatNum(val, digits)}
              </text>
            </Fragment>
          );
        })}
        {labelIndexes.map((index, order) => {
          const label = spec.labels[index];
          if (label == null) return null;
          const anchor = order === 0 ? 'start' : order === labelIndexes.length - 1 ? 'end' : 'middle';
          const x = order === 0 ? padL : order === labelIndexes.length - 1 ? width - padR : xAt(index);
          return (
            <text
              key={`${label}-${index}`}
              x={x}
              y={height - 8}
              fill={MUTED}
              textAnchor={anchor}
              fontSize="12"
            >
              {label}
            </text>
          );
        })}
        <path d={area.trim()} fill={spec.fillColor || CHART_PALETTE.svgLineAreaFill} stroke="none" />
        <path
          d={line.trim()}
          fill="none"
          stroke={spec.accent || SERIES}
          strokeWidth="1"
        />
        {lastIndex >= 0 && spec.values[lastIndex] != null ? (
          <rect
            x={xAt(lastIndex) - 2.5}
            y={yAt(spec.values[lastIndex]!) - 2.5}
            width="5"
            height="5"
            fill={spec.accent || SERIES}
          />
        ) : null}
      </svg>
    </div>
  );
}

function BarChart({ spec, classNames }: { spec: BarChartSpec; classNames?: ChartClassNames }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { width: containerWidth, height: containerHeight } = useContainerSize(frameRef);
  useFontsReady();
  const { labels, values, unit = '' } = spec;

  let min = 0;
  let max = 0;
  for (const v of values) {
    if (v != null) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  if (min === max) max = 1;
  if (spec.lifeFocus) max = Math.max(8, Math.ceil(max / 2) * 2);
  if (spec.goal != null && !spec.lifeFocus) max = Math.max(max, Number(spec.goal));

  const plotHeight = spec.fill && containerHeight > 80 ? containerHeight : 168;
  const padB = 36;
  const padT = spec.hideUnit ? 12 : 20;
  const room = plotHeight - padT - padB;
  const tickCount = room < 96 ? 3 : room < 140 ? 4 : 5;
  let tickNums = spec.lifeFocus ? [0, 2, 4, 6, 8] : yTicks(min, max, 4);
  if (spec.ticks && !spec.lifeFocus) {
    tickNums = spec.ticks.slice();
    max = Math.max(max, tickNums[tickNums.length - 1] ?? max);
    min = Math.min(min, tickNums[0] ?? min);
  } else if (spec.nice && !spec.lifeFocus) {
    const nice = niceTickList(0, max, tickCount);
    max = nice.max;
    tickNums = nice.ticks;
  }

  const ticks = tickNums.map((v) => formatNum(v, 0));
  const ySize = axisSize([...ticks, spec.hideUnit ? '' : unit || 'min'], 40);
  const box = plotBox(containerWidth, ySize, plotHeight);
  const { width, height } = box;
  const padL = ySize;
  const padR = 8;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const gap = 8;
  const cellW = plotW / Math.max(1, labels.length);
  const barW = spec.lifeFocus
    ? Math.min(48, cellW - 8)
    : (plotW - gap * (labels.length - 1)) / Math.max(1, labels.length);
  const position = (value: number) => padT + plotH - ((value - min) / (max - min)) * plotH;

  return (
    <div ref={frameRef} className={[styles.frame, classNames?.frame ?? ''].filter(Boolean).join(' ')}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${spec.label || 'Bar chart'}${unit ? `, ${unit}` : ''}`}
      >
        {(spec.lifeFocus ? [0, 2, 4, 6, 8] : tickNums).map((tick) => {
          const y = position(tick);
          return (
            <g key={tick}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke={GRID} />
              <text
                x={padL - 8}
                y={y + 4}
                fill={MUTED}
                textAnchor="end"
                fontSize="12"
              >
                {formatNum(tick, 0)}
              </text>
            </g>
          );
        })}
        {labels.map((label, i) => {
          const value = values[i];
          const x = spec.lifeFocus ? padL + i * cellW + (cellW - barW) / 2 : padL + i * (barW + gap);
          const h = value == null ? 0 : Math.max(value === 0 ? 2 : 0, Math.abs(position(value) - position(0)));
          return (
            <g key={`${label}-${i}`}>
              <text
                x={x + barW / 2}
                y={height - 22}
                fill={MUTED}
                textAnchor="middle"
                fontSize="12"
              >
                {label}
              </text>
              {value == null ? (
                <>
                  <line
                    x1={x + 4}
                    x2={x + barW - 4}
                    y1={position(0)}
                    y2={position(0)}
                    stroke={MUTED}
                    strokeWidth="1"
                  />
                  <text
                    x={x + barW / 2}
                    y={height - 6}
                    fill={MUTED}
                    textAnchor="middle"
                    fontSize="12"
                  >
                    no data
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={x}
                    y={value < 0 ? position(0) : position(0) - h}
                    width={barW}
                    height={h}
                    fill={spec.accent || SERIES}
                    fillOpacity={
                      spec.lifeFocus
                        ? '0.7'
                        : typeof spec.highlightIndex === 'number' && i !== spec.highlightIndex
                          ? '0.42'
                          : '1'
                    }
                  />
                  {spec.lifeFocus ? (
                    <text
                      x={x + barW / 2}
                      y={position(value) - 5}
                      fill={INK}
                      textAnchor="middle"
                      fontSize="12"
                    >
                      {formatNum(value, 1)}
                    </text>
                  ) : null}
                </>
              )}
            </g>
          );
        })}
        {spec.goal != null && !spec.lifeFocus ? (
          <line
            x1={padL}
            x2={width - padR}
            y1={position(Number(spec.goal))}
            y2={position(Number(spec.goal))}
            stroke={MUTED}
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        ) : null}
      </svg>
    </div>
  );
}

function BulletChart({ spec }: { spec: BulletChartSpec }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const containerWidth = useContainerWidth(frameRef);
  const width = Math.max(containerWidth, 240);
  const max = Math.max(spec.target || 0, spec.value || 0, 1);
  const track = width - 16;
  const unit = spec.unit ? ` ${spec.unit}` : '';
  const valueLabel = spec.value == null ? 'No data' : `${formatNum(spec.value, spec.digits)}${unit}`;
  const targetLabel = spec.target == null ? 'No target' : `${formatNum(spec.target, spec.digits)}${unit}`;

  if (spec.hud) {
    const pct = spec.value == null ? 0 : Math.min(100, Math.max(0, (spec.value / max) * 100));
    const targetPct = spec.target == null ? null : Math.min(100, Math.max(0, (spec.target / max) * 100));
    const summaryText = `${valueLabel} / ${targetLabel}${spec.target && spec.value != null ? ` · ${Math.round((spec.value / spec.target) * 100)}%` : ''}`;
    return (
      <div
        ref={frameRef}
        className={`${styles.frame} ${styles.hudBullet}`}
        role="img"
        aria-label={`${spec.label || 'Bullet'}: ${summaryText}`}
      >
        <div className={styles.hudBulletLabel}>{summaryText}</div>
        <div className={styles.hudBulletBar}>
          <div className={styles.hudBulletTrack}>
            {spec.value != null && pct > 0 ? (
              <div
                className={styles.hudBulletFill}
                style={{ width: `${pct}%`, background: spec.accent || SERIES }}
              />
            ) : null}
          </div>
          {targetPct != null ? (
            <span className={styles.hudBulletTarget} style={{ left: `${targetPct}%` }} />
          ) : null}
        </div>
      </div>
    );
  }

  const svgH = 72;
  const fillW = spec.value == null ? 0 : spec.value === 0 ? 0 : Math.max(4, (spec.value / max) * track);

  return (
    <div ref={frameRef} className={styles.frame}>
      <svg viewBox={`0 0 ${width} ${svgH}`} width="100%" height={svgH} role="img" aria-label={spec.label || 'Bullet'}>
        <rect x="8" y="28" width={track} height="10" fill={GRID} />
        {spec.value != null && fillW > 0 ? (
          <rect
            x="8"
            y="28"
            width={fillW}
            height="10"
            fill={spec.accent || SERIES}
          />
        ) : null}
        {spec.target != null ? (
          <line
            x1={8 + (spec.target / max) * track}
            x2={8 + (spec.target / max) * track}
            y1="22"
            y2="44"
            stroke={INK}
            strokeWidth="2"
          />
        ) : null}
        <text x="8" y="16" fill={INK} fontSize="12">
          {`${valueLabel} / ${targetLabel}${spec.target && spec.value != null ? ` · ${Math.round((spec.value / spec.target) * 100)}%` : ''}`}
        </text>
      </svg>
    </div>
  );
}

/** One reading for each cell of the grid. The drawing and its words both count these. */
function heatCells(spec: HeatmapChartSpec): { rows: number; cols: number; cells: Array<number | null> } {
  const rows = spec.rows || 5;
  const cols = spec.cols || 7;
  return { rows, cols, cells: readings(spec.values ?? [], rows * cols) };
}

/** Exactly `count` readings. One that is absent, or is not a number, is missing. */
function readings(values: ReadonlyArray<number | null>, count: number): Array<number | null> {
  return Array.from({ length: count }, (_, i) => {
    const value = values[i];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  });
}

function HeatmapChart({ spec }: { spec: HeatmapChartSpec }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const containerWidth = useContainerWidth(frameRef);
  const { rows, cols, cells } = heatCells(spec);
  const rowLabels = spec.rowLabels || WEEKDAYS.slice(0, rows);
  const labelW = 40;
  const width = Math.max(containerWidth, 240);
  const cell = Math.max(24, Math.floor((width - labelW - 8) / cols));
  const height = 20 + rows * (cell + 4) + 8;
  const known = cells.filter((v): v is number => v != null);
  const max = known.length ? Math.max(...known) : 1;

  return (
    <div ref={frameRef} className={`${styles.frame} ${styles.heat}`}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={spec.label || 'Heatmap'}>
        {Array.from({ length: cols }, (_, i) => (
          <text
            key={`c-${i}`}
            x={labelW + i * cell + cell / 2}
            y={12}
            fill={MUTED}
            textAnchor="middle"
            fontSize="12"
          >
            {dateLabel(i, spec)}
          </text>
        ))}
        {Array.from({ length: rows }, (_, i) => (
          <text
            key={`r-${i}`}
            x={0}
            y={20 + i * cell + cell / 2}
            fill={MUTED}
            fontSize="12"
          >
            {rowLabels[i] || ''}
          </text>
        ))}
        {cells.map((value, i) => {
          const x = labelW + (i % cols) * cell;
          const y = 20 + Math.floor(i / cols) * cell;
          // Missing is an empty dashed cell: beside the lowest shade, another dark fill reads as a low value.
          const look =
            value == null
              ? { x: x + 0.5, y: y + 0.5, width: cell - 5, height: cell - 5, className: styles.cellEmpty }
              : { x, y, width: cell - 4, height: cell - 4, fill: HEAT_CSS[heatStep(value, max)] ?? GRID };
          return (
            <rect key={`cell-${i}`} {...look}>
              <title>{`${rowLabels[Math.floor(i / cols)] || ''} ${dateLabel(i % cols, spec)}: ${value == null ? 'No data' : formatNum(value, 0)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={`${styles.swatch} ${styles.swatchEmpty}`} />
          No data
        </span>
        <span className={styles.legendItem}>
          <span className={styles.swatch} style={{ background: HEAT_CSS[1] }} />
          Low
        </span>
        <span className={styles.legendItem}>
          <span className={styles.swatch} style={{ background: HEAT_CSS[HEAT_STEPS] }} />
          High
        </span>
      </div>
    </div>
  );
}

/** Progress toward each goal, one flat bar per ring, in the order of the list beside it. */
function RingsChart({ spec, classNames }: { spec: RingsChartSpec; classNames?: ChartClassNames }) {
  return (
    <div className={[styles.frame, styles.rings, classNames?.frame ?? '', classNames?.rings ?? ''].filter(Boolean).join(' ')}>
      <svg
        className={styles.ringBars}
        viewBox="0 0 100 96"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        role="img"
        aria-label="Activity rings"
      >
        {spec.rings.slice(0, 3).map((ring, index) => (
          <g key={ring.label}>
            <rect className={styles.ringTrack} x="0" y={index * 32 + 12} width="100" height="8" />
            <rect
              className={styles.ringFill}
              x="0"
              y={index * 32 + 12}
              width={ring.goal ? Math.min(ring.value / ring.goal, 1) * 100 : 0}
              height="8"
            />
          </g>
        ))}
      </svg>
      <ul className={[styles.ringValues, classNames?.ringValues ?? ''].filter(Boolean).join(' ')}>
        {spec.rings.map((ring) => (
          <li key={ring.label}>
            {`${ring.label} ${formatNum(ring.value, 0)} / ${formatNum(ring.goal, 0)}${ring.unit ? ` ${ring.unit}` : ''}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Says when the newest reading is missing, so that an older one does not pass for it. */
function lag(values: ReadonlyArray<number | null>): string {
  let back = 0;
  while (back < values.length && values[values.length - 1 - back] == null) back += 1;
  if (back === 0 || back === values.length) return '';
  return `, ${back} reading${back === 1 ? '' : 's'} ago`;
}

function buildSummaryText(spec: ChartSpec): string {
  switch (spec.kind) {
    case 'line': {
      let latest: number | null = null;
      let missing = 0;
      const values = readings(spec.values, spec.times.length);
      for (const v of values) {
        if (v == null) missing += 1;
        else latest = v;
      }
      const unit = spec.unit ? ` ${spec.unit}` : '';
      return `${spec.label || 'Series'}: latest ${formatNum(latest, spec.digits)}${unit}${lag(values)}. ${missing} missing interval${missing === 1 ? '' : 's'}, shown as gaps.`;
    }
    case 'svg-line': {
      let latest: number | null = null;
      for (const v of spec.values) if (v != null) latest = v;
      return `${spec.label || 'Series'}: latest ${formatNum(latest, spec.digits)}${spec.unit ? ` ${spec.unit}` : ''}${lag(spec.values)}.`;
    }
    case 'bar': {
      const unit = spec.unit || '';
      const parts = spec.labels.map(
        (label, i) =>
          `${label} ${spec.values[i] == null ? 'No data' : `${formatNum(spec.values[i], 0)}${unit ? ` ${unit}` : ''}`}`,
      );
      return `${spec.label || 'Bars'}${unit ? ` (${unit})` : ''}, zero baseline. ${parts.join('; ')}.`;
    }
    case 'bullet': {
      const unit = spec.unit ? ` ${spec.unit}` : '';
      const val = spec.value == null ? 'No data' : `${formatNum(spec.value, spec.digits)}${unit}`;
      const tgt = spec.target == null ? '—' : `${formatNum(spec.target, spec.digits)}${unit}`;
      return `${spec.label || 'Bullet'}: ${val} of ${tgt}.`;
    }
    case 'heatmap': {
      const { cells } = heatCells(spec);
      const missing = cells.filter((v) => v == null).length;
      const knownCount = cells.length - missing;
      return `${spec.label || 'Heatmap'}: ${knownCount} filled cells, ${missing} missing. A stronger shade is higher. ${spec.rowLabels ? 'Names' : 'Weekdays'} label the rows. ${spec.colLabels ? 'Names' : spec.start ? 'Dates' : 'Numbers'} label the columns.`;
    }
    case 'rings': {
      return `${spec.rings
        .map((r) => `${r.label} ${formatNum(r.value, 0)} of ${formatNum(r.goal, 0)}${r.unit ? ` ${r.unit}` : ''}`)
        .join('. ')}.`;
    }
    case 'price': {
      let latest: number | null = null;
      const values = readings(spec.values, spec.times.length);
      for (const v of values) if (v != null) latest = v;
      const digits = spec.digits ?? 2;
      return `${spec.label || 'Price'}: latest ${latest == null ? 'No data' : Number(latest).toFixed(digits)}${lag(values)}. Previous close ${spec.prevClose == null ? 'No data' : Number(spec.prevClose).toFixed(digits)}.`;
    }
  }
}

export function Chart({
  id,
  spec,
  loading = false,
  error,
  className,
  testId,
  hideSummary = false,
  classNames,
}: ChartProps) {
  if (loading) {
    return (
      <div id={id} className={[styles.host, className ?? ''].filter(Boolean).join(' ')} data-testid={testId}>
        <span className={chamferStyles.skeleton} style={{ width: '100%', height: '140px' }} />
      </div>
    );
  }

  if (error) {
    return (
      <div id={id} className={[styles.host, className ?? ''].filter(Boolean).join(' ')} data-testid={testId}>
        <p className={styles.empty} role="alert">
          {error}
        </p>
      </div>
    );
  }

  return (
    <div id={id} className={[styles.host, className ?? ''].filter(Boolean).join(' ')} data-testid={testId}>
      {(spec.kind === 'line' || spec.kind === 'price') && <UPlotChart spec={spec} classNames={classNames} />}
      {spec.kind === 'svg-line' && <SvgLineChart spec={spec} classNames={classNames} />}
      {spec.kind === 'bar' && <BarChart spec={spec} classNames={classNames} />}
      {spec.kind === 'bullet' && <BulletChart spec={spec} />}
      {spec.kind === 'heatmap' && <HeatmapChart spec={spec} />}
      {spec.kind === 'rings' && <RingsChart spec={spec} classNames={classNames} />}
      {!hideSummary ? <p className={styles.summary}>{buildSummaryText(spec)}</p> : null}
    </div>
  );
}
