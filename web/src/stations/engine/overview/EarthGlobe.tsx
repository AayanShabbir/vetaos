import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Btn, Meta, StateChip, type Tone } from '../../../components/kit/kit';
import { HARNESS_PROVENANCE } from '../../../data/engineProvenance';
import type { SavantTask } from '../../../data/savant';
import type { ThreeModuleLike } from '../../../shell/solar/solarScene';
import { createEarthScene, type EarthScene } from '../map/earthScene';
import { orbitPoint, project, toVector, type GlobeFrame, type LatLon } from '../map/globe';
import { harnessIdOf, PLACES, type AgentView, type Place } from '../map/mapModel';
import styles from './EarthGlobe.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
const HOME: LatLon = { lat: 24, lon: -100 };
const SPIN_DEG_PER_S = 4;
const ZOOM = { min: 0.6, max: 2 } as const;
/** Planet radius as a share of the panel's short side; the rest is room for the two orbits. */
const FILL = 0.33;
const MACHINES = { orbit: 1.42, incline: 0.42, roll: -0.28, speed: 0.07 } as const;
const TASKS = { orbit: 1.2, incline: 0.3, roll: 0.34, speed: -0.11 } as const;
const MAX_TASKS = 6;
const OPEN: Record<string, number> = { 'in-progress': 0, ready: 1, blocked: 2 };

export interface Pin {
  agent: AgentView;
  place: LatLon;
  city: string;
}

export interface TaskSat {
  task: SavantTask;
  agent: AgentView | undefined;
  tone: Tone;
  note: string;
}

/** Harnesses with a public city get a pin. The others ride with their machine's satellite. */
export function pinsFor(agents: readonly AgentView[]): Pin[] {
  return agents.flatMap((agent) => {
    const record = HARNESS_PROVENANCE.find((item) => item.id === agent.id || item.earthAnchorId === agent.id);
    return record?.lat != null && record.lon != null
      ? [{ agent, place: { lat: record.lat, lon: record.lon }, city: record.location }]
      : [];
  });
}

/** Open work, running first. Anything waiting on the owner or stuck is flagged. */
export function satellitesFor(tasks: readonly SavantTask[], agents: readonly AgentView[]): TaskSat[] {
  return tasks
    .filter((task) => task.status in OPEN)
    .sort((a, b) => OPEN[a.status]! - OPEN[b.status]!)
    .slice(0, MAX_TASKS)
    .map((task) => {
      const agent = agents.find((item) => item.id === harnessIdOf(task.harness));
      if (task.gateState === 'AWAITING APPROVAL') return { task, agent, tone: 'wait' as const, note: 'Needs you' };
      if (task.status === 'blocked') return { task, agent, tone: 'fail' as const, note: 'Blocked' };
      if (task.status === 'ready') return { task, agent, tone: 'idle' as const, note: 'Ready' };
      return { task, agent, tone: 'ok' as const, note: `Running · ${task.elapsed}` };
    });
}

const loadVendoredThree = (): Promise<unknown> => import(/* @vite-ignore */ THREE_SPECIFIER);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface EarthGlobeProps {
  agents: readonly AgentView[];
  tasks: readonly SavantTask[];
  reduced: boolean;
  onHarness: (id: string) => void;
  onTask: (task: SavantTask) => void;
  onMachine: (place: Place) => void;
  loadThree?: () => Promise<unknown>;
}

