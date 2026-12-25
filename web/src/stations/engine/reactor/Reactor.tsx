import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react';
import { plain } from '../../../look/look';
import { Btn, DataTable, StateChip, type Tone } from '../../../components/kit/kit';
import { TURN_3D, use3dTurn } from '../../../hooks/use3dTurn';
import {
  answerOf,
  arrange,
  coreOf,
  coreText,
  countText,
  MAX_TOOLS,
  NOT_KNOWN,
  percentText,
  rateText,
  ringRadius,
  STAGES,
  STATE_WORD,
  timeText,
} from './layout';
import { readPalette } from './palette';
import { needsOneLine, placeLabels, placeMarks } from './placeLabels';
import {
  createReactorScene,
  type Anchor,
  type ReactorScene,
  type ReactorStats,
} from './reactorScene';
import type { ReactorThree } from './three';
import type {
  ReactorPulseKind,
  ReactorState,
  ReactorTool,
  ReactorToolState,
  Source,
} from './types';
import styles from './Reactor.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
const loadVendoredThree = (): Promise<unknown> => import(/* @vite-ignore */ THREE_SPECIFIER);

/** The ring's outer edge is this part of the canvas's half size; the rest is room for its glow. */
const RING_PART = 1 / 1.09;
/** The one line of words in `compact`, with its space. */
const LINE = 28;
const LABEL_GAP = 16;
const MARK_GAP = 10;
/** A name and a state on two lines, as in the style sheet. */
const LABEL_HEIGHT = 32;

const TONE: Record<ReactorToolState, Tone> = {
  running: 'ok',
  idle: 'idle',
  waiting: 'wait',
  failed: 'fail',
  'signed-out': 'idle',
  unknown: 'idle',
};
const SOURCE_MARK: Record<Source['state'], string> = {
  live: '●',
  stale: '◐',
  sample: '◇',
  unknown: '?',
};

export interface ReactorHandle {
  /** One real event of a tool: one light travels from its bar to the core. */
  pulse(toolId: string, kind: ReactorPulseKind): void;
  /** What the last frame cost. Null before the first one. */
  stats(): ReactorStats | null;
}

export interface ReactorProps {
  state: ReactorState;
  reduced: boolean;
  onSelect: (toolId: string) => void;
  /** For a panel under 600 px: the rings, the core and a mark for each tool. The words are read out, not shown. */
  compact?: boolean;
  className?: string;
  ref?: Ref<ReactorHandle>;
  loadThree?: () => Promise<unknown>;
}

