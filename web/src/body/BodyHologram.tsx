import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Btn, DataTable, Panel, Segments, StateChip, type Column, type Tone } from '../components/kit/kit';
import { TURN_3D, use3dTurn } from '../hooks/use3dTurn';
import { ago, overallText, percent, share, sourceLine, sourceWord, strainWord } from './bodyFacts';
import { bodyLayout } from './bodyLayout';
import { BODY_COLORS } from './bodyPalette';
import { createBodyScene, type BodyFrame, type BodyScene, type BodySceneOptions, type BodyStats } from './bodyScene';
import {
  isRegion,
  REGION_IDS,
  REGION_NAMES,
  type BodyState,
  type BodyView,
  type RegionId,
  type Source,
} from './bodyTypes';
import type { ThreeLike } from './threeLike';
import styles from './BodyHologram.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
const loadVendoredThree = (): Promise<unknown> => import(/* @vite-ignore */ THREE_SPECIFIER);
const SOURCE_TONE: Record<Source['state'], Tone> = { live: 'ok', stale: 'idle', sample: 'idle', unknown: 'idle' };
const VIEWS: readonly { value: BodyView; label: string }[] = [
  { value: 'front', label: 'Front F' },
  { value: 'side', label: 'Side S' },
  { value: 'back', label: 'Back B' },
];
const VIEW_KEYS: Record<string, BodyView> = { f: 'front', s: 'side', b: 'back' };

type SceneFactory = (three: ThreeLike, canvas: HTMLCanvasElement, options: BodySceneOptions) => BodyScene;

export interface BodyHologramProps {
  state: BodyState;
  reduced: boolean;
  /** The muscle chosen when the screen opens. After that the hologram keeps the choice itself. */
  initial?: RegionId | null;
  /**
   * The chosen muscle when the screen around it keeps the choice. `onSelect` then only asks for another one:
   * nothing moves until this changes. Leave it out to let the hologram keep the choice.
   */
  chosen?: RegionId | null;
  /** Only the figure, its view buttons, its label and the two gauges, for a panel of 500 to 900 px that has its own frame and table. */
  compact?: boolean;
  onSelect?: (id: RegionId | null) => void;
  /** For the lab page and tests. */
  onStats?: (stats: BodyStats) => void;
  loadThree?: () => Promise<unknown>;
  makeScene?: SceneFactory;
}

/** Re-reads the clock by itself, so an age keeps growing while nothing else changes. */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const run = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), everyMs);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [everyMs]);
  return now;
}

function Heart({ heart }: { heart: NonNullable<BodyState['heart']> }) {
  const now = useNow(1000);
  return (
    <p className={styles.heart}>
      <span aria-hidden="true">◌</span> Pulse {Math.round(heart.bpm)} bpm · read {ago(heart.at, now)}
    </p>
  );
}

