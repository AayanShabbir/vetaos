import { useState, type KeyboardEvent, type PointerEvent } from 'react';

export interface Cell {
  row: number;
  column: number;
}

const PAGE = 10;

/**
 * Where a key moves the cursor. Null when the key is not for the cursor. Where the field has no cell,
 * the cursor stops at the last one before it.
 */
export function moveCell(
  key: string,
  from: Cell,
  rows: number,
  columns: number,
  exists: (cell: Cell) => boolean = () => true,
): Cell | null {
  const { row, column } = from;
  const moves: Record<string, Cell> = {
    ArrowLeft: { row, column: column - 1 },
    ArrowRight: { row, column: column + 1 },
    ArrowUp: { row: row - 1, column },
    ArrowDown: { row: row + 1, column },
    PageUp: { row, column: column - PAGE },
    PageDown: { row, column: column + PAGE },
    Home: { row, column: 0 },
    End: { row, column: columns - 1 },
  };
  if (!Object.hasOwn(moves, key)) return null;
  const to = {
    row: Math.min(rows - 1, Math.max(0, moves[key]!.row)),
    column: Math.min(columns - 1, Math.max(0, moves[key]!.column)),
  };
  while (!exists(to) && (to.row !== row || to.column !== column)) {
    to.row += Math.sign(row - to.row);
    to.column += Math.sign(column - to.column);
  }
  return to;
}

/**
 * One cursor for the pointer and the keys. The field is a slider to a screen reader: it reads
 * `valueText` aloud each time the cursor moves.
 */
export function useCursor({
  label,
  rows,
  columns,
  locate,
  describe,
  exists = () => true,
  start,
}: {
  label: string;
  rows: number;
  columns: number;
  /** The cell under a point inside the field, or null. */
  locate: (x: number, y: number) => Cell | null;
  describe: (cell: Cell) => string;
  /** For a field with cells left out. */
  exists?: (cell: Cell) => boolean;
  /** Where the cursor starts. Without it, the newest cell of the first row. */
  start?: Cell;
}) {
  const [at, setAt] = useState<Cell | null>(null);
  const cell = at && at.row < rows && at.column < columns && exists(at) ? at : null;
  const last = start ?? { row: 0, column: Math.max(0, columns - 1) };
  const follow = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const next = locate(event.clientX - box.left, event.clientY - box.top);
    if (next?.row !== cell?.row || next?.column !== cell?.column) setAt(next);
  };
  const field = {
    role: 'slider',
    tabIndex: rows && columns ? 0 : -1,
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': Math.max(0, rows * columns - 1),
    'aria-valuenow': (cell ?? last).row * columns + (cell ?? last).column,
    'aria-valuetext': rows && columns ? describe(cell ?? last) : 'no readings',
    onPointerDown: follow,
    onPointerMove: follow,
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      if (document.activeElement !== event.currentTarget) setAt(null);
    },
    onFocus: () => setAt((old) => old ?? last),
    onBlur: () => setAt(null),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const next = moveCell(event.key, cell ?? last, rows, columns, exists);
      if (!next || !rows || !columns) return;
      event.preventDefault();
      setAt(next);
    },
  } as const;
  return { cell, field };
}