/** The whole Earth: drag to turn, pinch to zoom, harnesses on the ground, machines and live work in orbit. */
export function EarthGlobe({
  agents,
  tasks,
  reduced,
  onHarness,
  onTask,
  onMachine,
  loadThree = loadVendoredThree,
}: EarthGlobeProps) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [spin, setSpin] = useState(true);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const pins = pinsFor(agents);
  const sats = satellitesFor(tasks, agents);
  const live = useRef({
    view: HOME,
    zoom: 1,
    radius: 300,
    orbitTime: 0,
    spin,
    reduced,
    hover: false,
    drag: null as { x: number; y: number } | null,
    dirty: true,
    pins,
    sats,
  });

  useEffect(() => {
    Object.assign(live.current, { spin, reduced, pins, sats, dirty: true });
  });

  const zoomBy = (factor: number) => {
    live.current.zoom = clamp(live.current.zoom * factor, ZOOM.min, ZOOM.max);
    live.current.dirty = true;
  };
  const reset = () => Object.assign(live.current, { view: HOME, zoom: 1, dirty: true });

  useEffect(() => {
    const host = hostRef.current;
    const slot = canvasRef.current;
    if (!host || !slot) return;
    // Plain scrolling stays with the page. Pinch arrives as ctrl+wheel; not passive so it does not zoom the page.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomBy(Math.exp(-event.deltaY * 0.0012));
    };
    slot.addEventListener('wheel', onWheel, { passive: false });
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
    const rebuild = () => {
      setPhase('loading');
      setAttempt((n) => n + 1);
    };
    // Without preventDefault the browser never restores a lost context.
    const lost = (event: Event) => {
      event.preventDefault();
      fail();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', rebuild);

    const tick = (time: number) => {
      raf = requestAnimationFrame(tick);
      const s = live.current;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const size = `${width}x${height}@${window.devicePixelRatio}`;
      const moving = !s.reduced && s.spin && !s.drag && !s.hover;
      // 30 frames a second while it turns; still frames only when something changed.
      if (!s.dirty && size === drawn && (!moving || time - last < 33)) return;
      const elapsed = last ? Math.min(time - last, 100) : 0;
      if (moving) {
        s.view = { lat: s.view.lat, lon: s.view.lon - (SPIN_DEG_PER_S * elapsed) / 1000 };
        s.orbitTime += elapsed / 1000;
      }
      if (!s.reduced) cloudMs += elapsed;
      last = time;
      drawn = size;
      s.dirty = false;
      s.radius = Math.min(width, height) * FILL * s.zoom;
      const frame: GlobeFrame = { width, height, cx: width / 2, cy: height / 2, radius: s.radius };
      scene?.render(s.view, frame, new Date(), cloudMs);
      if (overlayRef.current) place(overlayRef.current, s.pins, s.sats, s.view, s.orbitTime, frame);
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
      slot.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', rebuild);
      scene?.dispose();
      canvas.remove();
    };
  }, [attempt, loadThree]);

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    // A second finger would fight the first for the same drag.
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    live.current.drag = { x: event.clientX, y: event.clientY };
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const s = live.current;
    if (!s.drag || !event.isPrimary) return;
    const k = 57.3 / s.radius;
    s.view = {
      lat: clamp(s.view.lat + (event.clientY - s.drag.y) * k, -70, 70),
      lon: s.view.lon - (event.clientX - s.drag.x) * k,
    };
    s.drag = { x: event.clientX, y: event.clientY };
    s.dirty = true;
  };
  const onUp = () => {
    live.current.drag = null;
  };
  // Holding the pointer on a label stops the turn, so a moving target can be clicked.
  const hold = {
    onPointerEnter: () => (live.current.hover = true),
    onPointerLeave: () => (live.current.hover = false),
    onFocus: () => (live.current.hover = true),
    onBlur: () => (live.current.hover = false),
  };

  return (
    <div ref={hostRef} className={styles.globe} data-phase={phase} data-testid="earth-globe">
      <div
        ref={canvasRef}
        className={styles.canvas}
        aria-hidden="true"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={reset}
      />
      {phase === 'failed' ? (
        <p className={styles.notice} role="status">
          3D is off here. The lists still work.
        </p>
      ) : (
        <div ref={overlayRef} className={styles.overlay}>
          <svg className={styles.lines} aria-hidden="true">
            <path className={styles.ring} data-ring="machines" />
            <path className={styles.ring} data-ring="tasks" />
            {sats.map(({ task, tone }) => (
              <path key={task.task_id} className={styles.link} data-link={task.task_id} data-tone={tone} />
            ))}
            {pins.map(({ agent }) => (
              <g key={agent.id} data-dot={agent.id} data-tone={agent.state}>
                <circle className={styles.pinRing} r="8" />
                <circle className={styles.pinDot} r="3.5" />
              </g>
            ))}
          </svg>
          {pins.map(({ agent, city }) => (
            <button
              key={agent.id}
              type="button"
              className={styles.pin}
              data-pin={agent.id}
              data-tone={agent.state}
              aria-label={`${agent.name}, ${agent.stateLabel}, ${city}`}
              onClick={() => onHarness(agent.id)}
              {...hold}
            >
              <b>{agent.name}</b>
              <span>{agent.stateLabel}</span>
            </button>
          ))}
          {PLACES.map((where) => {
            const here = agents.filter((agent) => agent.place === where);
            return (
              <button
                key={where}
                type="button"
                className={styles.machine}
                data-machine={where}
                onClick={() => onMachine(where)}
                {...hold}
              >
                <b>{where}</b>
                <span>{here.map((agent) => agent.name).join(' · ')}</span>
              </button>
            );
          })}
          {sats.map(({ task, agent, tone, note }) => (
            <button
              key={task.task_id}
              type="button"
              className={styles.task}
              data-sat={task.task_id}
              data-tone={tone}
              onClick={() => onTask(task)}
              {...hold}
            >
              <b>{task.title}</b>
              <StateChip tone={tone}>{agent ? `${agent.name} · ${note}` : note}</StateChip>
            </button>
          ))}
        </div>
      )}
      <div className={styles.controls} role="group" aria-label="Earth view">
        <Btn icon aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
          −
        </Btn>
        <Btn icon aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
          +
        </Btn>
        <Btn aria-pressed={!spin} disabled={reduced} onClick={() => setSpin((on) => !on)}>
          {spin && !reduced ? 'Pause' : 'Spin'}
        </Btn>
        <Btn onClick={reset}>Reset</Btn>
      </div>
      <Meta className={styles.note}>Drag to turn · pinch to zoom · pins are maker head-office cities</Meta>
    </div>
  );
}

