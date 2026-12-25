import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import { Meta } from '../kit/kit';
import { prepare, useCanvas, type Draw, type Ink } from './canvas';
import { Frame, Verdict } from './Frame';
import { useStill, useWidth } from './hooks';
import type { DeckTone, Signal } from './types';
import { layoutWire, markPoint, pathLength, pointAt, type Point } from './wireLayout';
import styles from './Wire.module.css';

export interface WireNode {
  id: string;
  label: string;
  /** The second line when there is no signal, for example a machine name. */
  note?: string;
  signal?: Signal;
}

export interface WireEdge {
  id: string;
  from: string;
  to: string;
  signal?: Signal;
}

export interface WireHandle {
  /** Sends one packet along an edge. Call it once for each real message. False when there is no such edge. */
  pulse: (edgeId: string) => boolean;
}

const TRAVEL_MS = 700;
const TAIL = 24;

const EDGE_INK: Record<DeckTone, Exclude<keyof Ink, 'glow'>> = {
  ok: 'strong',
  run: 'hot',
  wait: 'amber',
  fail: 'red',
  idle: 'strong',
};
const EDGE_DASH: Record<DeckTone, number[]> = {
  ok: [],
  run: [],
  wait: [6, 4],
  fail: [2, 4],
  idle: [1, 4],
};

const CHARACTER = 7.25;

/** Room for the longest line in a node, with the mark of its chip, the padding and the border. */
function roomFor(nodes: readonly WireNode[]): number {
  const line = (node: WireNode) => {
    const second = node.signal ? node.signal.word.length + 2 : (node.note?.length ?? 0);
    return Math.max(node.label.length, second);
  };
  return Math.ceil(Math.max(0, ...nodes.map(line)) * CHARACTER) + 18;
}

function trace(context: CanvasRenderingContext2D, path: readonly Point[]) {
  context.beginPath();
  // Half a pixel puts a line of 1px on one row of pixels.
  path.forEach(({ x, y }, index) => {
    const at = [Math.floor(x) + 0.5, Math.floor(y) + 0.5] as const;
    if (index) context.lineTo(...at);
    else context.moveTo(...at);
  });
  context.stroke();
}