/** Training load for each muscle as a body of light. Every fact in the picture is in the table beside it. */
export function BodyHologram({
  state,
  reduced,
  initial = null,
  chosen: given,
  compact = false,
  onSelect,
  onStats,
  loadThree = loadVendoredThree,
  makeScene = createBodyScene,
}: BodyHologramProps) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const turn = use3dTurn(TURN_3D.hero);
  const [kept, setKept] = useState<RegionId | null>(isRegion(initial) ? initial : null);
  const wish = given === undefined ? kept : given;
  const chosen = isRegion(wish) ? wish : null;
  const [view, setView] = useState<BodyView | null>('front');
  /** A view asked for before the scene was there. */
  const asked = useRef<BodyView | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const now = useNow(30_000);
  const root = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const scene = useRef<BodyScene | null>(null);
  // The compact form has no room to write the age of the pulse, so it does not draw the pulse either.
  const drawn = useMemo(() => (compact ? { ...state, heart: undefined } : state), [state, compact]);
  const live = useRef({ drawn, reduced, chosen, onStats, compact });
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);

  useEffect(() => {
    live.current = { drawn, reduced, chosen, onStats, compact };
  });
  useEffect(() => scene.current?.update(drawn), [drawn]);
  useEffect(() => scene.current?.setReducedMotion(reduced), [reduced]);
  useEffect(() => scene.current?.select(chosen), [chosen]);

  useEffect(() => {
    const host = slot.current;
    if (!turn || !host) return;
    // A fresh canvas for each mount: a context that was let go cannot be used again.
    const canvas = document.createElement('canvas');
    host.append(canvas);
    let gone = false;
    let made: BodyScene | null = null;
    let onScreen = true;
    const fail = (error?: unknown) => {
      if (gone) return;
      // Nothing may keep drawing behind the words that say 3D is off.
      made?.dispose();
      made = null;
      scene.current = null;
      if (error) console.warn('The body picture did not start', error);
      setPhase('failed');
    };
    const flow = () => (onScreen && !document.hidden ? made?.resume() : made?.pause());
    let away = false;
    const lost = (event: Event) => {
      event.preventDefault(); // without this the browser never gives the context back
      away = true;
      fail(); // lets go now: once the context is back, the old objects no longer belong to it
    };
    const again = () => {
      // The next try gets a fresh canvas, so the context that came back on this one is let go.
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', again);
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      if (gone) return;
      setPhase('loading');
      setAttempt((n) => n + 1);
    };
    const wheel = (event: WheelEvent) => {
      // Without a scene there is nothing to zoom, and inside another page the wheel scrolls that page
      // until the figure has the focus.
      if (!made || (live.current.compact && !root.current?.contains(document.activeElement))) return;
      event.preventDefault();
      made.zoomBy(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0012)));
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', again);
    host.addEventListener('wheel', wheel, { passive: false });
    document.addEventListener('visibilitychange', flow);
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = host;
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
      made?.resize(width, height, window.devicePixelRatio);
    };
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    sizes?.observe(host);
    const sight =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            onScreen = entries.at(-1)?.isIntersecting ?? true;
            flow();
          });
    sight?.observe(host);

    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) {
      queueMicrotask(() => fail());
    } else {
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      loadThree()
        .then((three) => {
          if (gone) return;
          let frames = 0;
          setPhase('loading');
          made = makeScene(three as ThreeLike, canvas, {
            reducedMotion: live.current.reduced,
            onReady: () => !gone && setPhase('ready'),
            onFail: fail,
            onFrame: (frame) => {
              if (overlay.current) follow(overlay.current, frame);
              setView(frame.view);
              if (live.current.onStats && (frames++ < 60 || frames % 30 === 0 || live.current.reduced) && made)
                live.current.onStats(made.stats());
            },
          });
          scene.current = made;
          measure();
          made.update(live.current.drawn);
          made.select(live.current.chosen);
          if (asked.current) made.look(asked.current);
          asked.current = null;
          flow();
        })
        .catch(fail);
    }
    return () => {
      gone = true;
      sizes?.disconnect();
      sight?.disconnect();
      document.removeEventListener('visibilitychange', flow);
      host.removeEventListener('wheel', wheel);
      canvas.removeEventListener('webglcontextlost', lost);
      // A context that is away now may still come back to this canvas. It is let go when it does.
      if (!away) canvas.removeEventListener('webglcontextrestored', again);
      made?.dispose();
      scene.current = null;
      canvas.remove();
    };
    // The compact form is another tree with another place for the canvas.
  }, [attempt, compact, loadThree, makeScene, turn]);

  const choose = useCallback(
    (id: RegionId | null) => {
      setKept(id);
      onSelect?.(id);
      root.current?.querySelector(`[data-region="${id}"]`)?.scrollIntoView?.({ block: 'nearest' });
    },
    [onSelect],
  );
  const show = (next: BodyView) => {
    setView(next);
    if (scene.current) scene.current.look(next);
    else asked.current = next;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.target as HTMLElement).matches('input, select, textarea')) return;
    const step = event.key === ']' ? 1 : event.key === '[' ? -1 : 0;
    const side = VIEW_KEYS[event.key.toLowerCase()];
    if (step) {
      const from = chosen ? REGION_IDS.indexOf(chosen) : step > 0 ? -1 : 0;
      choose(REGION_IDS[(from + step + REGION_IDS.length) % REGION_IDS.length]!);
    } else if (side && phase !== 'failed') show(side);
    else if (event.key === 'Escape' && chosen) choose(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, moved: 0 };
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from || !event.isPrimary) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    drag.current = { x: event.clientX, y: event.clientY, moved: from.moved + Math.abs(dx) + Math.abs(dy) };
    if (drag.current.moved < 5) return;
    scene.current?.turnBy(dx * 0.0075, dy * 0.003);
  };
  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    drag.current = null;
    if (!from || from.moved >= 5 || event.type === 'pointercancel') return;
    const box = event.currentTarget.getBoundingClientRect();
    choose(scene.current?.regionAt(event.clientX - box.left, event.clientY - box.top) ?? null);
  };

  const columns = useMemo<Column<RegionId>[]>(
    () => [
      { key: 'name', label: 'Muscle', render: (id) => REGION_NAMES[id] },
      { key: 'strain', label: 'Strain', width: '17%', render: (id) => <Load region={state.regions[id]} /> },
      { key: 'recovery', label: 'Recovery', width: '20%', render: (id) => percent(state.regions[id].recovery) },
      { key: 'last', label: 'Trained', width: '26%', render: (id) => ago(state.regions[id].lastTrained, now) },
    ],
    [state, now],
  );

  const layout = bodyLayout(size.width || 960, size.height || 720, !compact && Boolean(state.heart));
  const { recovered, strain, usual } = state.overall;
  const region = chosen ? state.regions[chosen] : null;
  const injured = REGION_IDS.filter((id) => state.regions[id].injured);

  /** On a narrow stage the source has no room between the buttons: it stands in the strip under the feet. */
  const low = compact && layout.dock > 0 && phase !== 'failed';
  const from = `${sourceLine(state.source, now)} · estimate`;
  const plate =
    chosen && region ? (
      <div className={styles.label} data-label="" data-testid="body-label">
        <strong>{REGION_NAMES[chosen]}</strong>
        <dl>
          <dt>Strain</dt>
          <dd>
            {percent(region.strain)}{' '}
            <span>{share(region.strain) === null && !region.injured ? '' : strainWord(region)}</span>
          </dd>
          <dt>Recovery</dt>
          <dd>{percent(region.recovery)}</dd>
          <dt>Trained</dt>
          <dd>{ago(region.lastTrained, now)}</dd>
        </dl>
        <span className={styles.estimate} data-testid={low ? 'body-source' : undefined}>
          {low ? from : 'estimate'}
        </span>
      </div>
    ) : null;

  const stage = (
    <div className={styles.stage}>
      <div
        ref={slot}
        className={styles.canvas}
        aria-hidden="true"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <p className="sr-only" aria-live="polite">
        {overallText(state)}
      </p>
      <Gauge name="Recovered" value={recovered} box={layout.recovered} edge="left" note={null} />
      <Gauge
        name="Strain"
        value={strain}
        box={layout.strain}
        edge="right"
        note={usual ? `usual ${percent(usual[0])} to ${percent(usual[1])}` : 'usual range unknown'}
      />
      {phase === 'failed' ? null : (
        <div className={styles.tools}>
          <div className={styles.tool}>
            <Segments ariaLabel="View of the body" options={VIEWS} value={(view ?? '') as BodyView} onSelect={show} />
          </div>
          <div className={styles.tool}>
            <Btn icon aria-label="Zoom out" onClick={() => scene.current?.zoomBy(1 / 1.3)}>
              −
            </Btn>
            <Btn icon aria-label="Zoom in" onClick={() => scene.current?.zoomBy(1.3)}>
              +
            </Btn>
          </div>
        </div>
      )}
      {compact ? (
        low && plate ? null : (
          <p className={styles.source} data-low={low || undefined} data-testid="body-source">
            {from}
          </p>
        )
      ) : state.heart ? (
        <Heart heart={state.heart} />
      ) : null}
      {phase === 'failed' ? (
        <Flat state={state} injured={injured} compact={compact} height={size.height}>
          {compact ? plate : null}
        </Flat>
      ) : (
        <div
          ref={overlay}
          className={styles.overlay}
          data-gap={layout.labelGap}
          data-end={layout.labelEnd}
          data-dock={layout.dock || undefined}
        >
          <svg className={styles.leader} aria-hidden="true">
            <path data-leader="" />
            <path data-corner="" />
          </svg>
          {injured.map((id) => (
            <span key={id} className={styles.injury} data-injury={id}>
              ▲ {REGION_NAMES[id]} injured<span data-away=""> · on the far side</span>
            </span>
          ))}
          {plate}
        </div>
      )}
    </div>
  );
  const frame = {
    ref: root,
    className: styles.hologram,
    'data-phase': phase,
    'data-testid': 'body-hologram',
    role: 'group',
    'aria-label': 'Training load by muscle',
    tabIndex: 0,
    onKeyDown,
  };

  if (compact)
    return (
      <div {...frame} data-compact="">
        {stage}
        <PlainTable state={state} now={now} />
      </div>
    );

  return (
    <div {...frame}>
      <div className={styles.parts}>
        <Panel
          className={styles.stagePanel}
          bodyClassName={styles.stageBody}
          title="Training load by muscle"
          meta={
            <span className={styles.facts}>
              <StateChip tone={SOURCE_TONE[state.source.state]}>{sourceWord(state.source)}</StateChip>
              <span>estimate</span>
              <span>
                {state.source.asOf ? `as of ${ago(state.source.asOf, now)}` : (state.source.reason ?? 'no time given')}
              </span>
            </span>
          }
        >
          {stage}
        </Panel>
        <Panel className={styles.tablePanel} title="Every muscle" meta="[ and ] step">
          <Legend injured={injured.length > 0} />
          <DataTable
            label="Strain and recovery for each muscle, estimate"
            columns={columns}
            rows={REGION_IDS}
            rowKey={(id) => id}
            selectedKey={chosen}
            onSelect={(key) => choose(key === chosen ? null : (key as RegionId))}
            rowProps={(id) => ({ 'data-region': id })}
          />
        </Panel>
      </div>
    </div>
  );
}

