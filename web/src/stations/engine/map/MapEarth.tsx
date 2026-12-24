import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Btn, Meta } from '../../../components/kit/kit';
import type { ThreeModuleLike } from '../../../shell/solar/solarScene';
import { createEarthScene, type EarthScene } from './earthScene';
import { arcPath, blendView, midpoint, project, toVector, type GlobeFrame, type LatLon } from './globe';
import { selectToolAction } from './mapActions';
import { findRun, isOpen, MAP_TOOLS, markMoved, toolOf, toolState, toolWord, useMap, type MapState, type ToolId } from './mapStore';
import { Mark } from './parts/Mark';
import styles from './EngineMapView.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
const TURN_MS = 800;
/** Only the clouds move while nothing is touched, under one pixel a second. */
const CALM_FRAME_MS = 100;
const LABEL_GAP = 28;
/** Label offset below (+) or above (-) its pin. Claude and Codex share a city, so they fan out. */
const LABEL_DY: Record<ToolId, number> = { claude: -72, codex: 20, deepseek: 24 };

export interface ClearArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The part of the Earth's panel that no sheet covers: the workspace on the left, sliding details on the right. */
export function clearArea(width: number, height: number, workspace: boolean, covered: boolean): ClearArea {
  return {
    left: workspace ? Math.min(528, width / 2) : 0,
    right: covered ? width - 300 : width,
    top: 0,
    bottom: height,
  };
}

/** Cropped large: the planet fills its panel. A short box (stacked small screens) shows all of it. */
export function frameFor(width: number, height: number, area: ClearArea): GlobeFrame {
  return {
    width,
    height,
    cx: (area.left + area.right) / 2,
    cy: height * 0.52,
    radius:
      height < 400
        ? height * 0.45
        : Math.max(80, Math.min(Math.max(width - area.left, height) * 0.53, height * 0.95)),
  };
}

/** Open work handed from one place to another. Two tools in one city need no line. */
export function handoffs(map: MapState) {
  return map.runs.flatMap((run) => {
    const parent = run.parent ? findRun(map, run.parent) : undefined;
    if (!parent || !isOpen(run)) return [];
    const from = toolOf(parent.tool);
    const to = toolOf(run.tool);
    return from.city === to.city ? [] : [{ id: run.id, from: from.place, to: to.place }];
  });
}

export function viewFor(map: MapState): LatLon {
  const lines = handoffs(map);
  if (!map.focused && lines[0]) {
    const middle = midpoint(lines[0].from, lines[0].to);
    // The true middle sits far north; looking from lower down keeps both cities off the edge.
    return { lat: middle.lat * 0.55, lon: middle.lon };
  }
  const picked = findRun(map, map.selectedRunId);
  const run = map.focused || (picked && isOpen(picked)) ? picked : (map.runs.find(isOpen) ?? picked);
  const place = toolOf(run?.tool ?? 'claude').place;
  return { lat: place.lat * 0.8, lon: place.lon };
}

const loadVendoredThree = (): Promise<unknown> => import(/* @vite-ignore */ THREE_SPECIFIER);

export interface MapEarthProps {
  workspace: boolean;
  /** The run details are asked for; under 1600 px they slide over the planet. */
  details?: boolean;
  reduced: boolean;
  /** The line from the picked run to its details; off where there is no details column. */
  tether?: boolean;
  loadThree?: () => Promise<unknown>;
}

