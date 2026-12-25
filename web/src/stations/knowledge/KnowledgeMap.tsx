import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react';
import { prepare } from '../../components/deck/canvas';
import { useSkinKey, useStill } from '../../components/deck/hooks';
import {
  buildModel,
  drawFocus,
  drawGround,
  fitCamera,
  nodeAt,
  nodeTowards,
  toScreen,
  toWorld,
  type Box,
  type Camera,
  type View,
} from './mapDraw';
import type { Place } from './knowledgeAnchor';
import { useKnowledgeFocus } from './knowledgeSelection';
import { findContours } from './mapLayout';
import { ageOf, plural, type VaultIndex } from './vault';
import styles from './KnowledgeMap.module.css';

export interface MapHandle {
  zoom: (factor: number) => void;
  fit: () => void;
  goTo: (id: string) => void;
}

const FLIGHT_MS = 220;
const NEAREST = 7;
const HEIGHTS = [0.5, 2, 5, 9, 14, 20];
const RIM = 12;
const EDGE = 96;

const ease = (t: number) => 1 - (1 - t) ** 3;
const canDraw = () => typeof Path2D === 'function';

function useSize() {
  const [size, setSize] = useState<View>({ width: 0, height: 0 });
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const read = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    read();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** The parts beside the map that stand over it, in the pixels of the map. */
function coveredBy(canvas: HTMLElement): Box[] {
  const from = canvas.getBoundingClientRect();
  const parts = canvas.closest('[data-map-view]')?.querySelectorAll('[data-over-map]') ?? [];
  return [...parts].map((part) => {
    const { left, top, width, height } = part.getBoundingClientRect();
    return { x: left - from.left - 4, y: top - from.top - 4, w: width + 8, h: height + 8 };
  });
}

function describe(index: VaultIndex, id: string): string {
  const note = index.byId.get(id);
  if (!note) return '';
  const age = ageOf(note, index.vault.today);
  return [
    note.title,
    note.topic,
    plural(index.near.get(id)!.size, 'link'),
    age === null ? 'check date not known' : `checked ${plural(age, 'day')} ago`,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * The hero: every note as a mark, every link as a line, and the number of notes as height. Two canvases:
 * the ground is drawn only when the camera or the notes change, the front one when the owner points.
 */
export function KnowledgeMap({
  index,
  places,
  limit,
  chosen,
  trail,
  hits,
  onOpen,
  ref,
}: {
  index: VaultIndex;
  places: ReadonlyMap<string, Place>;
  /** Days after which a note counts as unchecked. */
  limit: number;
  chosen: string | null;
  trail: readonly string[];
  /** The notes that answer the question, or null when nothing is asked. */
  hits: ReadonlySet<string> | null;
  onOpen: (id: string) => void;
  ref?: Ref<MapHandle>;
}) {
  const [box, view] = useSize();
  const ground = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const flight = useRef(0);
  const names = useRef<ReturnType<typeof drawGround>>(new Map());
  const drag = useRef<{ x: number; y: number; camera: Camera; moved: boolean } | null>(null);
  const [moved, setMoved] = useState<Camera | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const still = useStill();
  const skin = useSkinKey();
  const help = useId();
  const focus = useKnowledgeFocus();

  const fitted = useMemo(() => fitCamera(view), [view]);
  const camera = moved ?? fitted;
  const latest = useRef({ camera, view, fitted, places, still });
  useEffect(() => {
    latest.current = { camera, view, fitted, places, still };
  });

  const contours = useMemo(
    () =>
      canDraw()
        ? findContours(
            index.vault.notes.flatMap((note) => (note.topic ? (places.get(note.id) ?? []) : [])),
            HEIGHTS,
          )
        : [],
    [index, places],
  );
  const model = useMemo(
    () => (canDraw() ? buildModel(index, places, contours, limit) : null),
    [index, places, contours, limit],
  );
  const topicCounts = useMemo(
    () => new Map(index.topics.map(({ name, notes }) => [name, notes.length])),
    [index],
  );

  const fly = useCallback((to: Camera | null) => {
    cancelAnimationFrame(flight.current);
    const from = latest.current.camera;
    const end = to ?? latest.current.fitted;
    let start: number | null = null;
    const step = (time: number) => {
      start ??= time;
      const part = latest.current.still ? 1 : Math.min(1, (time - start) / FLIGHT_MS);
      if (part === 1) {
        setMoved(to);
        return;
      }
      const t = ease(part);
      setMoved({
        x: from.x + (end.x - from.x) * t,
        y: from.y + (end.y - from.y) * t,
        scale: from.scale * (end.scale / from.scale) ** t,
      });
      flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => cancelAnimationFrame(flight.current), []);

  const limitScale = useCallback(
    (scale: number) => Math.min(NEAREST, Math.max(latest.current.fitted.scale * 0.8, scale)),
    [],
  );
  const zoomAt = useCallback(
    (factor: number, at: Place | null, glide: boolean) => {
      const { camera: now, view: size } = latest.current;
      const scale = limitScale(now.scale * factor);
      const point = at ?? { x: size.width / 2, y: size.height / 2 };
      const world = toWorld(now, size, point);
      const next = {
        x: world.x - (point.x - size.width / 2) / scale,
        y: world.y - (point.y - size.height / 2) / scale,
        scale,
      };
      if (glide) fly(next);
      else {
        cancelAnimationFrame(flight.current);
        setMoved(next);
      }
    },
    [fly, limitScale],
  );
  /** Moves the map only when the note would be outside the view, and then no more than it needs. */
  const show = useCallback(
    (id: string) => {
      const { camera: now, view: size, places: all } = latest.current;
      const at = all.get(id);
      if (!at || !size.width) return;
      const { x, y } = toScreen(now, size, at);
      if (x > RIM && y > RIM && x < size.width - RIM && y < size.height - RIM) return;
      const into = (value: number, room: number) =>
        value - Math.min(Math.max(value, EDGE), Math.max(EDGE, room - EDGE));
      fly({
        x: now.x + into(x, size.width) / now.scale,
        y: now.y + into(y, size.height) / now.scale,
        scale: now.scale,
      });
    },
    [fly],
  );
  useImperativeHandle(
    ref,
    () => ({
      zoom: (factor) => zoomAt(factor, null, true),
      fit: () => fly(null),
      goTo: (id) => {
        const at = latest.current.places.get(id);
        if (at) fly({ x: at.x, y: at.y, scale: Math.max(2.4, latest.current.camera.scale) });
      },
    }),
    [fly, zoomAt],
  );
  useEffect(() => {
    if (focus) show(focus);
  }, [focus, show]);

  // React's wheel listener cannot stop the page from moving, so this one is added by hand.
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0016));
      zoomAt(factor, { x: event.clientX - rect.left, y: event.clientY - rect.top }, false);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    if (!ground.current || !model || !view.width) return;
    const ready = prepare(ground.current, view.width, view.height);
    if (!ready) return;
    const font = getComputedStyle(ground.current).fontFamily;
    names.current = drawGround(ready.context, ready.ink, ready.ratio, font, model, camera, view, {
      quiet: hits !== null,
      topicCounts,
      covered: coveredBy(ground.current),
    });
  }, [model, camera, view, hits, topicCounts, skin]);

  useEffect(() => {
    if (!front.current || !model || !view.width) return;
    const ready = prepare(front.current, view.width, view.height);
    if (!ready) return;
    const style = getComputedStyle(front.current);
    drawFocus(
      ready.context,
      ready.ink,
      style.fontFamily,
      index,
      model,
      camera,
      view,
      names.current,
      {
        chosen,
        hover,
        hits,
        trail,
        accent: style.getPropertyValue('--hv-accent').trim(),
      },
    );
  }, [index, model, camera, view, chosen, hover, hits, trail, skin]);

  const pointOf = (event: PointerEvent<HTMLElement>): Place => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const held = drag.current;
    const at = pointOf(event);
    if (!held) {
      if (model) setHover(nodeAt(model, camera, view, at));
      return;
    }
    const dx = at.x - held.x;
    const dy = at.y - held.y;
    if (!held.moved && Math.hypot(dx, dy) < 4) return;
    held.moved = true;
    setDragging(true);
    setMoved({
      ...held.camera,
      x: held.camera.x - dx / held.camera.scale,
      y: held.camera.y - dy / held.camera.scale,
    });
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const held = drag.current;
    drag.current = null;
    setDragging(false);
    if (!held || held.moved || !model) return;
    const id = nodeAt(model, camera, view, pointOf(event));
    if (id) onOpen(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrows: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const arrow = Object.hasOwn(arrows, event.key) ? arrows[event.key]! : null;
    if (arrow && event.shiftKey) {
      setMoved({
        ...camera,
        x: camera.x + (arrow[0] * 80) / camera.scale,
        y: camera.y + (arrow[1] * 80) / camera.scale,
      });
    } else if (arrow) {
      if (!model) return;
      const next = nodeTowards(index, model, hover ?? chosen ?? index.vault.start, ...arrow);
      setHover(next);
      show(next);
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (hover) onOpen(hover);
    } else if (event.key === '+' || event.key === '=') zoomAt(1.4, null, true);
    else if (event.key === '-') zoomAt(1 / 1.4, null, true);
    else if (event.key === '0') fly(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div ref={box} className={styles.map}>
      <div
        ref={field}
        className={styles.field}
        data-testid="knowledge-map"
        data-over={hover ? '' : undefined}
        data-dragging={dragging || undefined}
        role="application"
        tabIndex={0}
        aria-label={`Map of ${plural(index.vault.notes.length, 'note')} and ${plural(index.linkCount, 'link')}`}
        aria-describedby={help}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          cancelAnimationFrame(flight.current);
          drag.current = { ...pointOf(event), camera, moved: false };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        <canvas ref={ground} style={view} aria-hidden="true" />
        <canvas ref={front} style={view} aria-hidden="true" />
      </div>
      <span id={help} className="sr-only">
        Arrow keys go from note to note, Enter opens one. Plus and minus zoom, 0 shows the whole
        map, Shift with an arrow moves it.
      </span>
      <span className="sr-only" aria-live="polite">
        {hover ? describe(index, hover) : ''}
      </span>
    </div>
  );
}
