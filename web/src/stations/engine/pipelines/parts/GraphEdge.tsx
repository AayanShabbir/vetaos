import type { PipelineEdgeLayout } from '../../../../data/savant';
import { lengthOf, pathOf, stretch, type Point } from '../run/graphGeometry';
import type { Handover } from '../run/runModel';
import { fmtDuration } from './runTimelineModel';
import styles from './PipelineGraph.module.css';

const TAIL = 32;
const PIECES = 4;

const STATE: Record<Handover['state'], string> = {
  idle: 'not handed over yet',
  held: 'held until you approve',
  broken: 'broken, the task before failed',
  moving: 'handed over, waits to be picked up',
  parked: 'handed over, waits at the next task',
  delivered: 'handed over and picked up',
};

/** A dependency. Its packet is a real handover: it leaves with the result and lands when the next task starts. */
export function GraphEdge({
  edge,
  points,
  handover,
  critical,
  touched,
  cause,
  names,
}: {
  edge: PipelineEdgeLayout;
  points: readonly Point[];
  handover: Handover;
  critical: boolean;
  /** It starts or ends at the chosen task. */
  touched: boolean;
  /** The failure that is taken apart came along here. */
  cause: boolean;
  names: readonly [string, string];
}) {
  const d = pathOf(points);
  const total = lengthOf(points);
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const goes = end.x > start.x;
  const waited = 'waited' in handover ? handover.waited : null;
  const [middle] = stretch(points, total / 2, total / 2);
  const share =
    handover.state === 'moving' ? handover.share : handover.state === 'parked' ? 1 : null;
  // The packet stays clear of the cards at both ends.
  const head = share === null ? null : 4 + share * Math.max(0, total - 12);

  return (
    <g
      className={`pipeline-edge-group ${styles.edge}`}
      data-edge-source={edge.sourceId}
      data-edge-target={edge.targetId}
      data-edge-state={edge.edgeState}
      data-handover={handover.state}
      data-critical={critical || undefined}
      data-touched={touched || undefined}
      data-cause={cause || undefined}
    >
      <title>{`${names[0]} to ${names[1]}: ${STATE[handover.state]}${waited ? `, waited ${fmtDuration(waited)}` : ''}${critical ? '. On the critical path' : ''}`}</title>
      <path d={d} data-line className={styles.line} />
      {critical ? <path d={d} data-line className={styles.core} /> : null}
      {goes ? <path className={styles.arrow} d={`M${end.x} ${end.y}l-6 -4v8z`} /> : null}
      {handover.state === 'held' ? (
        <path className={styles.held} d={`M${start.x + 10} ${start.y - 6}l6 6-6 6-6-6z`} />
      ) : null}
      {handover.state === 'broken' && middle ? (
        <path className={styles.broken} d={`M${middle.x - 5} ${middle.y - 5}l10 10m0-10l-10 10`} />
      ) : null}
      {critical && handover.state === 'delivered' && waited && goes && end.x - start.x >= 80 ? (
        <text className={styles.waited} x={start.x + 8} y={start.y - 8}>
          {fmtDuration(waited)}
        </text>
      ) : null}
      {head === null ? null : (
        <g className={styles.packet} data-testid="pipelines-packet">
          {handover.state === 'moving'
            ? Array.from({ length: PIECES }, (_, piece) => {
                const from = head - TAIL + (piece * TAIL) / PIECES;
                const to = from + TAIL / PIECES;
                return to <= 0 ? null : (
                  <path
                    key={piece}
                    className={styles.tail}
                    d={pathOf(stretch(points, Math.max(0, from), to))}
                    style={{ opacity: (piece + 1) / (PIECES + 1) }}
                  />
                );
              })
            : null}
          {stretch(points, head, head)
            .slice(0, 1)
            .map(({ x, y }) => (
              <rect key="head" x={x - 4} y={y - 4} width={8} height={8} />
            ))}
        </g>
      )}
    </g>
  );
}
