import type { KeyboardEvent, Ref } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { ActionButton } from '../../../actions/ActionButton';
import { useBox } from '../workshop/bay/useBox';
import type { SampleFrame } from './samples';
import styles from './ContactSheet.module.css';

const GAP = 8;
const FOOT = 20;
const SMALLEST = 116;
const LARGEST = 180;
const RATIO = 9 / 16;

/**
 * As many whole rows of 16:9 frames as fill the box best. A frame has a largest size, so a wider sheet
 * shows more hours and not bigger pictures. The newest frames stay when some do not fit.
 */
export function fitSheet(width: number, height: number, frames: number) {
  let best = { columns: 1, rows: 1, used: 0 };
  for (let columns = 2; columns <= frames; columns += 1) {
    const wide = (width - (columns - 1) * GAP) / columns;
    if (wide < SMALLEST) break;
    if (wide > LARGEST && columns < frames) continue;
    const tall = wide * RATIO + FOOT;
    const rows = Math.min(
      Math.max(1, Math.floor((height + GAP) / (tall + GAP))),
      Math.floor(frames / columns),
    );
    const used = rows * tall > height ? 0 : rows * columns * wide * tall;
    // The whole day in whole rows beats bigger pictures of a part of it.
    if (used > 0 && rows * columns === frames) return { columns, rows };
    if (used > best.used) best = { columns, rows, used };
  }
  // Too low for any whole row: one row of the smallest frames, and the sheet scrolls.
  if (best.used === 0) {
    const columns = Math.max(2, Math.floor((width + GAP) / (SMALLEST + GAP)));
    return { columns, rows: 1 };
  }
  return { columns: best.columns, rows: best.rows };
}

/** What each camera would look at, in lines. Drawn by hand for this example; not traced from a picture. */
const SCENES: Record<string, string> = {
  'front-entry':
    'M0 70h50M110 70h50M60 70V16h40v54M64 70V20h32v50M68 25h10v17h-10zM82 25h10v17h-10zM68 47h10v17h-10zM82 47h10v17h-10zM92 45h1v3h-1zM52 70h56v6H52zM46 76h68v7H46zM40 83h80v7H40zM116 24h30v30h-30zM131 24v30M116 39h30M113 54h36v3h-36zM54 24h-4v8h-4v-8h4M0 78l30-8M0 90l40-7M8 70V52h16v18M8 52l4-12 4 12 4-12 4 12M0 10h160',
  'side-gate':
    'M0 2l60 28v36L0 90M160 2l-60 28v36l60 24M60 30h40v36H60zM65 30v36M70 30v36M75 30v36M80 30v36M85 30v36M90 30v36M95 30v36M60 38h40M60 58h40M88 48h5v4h-5zM112 24.400v47.200M124 18.800v57.600M137 12.700v66.900M150 6.700v78.600M100 40l60-18M100 54l60 10M10 88V58h24v24zM8 58l2-5h24l2 5zM38 76V56h16v14zM36 56l2-4h16l1 4zM60 66l-24 24M100 66l24 24M48 78h64',
};

function Frame({
  camera,
  frame,
  chosen,
  action,
}: {
  camera: string;
  frame: SampleFrame;
  chosen: boolean;
  action: NamedAction;
}) {
  const level = !frame.top ? 'none' : frame.top.value >= 52 ? 'high' : frame.top.value >= 12 ? 'some' : 'still';
  return (
    <ActionButton
      className={styles.frame}
      action={action}
      arg={frame.id}
      tabIndex={-1}
      data-level={level}
      data-chosen={chosen || undefined}
      aria-label={`${camera} ${frame.time}, ${
        frame.top ? `highest ${frame.top.value} of 100 at ${frame.top.label}` : 'no reading'
      }`}
    >
      <svg viewBox="0 0 160 90" aria-hidden="true">
        {frame.top ? (
          <>
            <use href={`#scene-${frame.id.split(':')[0]}`} />
            <path className={styles.low} d={frame.cells[0]} />
            <path className={styles.mid} d={frame.cells[1]} />
            <path className={styles.high} d={frame.cells[2]} />
          </>
        ) : (
          <path className={styles.gap} d="M0 15h160M0 30h160M0 45h160M0 60h160M0 75h160" />
        )}
      </svg>
      <span className={styles.edge} aria-hidden="true">
        <span>{frame.time}</span>
        <span className={styles.value}>{frame.top ? frame.top.value : 'none'}</span>
      </span>
    </ActionButton>
  );
}

/** One camera: its name line, which chooses it, and its frames, oldest first. */
export function ContactSheet({
  id,
  name,
  frames,
  selected,
  frameId,
  pick,
  pickFrame,
  onKeyDown,
  ref,
}: {
  id: string;
  name: string;
  frames: readonly SampleFrame[];
  selected: boolean;
  frameId: string;
  pick: NamedAction;
  pickFrame: NamedAction;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, shown: readonly SampleFrame[]) => void;
  ref: Ref<HTMLButtonElement>;
}) {
  const [box, { width, height }] = useBox<HTMLDivElement>({ width: 880, height: 220 });
  const { columns, rows } = fitSheet(width, height, frames.length);
  const shown = frames.slice(-columns * rows);
  const peak = shown.reduce<SampleFrame | null>(
    (best, frame) => (frame.top && frame.top.value > (best?.top?.value ?? -1) ? frame : best),
    null,
  );
  return (
    <li className={styles.camera} data-selected={selected || undefined}>
      <div className={styles.head}>
        <ActionButton
          ref={ref}
          className={styles.name}
          action={pick}
          arg={id}
          data-testid={`g13-row-${id}`}
          tabIndex={selected ? 0 : -1}
          aria-current={selected ? 'true' : undefined}
          onKeyDown={(event) => onKeyDown(event, shown)}
        >
          <span className={styles.nameText}>
            <span aria-hidden="true">{selected ? '▸ ' : '  '}</span>
            {name}
          </span>
          <span>Example data · Read-only</span>
          <span>Not opened · Example data</span>
        </ActionButton>
        <span className={styles.peak}>
          {peak?.top ? `most movement ${peak.top.value} of 100 · ${peak.top.label} · ${peak.time}` : 'no reading'}
        </span>
      </div>
      <div ref={box} className={styles.box}>
        <svg className={styles.defs} aria-hidden="true">
          <symbol id={`scene-${id}`} viewBox="0 0 160 90">
            <path className={styles.scene} d={SCENES[id]} />
          </symbol>
        </svg>
        <div
          className={styles.sheet}
          role="group"
          aria-label={`${name}, ${shown.length} drawn frames, one for each half hour`}
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {shown.map((frame) => (
            <Frame
              key={frame.id}
              camera={name}
              frame={frame}
              chosen={selected && frame.id === frameId}
              action={pickFrame}
            />
          ))}
        </div>
      </div>
    </li>
  );
}
