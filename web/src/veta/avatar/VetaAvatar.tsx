import { useEffect, useRef, useState } from 'react';
import { ageText } from '../../components/deck/format';
import { loadBits, type VetaBits } from './bits';
import { heardLevel, MODULES, STATES, type ModuleId, type VetaState, type Visemes } from './model';
import { createVetaScene, type VetaPalette, type VetaScene, type VetaStats } from './scene';
import type { ThreeLike } from './three';
import styles from './VetaAvatar.module.css';
import { VetaMark } from './VetaMark';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
const loadVendoredThree = (): Promise<unknown> => import(/* @vite-ignore */ THREE_SPECIFIER);
const loadVetaBits = (signal: AbortSignal): Promise<VetaBits> => loadBits(undefined, signal);

const GLYPH: Record<VetaState, string> = {
  offline: '○',
  idle: '●',
  listening: '◉',
  thinking: '◆',
  speaking: '▶',
  alert: '▲',
};

export type Freshness = 'LIVE' | 'STALE' | 'SAMPLE' | 'UNKNOWN';

export interface VetaAvatarProps {
  state: VetaState;
  /** Loudness of the voice, 0..1: the owner's while listening, hers while speaking. */
  level?: number;
  visemes?: Visemes;
  /** Modules she reads right now. Left out means: not known. */
  modules?: readonly ModuleId[];
  /** Tool calls that run right now. Left out means: not known. */
  toolCalls?: number;
  /** One line about what she does, in place of the standard words. */
  label?: string;
  /** Where the state comes from. Says UNKNOWN until the caller knows better. */
  freshness?: Freshness;
  /** ISO time of the newest data. Shown as an age when the data is stale. */
  asOf?: string | null;
  /** True asks for a still picture. It cannot ask for motion: the system's reduced motion always wins. */
  reducedMotion?: boolean;
  /** False leaves her words out, for a page that says them itself. */
  caption?: boolean;
  /** For the lab page and tests. */
  onScene?: (stats: () => VetaStats | null) => void;
  loadThree?: () => Promise<unknown>;
  loadShape?: (signal: AbortSignal) => Promise<VetaBits>;
}

/** Light needs a dark room: in the light theme the darkest token is the ground, not the lightest. */
function readPalette(element: Element): VetaPalette {
  const css = getComputedStyle(element);
  const token = (name: string) => css.getPropertyValue(name).trim() || 'black';
  const light = document.documentElement.dataset.theme === 'light';
  return {
    ground: token(light ? '--text-primary' : '--bg-void'),
    steel: token(light ? '--border-hairline' : '--hv-status-working'),
    gun: token(light ? '--hv-status-working' : '--border-hairline-strong'),
    key: token(light ? '--bg-void' : '--text-primary'),
    ice: token(light ? '--surface-node-selected' : '--hv-accent'),
    hot: token(light ? '--bg-void' : '--apple-blue'),
    red: token('--hv-status-offline'),
  };
}

const REDUCED = '(prefers-reduced-motion: reduce)';

/** What the system asks for, also when it changes while the page is open. */
export function useSystemReducedMotion(): boolean {
  const [system, setSystem] = useState(() => window.matchMedia?.(REDUCED).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(REDUCED);
    if (!query) return;
    const change = () => setSystem(query.matches);
    // Old web views have the query but not its events: then the first answer stays.
    query.addEventListener?.('change', change);
    return () => query.removeEventListener?.('change', change);
  }, []);
  return system;
}

/** The age of a reading in short words. It grows while the page is open. */
function useAge(asOf: string | null): string | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (asOf === null) return;
    const read = () => setNow(Date.now());
    read();
    const timer = setInterval(read, 30_000);
    return () => clearInterval(timer);
  }, [asOf]);
  return ageText(asOf, now);
}

/** Can this machine draw her? The test context is given back in every case: a browser allows only a few of them. */
function canDraw(): boolean {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return false;
  const able = Boolean(probe.getExtension('EXT_color_buffer_float') ?? probe.getExtension('EXT_color_buffer_half_float'));
  letGo(probe);
  return able;
}

function letGo(context: RenderingContext | null | undefined) {
  (context as WebGL2RenderingContext | null | undefined)?.getExtension('WEBGL_lose_context')?.loseContext();
}

const isNumber = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);

