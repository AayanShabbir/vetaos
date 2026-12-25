/* The lines of a diff as numbers: what each one does, where it stands, and how it is drawn on the map. */

export type LineKind = 'head' | 'hunk' | 'add' | 'del' | 'same' | 'mark';

export interface CodeLine {
  kind: LineKind;
  /** Line number in the file before, and after. Null when the line is not in that file. */
  old: number | null;
  now: number | null;
  text: string;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function kindOf(line: string): LineKind {
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  if (line.startsWith('@@')) return 'hunk';
  return line.startsWith('\\') ? 'mark' : 'same';
}

export function readLines(lines: readonly string[]): CodeLine[] {
  const firstHunk = lines.findIndex((line) => line.startsWith('@@'));
  let old = 0;
  let now = 0;
  return lines.map((text, index) => {
    const kind = index < firstHunk ? 'head' : kindOf(text);
    if (kind === 'hunk') {
      const start = HUNK.exec(text);
      old = Number(start?.[1] ?? 0);
      now = Number(start?.[2] ?? 0);
    }
    // Without a hunk header nobody knows the numbers.
    const counted = old > 0 || now > 0;
    return {
      kind,
      text,
      old: counted && (kind === 'del' || kind === 'same') ? old++ : null,
      now: counted && (kind === 'add' || kind === 'same') ? now++ : null,
    };
  });
}

/** The first line that has this text, or null. */
export function findLine(lines: readonly string[] | null, text: string): number | null {
  const index = lines?.findIndex((line) => !line.startsWith('-') && line.includes(text)) ?? -1;
  return index < 0 ? null : index;
}

/** Where things stand in one row of the map. */
export interface MapSize {
  height: number;
  middle: number;
  up: number;
  down: number;
  lane: number;
}

export const SMALL: MapSize = { height: 36, middle: 19, up: 16, down: 8, lane: 31 };
export const LARGE: MapSize = { height: 48, middle: 27, up: 23, down: 11, lane: 42 };

/** For a change without its text: there is no diff below, so the counts get the room. */
export const ROOMY: MapSize = { height: 72, middle: 40, up: 34, down: 17, lane: 62 };

/** A line this long, or longer, is a bar of full height. */
const LONG = 72;
const PITCH = 3;

export interface MapPaths {
  add: string;
  /** The lit top edge of each added bar. */
  tip: string;
  del: string;
  same: string;
  tested: string;
  untested: string;
}

/** Where a line starts on the map, in pixels. */
export const lineX = (line: number, scale: number, room: number) =>
  Math.round((line / Math.max(1, scale)) * room);

/**
 * One bar for each line, added ones up and removed ones down, as high as the line is long. When the
 * lines are too many for that, one bar stands for a few neighbours and shows the longest.
 */
export function drawLines(
  code: readonly CodeLine[],
  untested: ReadonlySet<number> | null,
  scale: number,
  room: number,
  size: MapSize,
): MapPaths {
  const pace = room / Math.max(1, scale);
  const group = pace >= PITCH ? 1 : Math.ceil(PITCH / pace);
  const wide = Math.max(1, Math.floor(pace * group) - 1);
  const out: MapPaths = { add: '', tip: '', del: '', same: '', tested: '', untested: '' };
  for (let start = 0; start < code.length; start += group) {
    const x = lineX(start, scale, room);
    let up = 0;
    let down = 0;
    let bare = false;
    for (let index = start; index < Math.min(code.length, start + group); index += 1) {
      const { kind, text } = code[index]!;
      const part = Math.min(1, text.trimEnd().length / LONG);
      if (kind === 'add') up = Math.max(up, 2 + part * (size.up - 2));
      else if (kind === 'del') down = Math.max(down, 2 + part * (size.down - 2));
      if (untested?.has(index)) bare = true;
    }
    if (up) {
      out.add += `M${x} ${size.middle}v${-Math.round(up)}h${wide}v${Math.round(up)}z`;
      out.tip += `M${x} ${size.middle - Math.round(up)}h${wide}v2h${-wide}z`;
    }
    if (down) out.del += `M${x} ${size.middle + 1}v${Math.round(down)}h${wide}v${-Math.round(down)}z`;
    if (!up && !down) out.same += `M${x} ${size.middle}h${wide}v1h${-wide}z`;
    if (!untested || !up) continue;
    if (bare) out.untested += `M${x} ${size.lane - 3}h${wide}v5h${-wide}z`;
    else out.tested += `M${x} ${size.lane}h${wide}v2h${-wide}z`;
  }
  return out;
}

export interface SplitRow {
  /** Index of the first line in the row, and of the last. */
  from: number;
  to: number;
  left: number | null;
  right: number | null;
}

/** Old beside new: a run of removed lines stands level with the added lines that follow it. */
export function splitRows(code: readonly CodeLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  for (let index = 0; index < code.length;) {
    const start = index;
    while (code[index]?.kind === 'del') index += 1;
    const middle = index;
    while (code[index]?.kind === 'add') index += 1;
    if (index === start) {
      rows.push({ from: index, to: index, left: index, right: index });
      index += 1;
      continue;
    }
    const removed = middle - start;
    const added = index - middle;
    for (let line = 0; line < Math.max(removed, added); line += 1) {
      const left = line < removed ? start + line : null;
      const right = line < added ? middle + line : null;
      rows.push({ from: left ?? right!, to: right ?? left!, left, right });
    }
  }
  return rows;
}
