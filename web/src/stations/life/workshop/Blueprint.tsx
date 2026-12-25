import type { KeyboardEvent } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { ActionButton } from '../../../actions/ActionButton';
import { pressProps } from './bay/useActions';
import { useBox } from './bay/useBox';
import {
  ANCHORS,
  BOUNDS,
  EXPLODED,
  FRONT,
  GUIDES,
  isometric,
  LEVELS,
  PLAN,
  SIZE,
  type Solid,
  type Vec,
} from './lampGeometry';
import styles from './Blueprint.module.css';

export interface BlueprintPart {
  id: string;
  title: string;
  main: string;
  meta: string;
}

const LABEL = 256;
const PART_HIGH = 58;
const NOTE_HIGH = 34;
/** Below this width the callouts go under the drawing. */
const NARROW = 840;
/** From this width on there is room for the flat views too. */
const SHEET = 1500;

const NOTES: ReadonlyArray<{ id: string; label: string; side: 'left' | 'right'; at: Vec }> = [
  { id: 'lamp', label: 'Lamp head', side: 'right', at: [SIZE.long / 2 + 30, SIZE.deep / 2 - 10, LEVELS.lamp + 8] },
  { id: 'board', label: 'Board', side: 'left', at: [12, SIZE.deep - 5, LEVELS.board + 1] },
  { id: 'tray', label: 'Tray', side: 'left', at: [10, SIZE.deep, 9] },
];

const SIDE: Record<string, 'left' | 'right'> = { 'part-r1': 'left', 'part-r3': 'right', 'part-c2': 'right' };

function Drawing({
  solids,
  selectedId,
  action,
}: {
  solids: readonly Solid[];
  selectedId: string;
  action: NamedAction;
}) {
  return solids.map((solid, index) => (
    <g
      key={index}
      className={solid.part ? styles.part : styles.base}
      data-chosen={solid.part === selectedId || undefined}
      {...(solid.part ? pressProps(action, solid.part) : {})}
    >
      {solid.shapes.map((shape, at) => (
        <path key={at} data-kind={shape.kind} d={shape.d} />
      ))}
    </g>
  ));
}

/** A flat view with its size written along two sides. */
function FlatView({
  title,
  solids,
  long,
  high,
  box,
  selectedId,
  action,
}: {
  title: string;
  solids: readonly Solid[];
  long: number;
  high: number;
  /** Left, top, width and height of the drawing in its own units. */
  box: readonly [number, number, number, number];
  selectedId: string;
  action: NamedAction;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 480, height: 320 });
  const [left, top, wide, tall] = box;
  const scale = Math.max(0.1, Math.min((width - 72) / wide, (height - 72) / tall));
  const x0 = Math.round((width - 40 - wide * scale) / 2) + 40;
  const y0 = 28;
  const x1 = x0 + wide * scale;
  const y1 = y0 + tall * scale;
  return (
    <div ref={ref} className={styles.flat}>
      <span className={styles.flatName}>{title}</span>
      <svg width={width} height={height} aria-hidden="true">
        <g transform={`translate(${x0 - left * scale} ${y0 - top * scale}) scale(${scale})`}>
          <Drawing solids={solids} selectedId={selectedId} action={action} />
        </g>
        <path
          className={styles.size}
          d={`M${x0} ${y1 + 6}v14M${x1} ${y1 + 6}v14M${x0} ${y1 + 14}H${x1}M${x0 - 20} ${y0}h14M${x0 - 20} ${y1}h14M${x0 - 14} ${y0}V${y1}`}
        />
        <text className={styles.sizeText} x={(x0 + x1) / 2} y={y1 + 30} textAnchor="middle">
          {long} mm
        </text>
        <text
          className={styles.sizeText}
          x={x0 - 22}
          y={(y0 + y1) / 2}
          textAnchor="middle"
          transform={`rotate(-90 ${x0 - 22} ${(y0 + y1) / 2})`}
        >
          {high} mm
        </text>
      </svg>
    </div>
  );
}

/** Moves labels on one side apart, so that none covers another. */
function spread(items: Array<{ id: string; want: number; high: number }>, room: number) {
  const sorted = [...items].sort((a, b) => a.want - b.want);
  const tops = new Map<string, number>();
  let next = 0;
  for (const item of sorted) {
    const top = Math.max(next, item.want - item.high / 2);
    tops.set(item.id, top);
    next = top + item.high + 12;
  }
  const over = next - 12 - room;
  if (over > 0) for (const [id, top] of tops) tops.set(id, Math.max(0, top - over));
  return tops;
}

/**
 * The hero: the lamp taken apart, and a callout for each part. The callouts are the list of parts: arrows
 * move through them, and the chosen one lights up in every view.
 */