/** Veta: head and shoulders made of bits, with her state in words under her. */
export function VetaAvatar({
  state,
  level,
  visemes,
  modules,
  toolCalls,
  label,
  freshness = 'UNKNOWN',
  asOf = null,
  reducedMotion = false,
  caption = true,
  onScene,
  loadThree = loadVendoredThree,
  loadShape = loadVetaBits,
}: VetaAvatarProps) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const system = useSystemReducedMotion();
  const reduced = system || reducedMotion;
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<VetaScene | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const latest = useRef({ state, level, visemes, modules, toolCalls, reduced, onScene });

  useEffect(() => {
    latest.current = { state, level, visemes, modules, toolCalls, reduced, onScene };
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setReducedMotion(reduced);
    scene.update({ state, level, visemes, modules, toolCalls, pointer: pointer.current });
  });

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // A fresh canvas per mount: a WebGL context that was let go cannot be used again.
    const canvas = document.createElement('canvas');
    stage.append(canvas);
    const stop = new AbortController();
    let scene: VetaScene | null = null;
    // True while the browser has taken the context away. It can still come back, even after this canvas is gone.
    let taken = false;
    let onScreen = true;
    const fail = () => {
      if (!stop.signal.aborted) setPhase('failed');
    };
    const push = () => {
      const { state, level, visemes, modules, toolCalls } = latest.current;
      scene?.update({ state, level, visemes, modules, toolCalls, pointer: pointer.current });
    };
    const size = () => scene?.resize(stage.clientWidth, stage.clientHeight, window.devicePixelRatio);
    // Nothing is drawn for nobody: a hidden tab or an avatar that is scrolled away costs no GPU time.
    const gate = () => (onScreen && !document.hidden ? scene?.resume() : scene?.pause());
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const box = stage.getBoundingClientRect();
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      pointer.current = {
        x: clamp((event.clientX - box.left - box.width / 2) / (window.innerWidth / 2)),
        y: clamp(-(event.clientY - box.top - box.height * 0.45) / (window.innerHeight / 2)),
      };
      if (!latest.current.reduced) push();
    };
    const leave = () => {
      pointer.current = null;
      if (!latest.current.reduced) push();
    };
    // Without preventDefault the browser never restores a lost context.
    const lost = (event: Event) => {
      event.preventDefault();
      taken = true;
      // Freed now: after a restore the old objects would belong to a context that is gone.
      scene?.dispose();
      scene = null;
      sceneRef.current = null;
      fail();
    };
    const restored = () => {
      // The next try gets a new canvas, so the context that came back on this one is released.
      letGo(canvas.getContext('webgl2'));
      taken = false;
      if (stop.signal.aborted) return;
      setPhase('loading');
      setAttempt((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', gate);
    const box = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(size);
    box?.observe(stage);
    const seen =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            onScreen = entry?.isIntersecting ?? true;
            gate();
          });
    seen?.observe(stage);

    if (!canDraw()) {
      fail();
    } else {
      Promise.all([loadThree(), loadShape(stop.signal)])
        .then(([three, bits]) => {
          if (stop.signal.aborted) return;
          scene = createVetaScene(three as ThreeLike, canvas, {
            bits,
            palette: readPalette(stage),
            onFrame: () => setPhase('ready'),
          });
          sceneRef.current = scene;
          scene.setReducedMotion(latest.current.reduced);
          push();
          size();
          gate();
          latest.current.onScene?.(scene.stats);
        })
        .catch((error: unknown) => {
          if (stop.signal.aborted) return;
          console.warn('Veta could not be drawn', error);
          fail();
        });
    }
    return () => {
      stop.abort();
      box?.disconnect();
      seen?.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      // A context that is away now may return to a canvas nobody holds. It is let go when it does.
      if (!taken) canvas.removeEventListener('webglcontextrestored', restored);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', gate);
      scene?.dispose();
      sceneRef.current = null;
      canvas.remove();
    };
  }, [attempt, loadShape, loadThree]);

  const age = useAge(caption && freshness === 'STALE' ? asOf : null);
  const words = STATES[state];
  const reading = state === 'offline' ? [] : MODULES.filter((m) => modules?.includes(m.id));
  const reads = reading.length ? reading.map((m) => m.label).join(', ') : modules || state === 'offline' ? 'Nothing' : 'Unknown';
  const voice = state === 'listening' || state === 'speaking';
  // Only while she listens: the line shows the owner's voice, the same level the facts below read.
  const heard = heardLevel({ state, level });
  return (
    <figure
      className={styles.avatar}
      data-state={state}
      data-phase={phase}
      data-testid="veta-avatar"
      aria-label={caption ? 'Veta' : `Veta, ${words.word}`}
      data-caption={caption ? undefined : 'off'}
    >
      <div ref={stageRef} className={styles.stage} aria-hidden="true" />
      {phase === 'failed' ? (
        <div className={styles.flat}>
          <VetaMark size={128} modules={reading.map((m) => m.id)} title="Veta" />
          <p>{caption ? '3D is off here. Her state is below.' : '3D is off here.'}</p>
        </div>
      ) : null}
      {caption ? (
        <figcaption className={styles.caption}>
          <p className={styles.line} role="status">
            <span className={styles.glyph} aria-hidden="true">
              {GLYPH[state]}
            </span>
            <strong>{words.word}</strong>
            {state === 'listening' ? (
              <span className={styles.level} aria-hidden="true">
                <span style={{ transform: `scaleX(${heard})` }} />
              </span>
            ) : null}
            <span>{label ?? words.says}</span>
          </p>
          {/* The same facts the streams show. It takes focus so that a keyboard can reach and read it. */}
          <dl className={styles.facts} tabIndex={0} aria-label="What Veta is doing">
            <div>
              <dt>Reads</dt>
              <dd>{reads}</dd>
            </div>
            <div>
              <dt>Tool calls</dt>
              <dd>{isNumber(toolCalls) ? Math.max(0, Math.floor(toolCalls)) : 'Unknown'}</dd>
            </div>
            <div>
              <dt>{state === 'speaking' ? 'Her voice' : 'Your voice'}</dt>
              <dd>{!voice ? 'Off' : !isNumber(level) ? 'Unknown' : `${Math.round(Math.min(1, Math.max(0, level)) * 100)}%`}</dd>
            </div>
            <div>
              <dt>Data</dt>
              <dd>{freshness === 'STALE' ? `STALE · ${age ?? 'age not known'}` : freshness}</dd>
            </div>
          </dl>
        </figcaption>
      ) : null}
    </figure>
  );
}