function ringPath(spec: typeof MACHINES | typeof TASKS, frame: GlobeFrame): string {
  let path = '';
  let pen = false;
  for (let i = 0; i <= 96; i += 1) {
    const p = orbitPoint((i / 96) * 2 * Math.PI, spec.orbit, spec.incline, spec.roll, frame);
    if (p.visible) path += `${pen ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    pen = p.visible;
  }
  return path;
}

/** Puts a box centred on a point, kept inside the panel. */
function seat(el: HTMLElement, x: number, y: number, frame: GlobeFrame) {
  const left = clamp(x - el.offsetWidth / 2, 8, frame.width - el.offsetWidth - 8);
  const top = clamp(y - el.offsetHeight / 2, 8, frame.height - el.offsetHeight - 8);
  el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
}

/** Moves every label and line with the planet. Written straight to the page so React does not run each frame. */
function place(
  root: HTMLElement,
  pins: readonly Pin[],
  sats: readonly TaskSat[],
  view: LatLon,
  time: number,
  frame: GlobeFrame,
) {
  const q = <T extends Element>(selector: string) => root.querySelector<T>(selector);
  q('[data-ring="machines"]')?.setAttribute('d', ringPath(MACHINES, frame));
  q('[data-ring="tasks"]')?.setAttribute('d', ringPath(TASKS, frame));

  const ground = new Map<string, { x: number; y: number }>();
  const seen = pins.flatMap((pin) => {
    const at = project(toVector(pin.place), 0, view, frame);
    const dot = q<SVGGElement>(`[data-dot="${pin.agent.id}"]`);
    const label = q<HTMLElement>(`[data-pin="${pin.agent.id}"]`);
    if (!dot || !label) return [];
    dot.style.visibility = label.style.visibility = at.visible ? 'visible' : 'hidden';
    if (!at.visible) return [];
    ground.set(pin.agent.id, at);
    dot.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
    return [{ at, label }];
  });
  // Harnesses in one city are stacked so their names never cover each other.
  let floor = -Infinity;
  for (const { at, label } of seen.sort((a, b) => a.at.y - b.at.y)) {
    const h = label.offsetHeight;
    const y = Math.max(at.y - h / 2, floor);
    floor = y + h + 4;
    const x = at.x > frame.cx ? at.x + 14 : at.x - 14 - label.offsetWidth;
    label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  const machine = new Map<Place, { x: number; y: number }>();
  PLACES.forEach((where, i) => {
    const theta = 0.6 + time * MACHINES.speed + (i * 2 * Math.PI) / PLACES.length;
    const at = orbitPoint(theta, MACHINES.orbit, MACHINES.incline, MACHINES.roll, frame);
    const el = q<HTMLElement>(`[data-machine="${where}"]`);
    if (!el) return;
    el.style.visibility = at.visible ? 'visible' : 'hidden';
    if (at.visible) {
      machine.set(where, at);
      seat(el, at.x, at.y, frame);
    }
  });

  sats.forEach((sat, i) => {
    const theta = 2.2 + time * TASKS.speed + (i * 2 * Math.PI) / Math.max(1, sats.length);
    const at = orbitPoint(theta, TASKS.orbit, TASKS.incline, TASKS.roll, frame);
    const el = q<HTMLElement>(`[data-sat="${sat.task.task_id}"]`);
    const link = q<SVGPathElement>(`[data-link="${sat.task.task_id}"]`);
    if (!el || !link) return;
    el.style.visibility = at.visible ? 'visible' : 'hidden';
    if (at.visible) seat(el, at.x, at.y, frame);
    // Down to the harness doing it; to its machine when the harness has no pin in view.
    const to = sat.agent ? (ground.get(sat.agent.id) ?? machine.get(sat.agent.place)) : undefined;
    link.setAttribute('d', at.visible && to ? `M${at.x.toFixed(1)} ${at.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}` : '');
  });
}