function Load({ region }: { region: BodyState['regions'][RegionId] }) {
  if (region.injured)
    return <span className={styles.hurt}>▲ {share(region.strain) === null ? 'Injured' : percent(region.strain)}</span>;
  return <span>{percent(region.strain)}</span>;
}

function Gauge({
  name,
  value,
  box,
  edge,
  note,
}: {
  name: string;
  value: number | null;
  box: { x: number; y: number; width: number; height: number };
  edge: 'left' | 'right';
  note: string | null;
}) {
  return (
    <div
      className={styles.gauge}
      data-edge={edge}
      style={{ left: box.x + box.width / 2, top: box.y - 12, width: box.width }}
    >
      <span>{name}</span>
      <b data-unknown={value === null ? '' : undefined}>{percent(value)}</b>
      <small>{note}</small>
    </div>
  );
}

/** The same facts for a screen reader, where the panel around the figure draws its own table or none. */
function PlainTable({ state, now }: { state: BodyState; now: number }) {
  return (
    <table className="sr-only">
      <caption>Strain and recovery for each muscle, estimate</caption>
      <thead>
        <tr>
          {['Muscle', 'Strain', 'Recovery', 'Trained'].map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {REGION_IDS.map((id) => {
          const { strain, recovery, lastTrained, injured } = state.regions[id];
          return (
            <tr key={id}>
              <th scope="row">{REGION_NAMES[id]}</th>
              <td>
                {percent(strain)}
                {injured ? ' Injured' : ''}
              </td>
              <td>{percent(recovery)}</td>
              <td>{ago(lastTrained, now)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const FLAT_ROWS = 10;

/** The picture without 3D: every injury, then the most strained muscles as bars. The table has all of them. */
function Flat({
  state,
  injured,
  compact,
  height,
  children,
}: {
  state: BodyState;
  injured: readonly RegionId[];
  compact: boolean;
  height: number;
  children: ReactNode;
}) {
  // A short stage has room for fewer bars. The injuries and the chosen muscle are never left out.
  const room = (height || 720) - 96 - (injured.length ? injured.length * 24 + 16 : 0) - (children ? 136 : 0);
  const known = REGION_IDS.filter((id) => share(state.regions[id].strain) !== null)
    .sort((a, b) => share(state.regions[b].strain)! - share(state.regions[a].strain)!)
    .slice(0, Math.max(0, Math.min(FLAT_ROWS, Math.floor(room / 24))));
  return (
    <div className={styles.flat}>
      <p role="status">
        {compact
          ? '3D is off here. The numbers stay.'
          : '3D is off here. The numbers and the table show the same facts.'}
      </p>
      {injured.length ? (
        <ul className={styles.hurts} aria-label="Injured">
          {injured.map((id) => (
            <li key={id}>
              ▲ {REGION_NAMES[id]} injured, strain {percent(state.regions[id].strain)}
            </li>
          ))}
        </ul>
      ) : null}
      <ol aria-hidden="true">
        {known.map((id) => (
          <li key={id} className={styles.bar}>
            <span>{REGION_NAMES[id]}</span>
            <i style={{ ['--load' as string]: percent(state.regions[id].strain) }} />
            <Load region={state.regions[id]} />
          </li>
        ))}
      </ol>
      {children}
    </div>
  );
}

/** Red is only named when something is injured: a healthy screen has none. */
function Legend({ injured }: { injured: boolean }) {
  const { strong, steel, ember, emberHot, ice, red } = BODY_COLORS;
  return (
    <ul className={styles.legend} aria-label="How to read the body">
      <li>
        <i style={{ background: `linear-gradient(90deg, ${strong}, ${steel}, ${ember}, ${emberHot})` }} />
        <span>skin: strain, rested to high</span>
      </li>
      <li>
        <i style={{ background: `linear-gradient(90deg, transparent, ${ice})`, opacity: 0.7 }} />
        <span>cold light inside: recovered</span>
      </li>
      <li>
        <i style={{ background: `radial-gradient(circle, ${steel} 1px, transparent 1.6px) 0 0 / 7px 8px` }} />
        <span>dots only: strain unknown</span>
      </li>
      <li>
        <i style={{ background: `radial-gradient(circle, ${ice} 1px, transparent 1.6px) 0 0 / 7px 8px` }} />
        <span>blue dots on skin: recovery unknown</span>
      </li>
      {injured ? (
        <li>
          <i style={{ background: `repeating-linear-gradient(135deg, ${red} 0 2px, transparent 2px 6px)` }} />
          <span>hatched: injured</span>
        </li>
      ) : null}
    </ul>
  );
}

/** Moves the leader line and the marks with the body. Written straight to the page, so React does not run each frame. */
function follow(root: HTMLElement, frame: BodyFrame) {
  const q = <T extends Element>(selector: string) => root.querySelector<T>(selector);
  const [wide, high] = [root.clientWidth, root.clientHeight];
  const label = q<HTMLElement>('[data-label]');
  const line = q<SVGPathElement>('[data-leader]');
  const corner = q<SVGPathElement>('[data-corner]');
  const { pick } = frame;
  if (label && pick) {
    const [w, h] = [label.offsetWidth, label.offsetHeight];
    if (root.dataset.dock) {
      // No room beside the figure: the label lies under the feet and the line comes down to it.
      const [x, y] = [Math.round((wide - w) / 2), high - h - 8];
      label.style.transform = `translate(${x}px, ${y}px)`;
      label.style.visibility = 'visible';
      const turn = wide / 2 + pick.side * Math.min(w / 2 - 12, high * 0.145 * Math.max(1, frame.zoom));
      line?.setAttribute(
        'd',
        `M${pick.x.toFixed(1)} ${pick.y.toFixed(1)}L${turn.toFixed(1)} ${(pick.y + 24).toFixed(1)}V${y}`,
      );
      line?.setAttribute('stroke-dasharray', pick.hidden ? '3 4' : 'none');
      corner?.setAttribute('d', brackets(pick.x, pick.y));
      return injuries(root, frame, y - 8);
    }
    // Close beside the figure; when it is zoomed in, out toward the gauge.
    const edge = Math.min(
      Number(root.dataset.gap) * Math.max(1, frame.zoom),
      Number(root.dataset.end) - w,
      wide / 2 - w - 8,
    );
    const x = pick.side === 1 ? wide / 2 + edge : wide / 2 - edge - w;
    const y = Math.max(8, Math.min(high - h - 8, pick.y - 48));
    label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    label.style.visibility = 'visible';
    const end = pick.side === 1 ? x : x + w;
    const title = label.querySelector('strong')!;
    const [ax, ay, ly] = [pick.x, pick.y, Math.round(y + title.offsetTop + title.offsetHeight / 2) + 0.5];
    const bend = end - pick.side * Math.min(24, Math.abs(end - ax) * 0.4);
    line?.setAttribute('d', `M${ax.toFixed(1)} ${ay.toFixed(1)}L${bend.toFixed(1)} ${ly}L${end.toFixed(1)} ${ly}`);
    line?.setAttribute('stroke-dasharray', pick.hidden ? '3 4' : 'none');
    corner?.setAttribute('d', brackets(ax, ay));
  } else {
    line?.setAttribute('d', '');
    corner?.setAttribute('d', '');
  }
  injuries(root, frame, high - 8);
}

const brackets = (x: number, y: number) =>
  [-1, 1].map((s) => `M${(x + s * 4).toFixed(1)} ${(y - 7).toFixed(1)}h${s * 3}v14h${-s * 3}`).join('');

/** Names every injured muscle: beside it, or, when it is turned away, in a row that ends at `floor`. */
function injuries(root: HTMLElement, { pick, injured }: BodyFrame, floor: number) {
  let away = 0;
  for (const { id, x, y, hidden } of injured) {
    const mark = root.querySelector<HTMLElement>(`[data-injury="${id}"]`);
    if (!mark) continue;
    const covered = pick && Math.abs(pick.x - x) < 2 && Math.abs(pick.y - y) < 2;
    mark.style.visibility = covered ? 'hidden' : 'visible';
    mark.querySelector<HTMLElement>('[data-away]')!.hidden = !hidden;
    const [w, h] = [mark.offsetWidth, mark.offsetHeight];
    const place = hidden
      ? [(root.clientWidth - w) / 2, floor - (h + 4) * ++away]
      : [Math.min(x + 12, root.clientWidth - w - 8), y - h / 2];
    mark.style.transform = `translate(${Math.round(place[0]!)}px, ${Math.round(place[1]!)}px)`;
  }
}