/** The Engine's hero: is the machine working, on what, and is anything wrong. */
export function Reactor({
  state,
  reduced,
  onSelect,
  compact = false,
  className,
  ref,
  loadThree = loadVendoredThree,
}: ReactorProps) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed' | 'lost'>('loading');
  const [attempt, setAttempt] = useState(0);
  const turn = use3dTurn(TURN_3D.hero);
  const [picked, setPicked] = useState<string | null>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [wanted, setWanted] = useState<boolean | null>(plain || null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const scene = useRef<ReactorScene | null>(null);
  /** Measures again. Set while a picture is there. */
  const refit = useRef<(() => void) | null>(null);
  const live = useRef({ state, reduced, picked, marks: false });
  const id = useId();

  const { tools, stages, source } = state;
  const shown = tools.slice(0, MAX_TOOLS);
  const chosen = tools.find((tool) => tool.id === picked) ?? null;
  const chosenId = chosen?.id ?? null;
  const broken = phase === 'failed' || phase === 'lost';
  const place = arrange(space.width, space.height, wanted, compact);
  const { marks } = place;
  const table = broken || place.table;
  const answer = answerOf(state);
  const core = coreOf(state);

  useImperativeHandle(
    ref,
    () => ({
      pulse: (toolId, kind) => scene.current?.pulse(toolId, kind),
      stats: () => scene.current?.stats() ?? null,
    }),
    [],
  );

  useEffect(() => {
    live.current = { state, reduced, picked: chosenId, marks };
  });
  // Marks need less room than names, so the ring changes even when the stage does not.
  useEffect(() => refit.current?.(), [marks]);
  useEffect(() => scene.current?.setReducedMotion(reduced), [reduced]);
  useEffect(() => scene.current?.update(state), [state]);
  useEffect(() => scene.current?.choose(chosenId), [chosenId]);

  useEffect(() => {
    const box = stage.current;
    const holder = slot.current;
    const outer = frame.current;
    if (!turn || !box || !holder || !outer) return;
    let gone = false;
    let made: ReactorScene | null = null;
    // A fresh canvas each time: a context that was let go cannot be used again.
    const canvas = document.createElement('canvas');
    holder.append(canvas);

    let inView = true;
    const wake = () => {
      if (inView && !document.hidden) made?.resume();
      else made?.pause();
    };
    const fit = () => {
      const next = { width: outer.clientWidth, height: outer.clientHeight };
      setSpace((now) => (now.width === next.width && now.height === next.height ? now : next));
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (!width || !height) return;
      const radius = ringRadius(width, height, live.current.marks);
      const size = Math.round((2 * radius) / RING_PART);
      canvas.style.width = canvas.style.height = `${size}px`;
      made?.resize(size, size, window.devicePixelRatio);
    };
    const onAnchors = (anchors: readonly Anchor[]) =>
      seat(box, canvas, anchors, live.current.marks);
    refit.current = fit;

    const lost = (event: Event) => {
      // Without this the browser never gives the context back.
      event.preventDefault();
      // Now, not later: after the context is back its old objects no longer belong to it.
      made?.dispose();
      made = scene.current = null;
      if (!gone) setPhase('lost');
    };
    const restored = () => {
      // The new picture gets a new canvas, so this context has no more use.
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      setPhase('loading');
      setAttempt((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('resize', fit);
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    sizes?.observe(box);
    sizes?.observe(outer);
    const views =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            inView = entries.at(-1)!.isIntersecting;
            wake();
          })
        : null;
    views?.observe(box);
    const skin = new MutationObserver(() => made?.setPalette(readPalette(box)));
    skin.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-contrast'],
    });
    fit();

    loadThree()
      .then((three) => {
        if (gone) return;
        made = createReactorScene(three as ReactorThree, canvas, {
          palette: readPalette(box),
          reducedMotion: live.current.reduced,
          onAnchors,
        });
        scene.current = made;
        fit();
        made.update(live.current.state);
        made.choose(live.current.picked);
        wake();
        setPhase('ready');
      })
      .catch((error: unknown) => {
        if (gone) return;
        console.warn('The reactor picture could not start.', error);
        made?.dispose();
        made = scene.current = null;
        setPhase('failed');
      });

    return () => {
      gone = true;
      refit.current = null;
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('resize', fit);
      sizes?.disconnect();
      views?.disconnect();
      skin.disconnect();
      made?.dispose();
      scene.current = null;
      canvas.remove();
    };
  }, [attempt, loadThree, turn]);

  const move = (by: number) => {
    if (!shown.length) return;
    const at = shown.findIndex((tool) => tool.id === chosenId);
    const next = at < 0 ? (by > 0 ? 0 : shown.length - 1) : (at + by + shown.length) % shown.length;
    setPicked(shown[next]!.id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(-1);
    else if (event.key === 'Home') setPicked(shown[0]?.id ?? null);
    else if (event.key === 'End') setPicked(shown.at(-1)?.id ?? null);
    else if (event.key === 'Enter' && chosenId) onSelect(chosenId);
    else if (event.key === 'Escape' && chosenId) setPicked(null);
    else return;
    event.preventDefault();
    // Escape clears the choice first; the next one leaves the Engine as before.
    event.stopPropagation();
  };

  const under = (event: PointerEvent<HTMLDivElement>): string | null => {
    const label = (event.target as Element).closest<HTMLElement>('[data-tool]')?.dataset.tool;
    if (label) return label;
    const canvas = slot.current?.querySelector('canvas')?.getBoundingClientRect();
    return canvas
      ? (scene.current?.toolAt(event.clientX - canvas.left, event.clientY - canvas.top) ?? null)
      : null;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    scene.current?.lean({
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: 1 - ((event.clientY - box.top) / box.height) * 2,
    });
    setPicked(under(event));
  };
  const onPointerLeave = () => {
    scene.current?.lean(null);
    setPicked(null);
  };

  const words = (
    <>
      <p className={styles.work}>
        {answer.needs ? (
          <>
            <span className={styles.needs}>
              <StateMark state="waiting" />
              <span>{answer.needs}</span>
            </span>{' '}
          </>
        ) : null}
        <span>{answer.work}</span>
      </p>
      {answer.wrong.length ? (
        <p className={styles.wrong}>
          {answer.wrong.map((fault) => (
            <StateChip key={fault.state} tone={TONE[fault.state]}>
              {fault.text}
            </StateChip>
          ))}
        </p>
      ) : answer.needs ? null : (
        <p className={styles.wrong}>
          <StateChip tone={TONE[core.state]}>
            {source.state === 'stale' ? 'Nothing was wrong then' : 'Nothing is wrong'}
          </StateChip>
        </p>
      )}
    </>
  );
  const counts = (
    <dl className={styles.stages} aria-label="Requests by stage">
      {STAGES.map(({ key, label }) => (
        <div key={key} data-stage={key} data-some={stages && stages[key] > 0 ? '' : undefined}>
          <dt>{key === 'doneToday' ? 'Done today' : label}</dt>
          <dd>{stages ? stages[key] : NOT_KNOWN}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div
      className={`${styles.reactor} ${className ?? ''}`}
      data-phase={phase}
      data-beside={place.beside ? '' : undefined}
      data-compact={compact ? '' : undefined}
      data-stacked={place.stacked ? '' : undefined}
      data-marks={marks ? '' : undefined}
      data-chosen={chosen ? '' : undefined}
      data-testid="reactor"
    >
      <div ref={frame} className={styles.frame}>
        {compact ? (
          <div className={styles.line}>
            <SourceMark source={source} short />
            {chosen ? (
              <ShortFacts tool={chosen} />
            ) : coreText(core.word, ringRadius(space.width, space.height - LINE, true)).text ===
              'mark' ? (
              <StateChip tone={TONE[core.state]} aria-hidden="true">
                {core.count} {core.word}
              </StateChip>
            ) : null}
            <div className="sr-only">
              {words}
              {counts}
              <p id={`${id}-facts`} aria-live="polite">
                {chosen ? <Facts tool={chosen} asOf={source.asOf} /> : null}
              </p>
            </div>
          </div>
        ) : (
          <div className={styles.info}>
            <div className={styles.head}>
              <div className={styles.answer}>{words}</div>
              <SourceMark source={source} />
              <Btn
                aria-expanded={table}
                aria-controls={`${id}-table`}
                disabled={broken}
                onClick={() => setWanted(!table)}
              >
                Table
              </Btn>
            </div>
            {counts}
            <p className={styles.facts} id={`${id}-facts`} aria-live="polite">
              {chosen ? <Facts tool={chosen} asOf={source.asOf} /> : <Key tools={tools} />}
            </p>
          </div>
        )}

        <div className={styles.main}>
          <div
            ref={stage}
            className={styles.stage}
            role="listbox"
            tabIndex={0}
            aria-label="Tools on the reactor"
            aria-describedby={`${id}-facts`}
            aria-activedescendant={
              chosenId && shown.includes(chosen!) ? `${id}-${chosenId}` : undefined
            }
            hidden={broken}
            onKeyDown={onKeyDown}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
            onClick={(event) => {
              const tool = under(event as unknown as PointerEvent<HTMLDivElement>);
              if (tool) onSelect(tool);
            }}
            onBlur={() => setPicked(null)}
          >
            <div ref={slot} className={styles.canvas} aria-hidden="true" />
            <svg className={styles.lines} aria-hidden="true">
              {shown.map((tool) => (
                <line
                  key={tool.id}
                  data-line={tool.id}
                  data-on={tool.id === chosenId ? '' : undefined}
                />
              ))}
            </svg>
            {shown.map((tool) => (
              <div
                key={tool.id}
                id={`${id}-${tool.id}`}
                role="option"
                aria-selected={tool.id === chosenId}
                aria-label={sentence(tool, source.asOf)}
                className={styles.label}
                data-tool={tool.id}
              >
                {marks ? (
                  <StateMark state={tool.state} />
                ) : (
                  <>
                    <b>{tool.name}</b>
                    <StateChip tone={TONE[tool.state]}>
                      <span className={styles.word}>{STATE_WORD[tool.state]}</span>
                    </StateChip>
                  </>
                )}
              </div>
            ))}
          </div>

          {broken ? (
            <div className={styles.notice} role="status">
              <span>
                {phase === 'lost'
                  ? 'The 3D picture stopped. The table has the same facts.'
                  : '3D is off here. The table has the same facts.'}
              </span>
              <Btn
                onClick={() => {
                  setPhase('loading');
                  setAttempt((n) => n + 1);
                }}
              >
                Try 3D again
              </Btn>
            </div>
          ) : null}

          <div id={`${id}-table`} className={styles.table} hidden={!table}>
            <DataTable<ReactorTool>
              label="Tools"
              rows={tools}
              rowKey={(tool) => tool.id}
              selectedKey={chosenId}
              onSelect={onSelect}
              columns={[
                { key: 'name', label: 'Tool', render: (tool) => tool.name },
                {
                  key: 'state',
                  label: 'State',
                  render: (tool) => (
                    <StateChip tone={TONE[tool.state]}>{STATE_WORD[tool.state]}</StateChip>
                  ),
                },
                { key: 'active', label: 'Runs', render: (tool) => cell(countText(tool.active)) },
                { key: 'share', label: 'Share', render: (tool) => cell(percentText(tool.share)) },
                {
                  key: 'rate',
                  label: 'Events/s',
                  render: (tool) => cell(rateText(tool.eventsPerSecond).replace('/s', '')),
                },
                {
                  key: 'last',
                  label: 'Last event',
                  render: (tool) => cell(timeText(tool.lastEventAt, source.asOf)),
                },
                {
                  key: 'left',
                  label: 'Limit left',
                  render: (tool) => cell(percentText(tool.limitLeft)),
                },
              ]}
            />
            <p className={styles.note}>
              Runs alive: {countText(state.alive ?? Number.NaN)}. In the core: {core.count}{' '}
              {core.word}.
              {tools.length > MAX_TOOLS
                ? ` The ring shows the first ${MAX_TOOLS} of ${tools.length} tools.`
                : ''}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A full table of "Not known" is hard to read; a short dash with the words for a screen reader is not. */
const cell = (text: string) =>
  text === NOT_KNOWN ? (
    <span className={styles.none} title={NOT_KNOWN}>
      <span aria-hidden="true">?</span>
      <span className="sr-only">{NOT_KNOWN}</span>
    </span>
  ) : (
    text
  );

/** The state as a shape alone, close to those in the core and on the ring. For a ring without names. */
function StateMark({ state }: { state: ReactorToolState }) {
  return (
    <svg className={styles.mark} data-state={state} viewBox="-6 -6 12 12" aria-hidden="true">
      {state === 'failed' ? <path d="M0 -5 5.4 4.5H-5.4Z" /> : null}
      {state === 'waiting' ? <path d="M0 -5.5 5.5 0 0 5.5 -5.5 0Z" /> : null}
      {state === 'running' ? <circle r="3.6" /> : null}
      {state === 'idle' ? <circle className={styles.open} r="3.4" /> : null}
      {state === 'signed-out' ? (
        <rect
          className={styles.open}
          x="-4"
          y="-4"
          width="8"
          height="8"
          strokeDasharray="2.4 1.6"
        />
      ) : null}
      {state === 'unknown' ? (
        <text textAnchor="middle" y="4.2">
          ?
        </text>
      ) : null}
    </svg>
  );
}

const ShortFacts = ({ tool }: { tool: ReactorTool }) => (
  <span className={styles.short} aria-hidden="true">
    <b>{tool.name}</b> {STATE_WORD[tool.state]} ·{' '}
    {Number.isFinite(tool.active)
      ? `${tool.active} ${tool.active === 1 ? 'run' : 'runs'}`
      : 'runs not known'}
  </span>
);

function SourceMark({ source, short }: { source: Source; short?: boolean }) {
  return (
    <p className={styles.source} data-source={source.state} title={source.reason}>
      <span aria-hidden="true">{SOURCE_MARK[source.state]}</span>{' '}
      <b>{source.state.toUpperCase()}</b>
      {source.asOf && !short ? <span> · as of {timeText(source.asOf, null)}</span> : null}
      {source.reason && !short ? <span className={styles.reason}>{source.reason}</span> : null}
    </p>
  );
}

/** What the ring's marks mean, each beside a small drawing of it. Only those that a reading has drawn. */
function Key({ tools }: { tools: readonly ReactorTool[] }) {
  const shared = tools.some((tool) => tool.share !== null && tool.share > 0);
  const signs = [
    { on: shared, name: 'Length', means: 'share of today', draw: 'M0 5h15M0 6h15M0 7h15' },
    { on: shared, name: 'One tick', means: '1%', draw: 'M1 3v6M6 3v6M11 3v6M16 3v6M21 3v6' },
    {
      on: tools.some((tool) => Number.isFinite(tool.active)),
      name: 'Lines',
      means: 'active runs',
      draw: 'M0 2.5h24M0 6h24M0 9.5h24',
    },
    {
      on: tools.some((tool) => Number.isFinite(tool.eventsPerSecond)),
      name: 'Brightness',
      means: 'events a second',
      draw: null,
    },
  ];
  return (
    <span className={styles.key}>
      {signs
        .filter((sign) => sign.on)
        .map(({ name, means, draw }) => (
          <span key={name} className={styles.sign}>
            <svg viewBox="0 0 24 12" aria-hidden="true">
              {name === 'Length' ? <path className={styles.rest} d="M15 6h9" /> : null}
              {draw ? (
                <path d={draw} />
              ) : (
                [0.25, 0.5, 0.75, 1].map((light, i) => (
                  <rect key={light} x={i * 6} y="3" width="5" height="6" opacity={light} />
                ))
              )}
            </svg>
            <b>{name}</b> <span>{means}</span>
          </span>
        ))}
    </span>
  );
}

const Facts = ({ tool, asOf }: { tool: ReactorTool; asOf: string | null }) => (
  <span className={styles.key} data-chosen="">
    <span>
      <b>{tool.name}</b> {STATE_WORD[tool.state]}
    </span>
    <span>Runs: {countText(tool.active)}</span>
    <span>Share: {percentText(tool.share)}</span>
    <span>Last event: {timeText(tool.lastEventAt, asOf)}</span>
    <span>Limit left: {percentText(tool.limitLeft)}</span>
    <span>Events: {rateText(tool.eventsPerSecond)}</span>
  </span>
);

const sentence = (tool: ReactorTool, asOf: string | null) =>
  [
    tool.name,
    STATE_WORD[tool.state],
    `active runs ${countText(tool.active)}`,
    `share of today ${percentText(tool.share)}`,
    `events ${rateText(tool.eventsPerSecond)}`,
    `last event ${timeText(tool.lastEventAt, asOf)}`,
    `limit left ${percentText(tool.limitLeft)}`,
  ].join(', ');

/** Writes the labels' places straight to the page, so React does not run while the machine leans. */
function seat(
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  anchors: readonly Anchor[],
  marks: boolean,
) {
  const frame = { width: stage.clientWidth, height: stage.clientHeight };
  const size = canvas.clientWidth;
  const dx = (frame.width - size) / 2;
  const dy = (frame.height - size) / 2;
  const find = (kind: string, id: string) =>
    stage.querySelector<HTMLElement>(`[data-${kind}="${CSS.escape(id)}"]`);
  const oneLine = !marks && needsOneLine(anchors.length, frame.height, LABEL_HEIGHT);
  if (stage.hasAttribute('data-one') !== oneLine) stage.toggleAttribute('data-one', oneLine);
  const items = anchors.flatMap(({ id, x, y }) => {
    const label = find('tool', id);
    return label
      ? [{ id, label, x: x + dx, y: y + dy, width: label.offsetWidth, height: label.offsetHeight }]
      : [];
  });
  // The side that leans to the viewer is a little larger than the ring at rest.
  const edge = (size / 2) * RING_PART * 1.025;
  const places = marks
    ? placeMarks(items, frame, edge + MARK_GAP)
    : placeLabels(items, frame, edge + LABEL_GAP);
  places.forEach(({ left, top }, i) => {
    const { id, label, x, y, width, height } = items[i]!;
    label.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    const line = find('line', id);
    if (!line) return;
    const right = left + width / 2 > frame.width / 2;
    label.dataset.side = right ? 'right' : 'left';
    line.setAttribute('x1', x.toFixed(1));
    line.setAttribute('y1', y.toFixed(1));
    line.setAttribute('x2', (right ? left - 4 : left + width + 4).toFixed(1));
    line.setAttribute('y2', (top + height / 2).toFixed(1));
  });
}