export function MapEarth({ workspace, details = false, reduced, tether = true, loadThree = loadVendoredThree }: MapEarthProps) {
  const map = useMap();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const live = useRef({
    map,
    workspace,
    details,
    reduced,
    tether,
    view: viewFor(map),
    turn: null as { from: LatLon; to: LatLon; start: number } | null,
    drag: null as { x: number; y: number; at: number } | null,
    spin: { lat: 0, lon: 0 },
    radius: 300,
    dirty: true,
  });

  const lines = handoffs(map);
  const selectedTool = findRun(map, map.selectedRunId)?.tool;

  useLayoutEffect(() => {
    const now = live.current;
    now.map = map;
    now.workspace = workspace;
    now.details = details;
    now.reduced = reduced;
    now.dirty = true;
  }, [map, workspace, details, reduced]);

  const target = viewFor(map);
  useEffect(() => {
    const now = live.current;
    const to = { lat: target.lat, lon: target.lon };
    now.spin = { lat: 0, lon: 0 };
    if (now.reduced) now.view = to;
    else now.turn = { from: now.view, to, start: performance.now() };
    now.dirty = true;
  }, [target.lat, target.lon, map.turn]);

  useEffect(() => {
    const host = hostRef.current;
    const slot = canvasRef.current;
    if (!host || !slot) return;
    // A fresh canvas per mount: a WebGL context that was let go cannot be used again.
    const canvas = document.createElement('canvas');
    slot.append(canvas);
    let scene: EarthScene | null = null;
    let raf = 0;
    let last = 0;
    let drawn = '';
    let cloudMs = 0;
    let gone = false;
    const fail = () => {
      if (!gone) setPhase('failed');
    };
    // A new scene rather than a patched one: its pictures were freed with the old context.
    const rebuild = () => {
      setPhase('loading');
      setAttempt((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', fail);
    canvas.addEventListener('webglcontextrestored', rebuild);

    const tick = (time: number) => {
      raf = requestAnimationFrame(tick);
      const s = live.current;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const size = `${width}x${height}@${window.devicePixelRatio}`;
      const moving = Boolean(s.turn || s.drag || Math.abs(s.spin.lon) + Math.abs(s.spin.lat) > 0.01);
      const wait = s.reduced ? 60_000 : CALM_FRAME_MS;
      if (!moving && !s.dirty && size === drawn && time - last < wait) return;
      const elapsed = Math.min(time - last, 250);
      if (!s.reduced && last) cloudMs += elapsed;
      last = time;
      drawn = size;
      s.dirty = false;

      if (s.turn) {
        const t = Math.min(1, Math.max(0, (time - s.turn.start) / TURN_MS));
        s.view = blendView(s.turn.from, s.turn.to, t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
        if (t === 1) s.turn = null;
      } else if (!s.drag && moving) {
        // In sixtieths of a second, so a fast screen does not spin faster.
        const f = elapsed / 16.7;
        const slow = 0.93 ** f;
        s.view = { lat: Math.max(-70, Math.min(70, s.view.lat + s.spin.lat * f)), lon: s.view.lon + s.spin.lon * f };
        s.spin = { lat: s.spin.lat * slow, lon: s.spin.lon * slow };
      }

      const wide = window.innerWidth >= 1600;
      const covered = s.details && !wide;
      const area = clearArea(width, height, s.workspace, covered);
      const frame = frameFor(width, height, area);
      s.radius = frame.radius;
      scene?.render(s.view, frame, new Date(), cloudMs);
      if (overlayRef.current) placeOverlay(overlayRef.current, s.map, s.view, frame, area, s.tether && (wide || covered));
    };

    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) {
      fail();
    } else {
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      loadThree()
        .then((three) => {
          if (gone) return;
          scene = createEarthScene(three as ThreeModuleLike, canvas, (state) => {
            live.current.dirty = true;
            if (state === 'failed') fail();
            else if (state === 'ready') setPhase((now) => (now === 'failed' ? now : 'ready'));
          });
        })
        .catch(fail);
      raf = requestAnimationFrame(tick);
    }
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', fail);
      canvas.removeEventListener('webglcontextrestored', rebuild);
      scene?.dispose();
      canvas.remove();
    };
  }, [attempt, loadThree]);

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    // A second finger would fight the first for the same drag.
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    Object.assign(live.current, {
      drag: { x: event.clientX, y: event.clientY, at: event.timeStamp },
      turn: null,
      spin: { lat: 0, lon: 0 },
    });
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const s = live.current;
    if (!s.drag || !event.isPrimary) return;
    const k = 57.3 / s.radius;
    s.spin = { lat: (event.clientY - s.drag.y) * k, lon: -(event.clientX - s.drag.x) * k };
    s.view = { lat: Math.max(-70, Math.min(70, s.view.lat + s.spin.lat)), lon: s.view.lon + s.spin.lon };
    s.drag = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    markMoved();
  };
  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    const s = live.current;
    if (!s.drag || !event.isPrimary) return;
    // Held still before letting go: that is placing the planet, not throwing it.
    if (s.reduced || event.timeStamp - s.drag.at > 50) s.spin = { lat: 0, lon: 0 };
    s.drag = null;
  };

  return (
    <div ref={hostRef} className={styles.globe} data-phase={phase} data-workspace={workspace || undefined}>
      <div
        ref={canvasRef}
        className={styles.globeCanvas}
        aria-hidden="true"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {phase === 'failed' ? (
        <p className={styles.globeNotice} role="status">
          3D is off here. The lists still work.
        </p>
      ) : (
        <div ref={overlayRef} className={styles.globeOverlay} hidden={workspace}>
          <svg className={styles.lines} aria-hidden="true">
            {lines.map((line) => (
              <g key={line.id} data-arc={line.id}>
                <path className={styles.arcTrack} />
                <path className={styles.arcFlow} pathLength={100} />
              </g>
            ))}
            {MAP_TOOLS.map((tool) => (
              <g
                key={tool.id}
                data-pin={tool.id}
                data-state={toolState(map, tool.id)}
                data-selected={tool.id === selectedTool || undefined}
              >
                <path className={styles.leader} />
                <g data-point>
                  <circle className={styles.pinPulse} r="7" />
                  <circle className={styles.pinRing} r="7" />
                  <circle className={styles.pinDot} r="3" />
                </g>
              </g>
            ))}
            <path className={styles.tether} data-tether />
          </svg>
          {MAP_TOOLS.map((tool) => {
            const state = toolState(map, tool.id);
            return (
              <Btn
                key={tool.id}
                action={selectToolAction}
                arg={tool.id}
                variant={tool.id === selectedTool ? 'chosen' : 'outline'}
                className={styles.pinLabel}
                data-label={tool.id}
                data-state={state}
                aria-pressed={tool.id === selectedTool}
                aria-label={`${tool.name}, ${tool.city}, ${toolWord(map, tool.id)}`}
              >
                <Mark id={tool.id} state={state} />
                <span>{tool.name}</span>
                <Meta className={styles.pinCity}>{tool.city}</Meta>
              </Btn>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Moves pins, labels and lines with the planet. Written straight to the page so React does not run every frame. */
function placeOverlay(
  root: HTMLElement,
  map: MapState,
  view: LatLon,
  frame: GlobeFrame,
  area: ClearArea,
  beside: boolean,
) {
  for (const line of handoffs(map)) {
    const d = arcPath(line.from, line.to, view, frame);
    root.querySelectorAll(`[data-arc="${line.id}"] path`).forEach((path) => path.setAttribute('d', d));
  }
  const selected = findRun(map, map.selectedRunId)?.tool;
  let tether = '';
  for (const tool of MAP_TOOLS) {
    const pin = root.querySelector<SVGGElement>(`[data-pin="${tool.id}"]`);
    const label = root.querySelector<HTMLElement>(`[data-label="${tool.id}"]`);
    if (!pin || !label) continue;
    const at = project(toVector(tool.place), 0, view, frame);
    pin.style.visibility = label.style.visibility = at.visible ? 'visible' : 'hidden';
    if (!at.visible) continue;
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    const x = Math.max(area.left + 12, Math.min(area.right - w - 12, at.x - w - LABEL_GAP));
    const y = Math.max(area.top + 8, Math.min(area.bottom - h - 8, at.y + LABEL_DY[tool.id]));
    label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    pin.querySelector('[data-point]')?.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
    const lx = Math.max(x, Math.min(x + w, at.x));
    pin.querySelector('path')?.setAttribute('d', `M${at.x} ${at.y}L${lx} ${y < at.y ? y + h : y}`);
    if (tool.id === selected && beside) {
      // Leaves the pin level and bends beside the details, so it stays clear of a handover line.
      const ey = Math.max(120, Math.min(360, at.y));
      const bend = area.right - 16;
      const level = Math.max(at.x, bend - Math.abs(at.y - ey));
      tether = `M${at.x} ${at.y}H${level}L${bend} ${ey}H${area.right}`;
    }
  }
  root.querySelector('[data-tether]')?.setAttribute('d', tether);
}