export function Blueprint({
  parts,
  selectedId,
  action,
  buttonRef,
  onKeyDown,
}: {
  parts: readonly BlueprintPart[];
  selectedId: string;
  action: NamedAction;
  buttonRef: (id: string, element: HTMLButtonElement | null) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  const [ref, { width: full, height }] = useBox<HTMLDivElement>({ width: 880, height: 440 });
  const narrow = full < NARROW;
  const sheet = full >= SHEET;
  const width = sheet ? Math.round(full * 0.62) : full;
  // Under the drawing the callouts stand in rows, and the drawing gets what is above them.
  const rows = Math.ceil(parts.length / Math.max(1, Math.floor((full + 8) / (LABEL + 8))));
  const room = narrow ? Math.max(160, height - rows * (PART_HIGH + 8)) : height;
  const space = width - (narrow ? 16 : 2 * (LABEL + 24));
  const scale = Math.max(
    0.5,
    Math.min(space / (BOUNDS.right - BOUNDS.left), (room - 16) / (BOUNDS.bottom - BOUNDS.top)),
  );
  const originX = Math.round(width / 2 - ((BOUNDS.left + BOUNDS.right) / 2) * scale);
  const originY = Math.round(room / 2 - ((BOUNDS.top + BOUNDS.bottom) / 2) * scale);
  const place = (at: Vec) => {
    const [x, y] = isometric(at);
    return [originX + x * scale, originY + y * scale] as const;
  };

  const leftEdge = Math.max(0, Math.round(originX + BOUNDS.left * scale - LABEL - 56));
  const rightEdge = Math.min(width - LABEL, Math.round(originX + BOUNDS.right * scale + 56));
  const labels = [
    ...parts.map((part) => ({ id: part.id, side: SIDE[part.id] ?? 'right', at: ANCHORS[part.id]!, high: PART_HIGH, note: false })),
    ...NOTES.map((note) => ({ ...note, high: NOTE_HIGH, note: true })),
  ].map((label) => {
    const [vx, vy, vz] = label.at;
    const spot = place(label.note ? [vx, vy, vz] : [vx, vy, vz + LEVELS.board]);
    return { ...label, spot };
  });
  const tops = new Map(
    (['left', 'right'] as const).flatMap((side) => [
      ...spread(
        labels.filter((label) => label.side === side).map((label) => ({ id: label.id, want: label.spot[1], high: label.high })),
        height,
      ),
    ]),
  );

  const leader = (label: (typeof labels)[number]) => {
    const y = Math.round((tops.get(label.id) ?? 0) + (label.note ? 8 : label.high / 2)) + 0.5;
    const from = label.side === 'left' ? leftEdge + LABEL : rightEdge;
    const elbow = from + (label.side === 'left' ? 16 : -16);
    return `M${from} ${y}H${elbow}L${label.spot[0].toFixed(1)} ${label.spot[1].toFixed(1)}`;
  };

  const board = EXPLODED.slice(1, -1);
  return (
    <div className={styles.sheet} data-narrow={narrow || undefined} data-sheet={sheet || undefined}>
      <div ref={ref} className={styles.field}>
        <svg className={styles.drawing} width={width} height={height} aria-hidden="true">
          <defs>
            <pattern id="blueprint-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path className={styles.grid} d="M10 12.500h5M12.500 10v5" />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#blueprint-grid)" />
          <g transform={`translate(${originX} ${originY}) scale(${scale})`}>
            <Drawing solids={EXPLODED.slice(0, 1)} selectedId={selectedId} action={action} />
            {GUIDES.filter((guide) => guide.after === 'tray').map((guide) => (
              <path key={guide.d} className={styles.guide} d={guide.d} />
            ))}
            <Drawing solids={board} selectedId={selectedId} action={action} />
            {GUIDES.filter((guide) => guide.after === 'board').map((guide) => (
              <path key={guide.d} className={styles.guide} d={guide.d} />
            ))}
            <Drawing solids={EXPLODED.slice(-1)} selectedId={selectedId} action={action} />
          </g>
          {narrow
            ? null
            : labels.map((label) => (
                <g key={label.id} className={styles.leader} data-chosen={label.id === selectedId || undefined}>
                  <path d={leader(label)} />
                  <rect x={label.spot[0] - 2.5} y={label.spot[1] - 2.5} width="5" height="5" />
                </g>
              ))}
        </svg>

        {narrow
          ? null
          : NOTES.map((note) => (
              <span
                key={note.id}
                className={styles.note}
                data-side={note.side}
                style={{ left: note.side === 'left' ? leftEdge : rightEdge, top: tops.get(note.id), width: LABEL }}
              >
                {note.label}
                <span>in the drawing only</span>
              </span>
            ))}

        {sheet ? (
          <div className={styles.flats} style={{ left: width }}>
            <FlatView
              title="Board from above"
              solids={PLAN}
              long={110}
              high={70}
              box={[5, 5, 110, 70]}
              selectedId={selectedId}
              action={action}
            />
            <FlatView
              title="Put together, from the front"
              solids={FRONT}
              long={120}
              high={58}
              box={[0, -58, 120, 58]}
              selectedId={selectedId}
              action={action}
            />
          </div>
        ) : null}

        <ul className={styles.callouts} aria-label="Parts - Example data">
          {parts.map((part, index) => {
            const isSelected = part.id === selectedId;
            return (
              <li
                key={part.id}
                style={
                  narrow
                    ? undefined
                    : {
                        left: SIDE[part.id] === 'left' ? leftEdge : rightEdge,
                        top: tops.get(part.id),
                        width: LABEL,
                      }
                }
              >
                <ActionButton
                  ref={(element) => {
                    buttonRef(part.id, element);
                  }}
                  className={styles.callout}
                  action={action}
                  arg={part.id}
                  data-testid={`g14-part-${part.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  aria-current={isSelected ? 'true' : undefined}
                  onKeyDown={(event) => onKeyDown(event, index)}
                >
                  <span className={styles.calloutName}>{part.title}</span>
                  <span>{part.main}</span>
                  <span>
                    <span aria-hidden="true">○ </span>
                    {part.meta}
                  </span>
                </ActionButton>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