/** Nodes and the wires between them. A packet moves only when `pulse` is called. */
export function Wire({
  label,
  nodes,
  edges,
  onPick,
  picked,
  ref,
}: {
  label: string;
  nodes: readonly WireNode[];
  edges: readonly WireEdge[];
  /** Makes the nodes buttons. */
  onPick?: (nodeId: string) => void;
  picked?: string | null;
  ref?: Ref<WireHandle>;
}) {
  const [box, width, measured] = useWidth<HTMLDivElement>(480);
  const still = useStill();
  const layout = useMemo(
    () =>
      layoutWire(
        // The first render is never painted, so the nodes wait for the true width.
        measured ? nodes.map((node) => node.id) : [],
        edges,
        width,
        roomFor(nodes),
      ),
    [nodes, edges, width, measured],
  );
  const height = Math.max(1, layout.height);

  const draw = useCallback<Draw>(
    (context, ink) => {
      const tone = (edge: WireEdge) => edge.signal?.tone ?? 'ok';
      // Plain wires first, so that a wire with a problem lies on top.
      const ordered = [...edges].sort(
        (a, b) => Number(tone(a) !== 'ok') - Number(tone(b) !== 'ok'),
      );
      context.lineWidth = 1;
      for (const edge of ordered) {
        const path = layout.paths.get(edge.id);
        if (!path) continue;
        const color = ink[EDGE_INK[tone(edge)]];
        context.strokeStyle = color;
        context.fillStyle = color;
        context.setLineDash(EDGE_DASH[tone(edge)]);
        trace(context, path);
        context.setLineDash([]);
        const end = path[path.length - 1]!;
        const before = path[path.length - 2]!;
        context.beginPath();
        if (before.x === end.x) {
          const x = Math.floor(end.x) + 0.5;
          context.moveTo(x, end.y);
          context.lineTo(x - 3, end.y - 6);
          context.lineTo(x + 3, end.y - 6);
        } else {
          const y = Math.floor(end.y) + 0.5;
          context.moveTo(end.x, y);
          context.lineTo(end.x - 6, y - 3);
          context.lineTo(end.x - 6, y + 3);
        }
        context.fill();
        if (tone(edge) === 'fail') {
          const mark = markPoint(path);
          const x = Math.floor(mark.x) + 0.5;
          const middle = Math.floor(mark.y) + 0.5;
          context.clearRect(x - 5, middle - 5, 10, 10);
          context.beginPath();
          context.moveTo(x - 4, middle - 4);
          context.lineTo(x + 4, middle + 4);
          context.moveTo(x + 4, middle - 4);
          context.lineTo(x - 4, middle + 4);
          context.stroke();
        }
      }
    },
    [edges, layout],
  );
  const wires = useCanvas(width, height, draw);

  // Packets have their own layer. Its loop runs only while one is on the way.
  const packets = useRef<HTMLCanvasElement>(null);
  const flying = useRef<Array<{ edge: string; start: number }>>([]);
  const frame = useRef(0);
  const scene = useRef({ paths: layout.paths, width, height, still });
  useEffect(() => {
    scene.current = { paths: layout.paths, width, height, still };
  }, [layout, width, height, still]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useImperativeHandle(ref, () => {
    const step = (time: number) => {
      frame.current = 0;
      const now = scene.current;
      flying.current = flying.current.filter(
        (packet) => time - packet.start < TRAVEL_MS && now.paths.has(packet.edge),
      );
      const ready = packets.current && prepare(packets.current, now.width, now.height);
      if (!ready) {
        flying.current = [];
        return;
      }
      const { context, ink } = ready;
      context.strokeStyle = ink.hot;
      context.fillStyle = ink.hot;
      for (const packet of flying.current) {
        const path = now.paths.get(packet.edge)!;
        if (now.still) {
          // No travel: the whole wire is lit for the same time.
          trace(context, path);
          continue;
        }
        const total = pathLength(path);
        const at = (Math.max(0, time - packet.start) / TRAVEL_MS) * (total + TAIL);
        for (let back = TAIL; back > 0; back -= 2) {
          const distance = at - back;
          if (distance < 0 || distance > total) continue;
          const { x, y } = pointAt(path, distance);
          context.globalAlpha = 1 - back / TAIL;
          context.fillRect(Math.floor(x), Math.floor(y), 2, 1);
        }
        context.globalAlpha = 1;
        if (at <= total) {
          const { x, y } = pointAt(path, at);
          context.fillRect(Math.floor(x) - 2, Math.floor(y) - 2, 5, 5);
        }
      }
      if (flying.current.length) frame.current = requestAnimationFrame(step);
    };
    return {
      pulse: (edge) => {
        if (!scene.current.paths.has(edge)) return false;
        flying.current.push({ edge, start: performance.now() });
        if (!frame.current) frame.current = requestAnimationFrame(step);
        return true;
      },
    };
  }, []);

  const names = new Map(nodes.map((node) => [node.id, node.label]));
  const trouble = edges.filter(
    (edge) => edge.signal?.tone === 'wait' || edge.signal?.tone === 'fail',
  );
  return (
    <Frame
      label={label}
      text={
        <ul>
          {edges.map((edge) => (
            <li key={edge.id}>
              {names.get(edge.from) ?? edge.from} to {names.get(edge.to) ?? edge.to}
              {edge.signal ? `: ${edge.signal.word}` : ''}
            </li>
          ))}
        </ul>
      }
    >
      <div ref={box} className={styles.field} data-mode={layout.mode} style={{ height }}>
        <canvas ref={wires} style={{ width, height }} aria-hidden="true" />
        <canvas
          ref={packets}
          className={styles.packets}
          style={{ width, height }}
          aria-hidden="true"
        />
        {nodes.map((node) => {
          const at = layout.boxes.get(node.id);
          if (!at) return null;
          const shared = {
            className: styles.node,
            style: { left: at.x, top: at.y, width: at.w, height: at.h },
            'data-tone': node.signal?.tone,
          };
          const content = (
            <>
              <span className={styles.name} title={node.label}>
                {node.label}
              </span>
              {node.signal ? (
                <Verdict signal={node.signal} />
              ) : (
                <Meta className={styles.name}>{node.note}</Meta>
              )}
            </>
          );
          return onPick ? (
            <button
              key={node.id}
              type="button"
              {...shared}
              aria-pressed={picked === undefined ? undefined : picked === node.id}
              onClick={() => onPick(node.id)}
            >
              {content}
            </button>
          ) : (
            <div key={node.id} {...shared}>
              {content}
            </div>
          );
        })}
      </div>
      {nodes.length === 0 ? <Meta>no nodes known</Meta> : null}
      {trouble.length ? (
        <ul className={styles.trouble} aria-hidden="true">
          {trouble.map((edge) => (
            <li key={edge.id}>
              <Meta>
                {names.get(edge.from) ?? edge.from} → {names.get(edge.to) ?? edge.to}
              </Meta>
              <Verdict signal={edge.signal!} />
            </li>
          ))}
        </ul>
      ) : null}
    </Frame>
  );
}
