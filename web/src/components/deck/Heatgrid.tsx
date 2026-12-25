import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { useCanvas, type Draw } from './canvas';
import { useCursor, type Cell } from './cursor';
import { isKnown, NOT_KNOWN, roundUp, say, sayScale, whole, type Format } from './format';
import { Frame } from './Frame';
import { drawGap, heatColors, heatStep } from './heat';
import { calendarModel, matrixModel, type HeatDay } from './heatgridModel';
import { HeatKey } from './HeatKey';
import { useWidth } from './hooks';
import type { Reading } from './types';
import styles from './Heatgrid.module.css';

export type { HeatDay } from './heatgridModel';

export type HeatgridProps = {
  label: string;
  max?: number;
  unit?: string;
  format?: Format;
} & (
  | { kind: 'calendar'; days: readonly HeatDay[] }
  | {
      kind: 'matrix';
      rows: readonly string[];
      columns: readonly string[];
      /** By row, then by column. */
      values: ReadonlyArray<readonly Reading[]>;
    }
);

const CHARACTER = 7.25;

/** Names that would run into each other are left out. The readout always has the full name. */
export function columnHeads(
  names: readonly string[],
  cell: number,
  calendar = false,
  first = 0,
  visible = names.length,
) {
  const heads: Array<{ name: string; x: number }> = [];
  let free = -Infinity;
  const end = Math.min(names.length, first + visible);
  for (let column = first; column < end; column += 1) {
    // A calendar that is scrolled still says which month it starts in.
    const name =
      calendar && column === first
        ? names
            .slice(0, column + 1)
            .filter(Boolean)
            .pop()
        : names[column];
    const x = column * cell;
    const size = (name?.length ?? 0) * CHARACTER;
    if (!name || x + size > end * cell + 1) continue;
    if (x < free) {
      // The first month can be a few days only. The full month after it says more.
      if (!calendar || heads.length !== 1) continue;
      heads.pop();
    }
    heads.push({ name, x });
    free = x + size + 8;
  }
  return heads;
}

/** A calendar of days, or any table of rows and columns, in shades. */
export function Heatgrid(props: HeatgridProps) {
  const { label, max, unit = '', format = whole } = props;
  const calendar = props.kind === 'calendar';
  const days = props.kind === 'calendar' ? props.days : null;
  const matrix = props.kind === 'matrix' ? props : null;
  const { rows: rowNames, columns: columnNames, values } = matrix ?? {};
  const model = useMemo(
    () =>
      days ? calendarModel(days) : matrixModel(rowNames ?? [], columnNames ?? [], values ?? []),
    [days, rowNames, columnNames, values],
  );
  const { rows, columns, cells } = model;

  const [ref, width] = useWidth<HTMLDivElement>(480);
  const nameRoom = Math.min(
    calendar ? 32 : Math.floor(width * 0.4),
    Math.ceil(Math.max(0, ...rows.map((name) => name.length)) * CHARACTER) + 8,
  );
  const fit = columns.length ? Math.floor((width - nameRoom) / columns.length) : 0;
  const wide = calendar ? Math.min(20, Math.max(10, fit)) : Math.min(64, Math.max(16, fit));
  const high = calendar ? wide : 18;
  const gridWidth = Math.max(1, columns.length * wide);
  const gridHeight = rows.length * high;

  const { top, known, gaps, readings } = useMemo(() => {
    const all = cells.flat();
    const numbers = all.filter(isKnown);
    return {
      top: max ?? roundUp(numbers.reduce((high, value) => Math.max(high, value), 0)),
      known: numbers.length > 0,
      readings: numbers.length,
      gaps: all.filter((value) => value !== undefined).length - numbers.length,
    };
  }, [cells, max]);

  const draw = useCallback<Draw>(
    (context, ink) => {
      const colors = heatColors(context, ink);
      cells.forEach((line, row) =>
        line.forEach((value, column) => {
          if (value === undefined) return;
          const shade = heatStep(value, top);
          const x = column * wide;
          const y = row * high;
          if (shade < 0) drawGap(context, ink, x, y, wide - 2, high - 2);
          else {
            context.fillStyle = colors[shade]!;
            context.fillRect(x, y, wide - 2, high - 2);
          }
        }),
      );
    },
    [cells, top, wide, high],
  );
  const canvas = useCanvas(gridWidth, gridHeight, draw);

  const describe = ({ row, column }: Cell) => {
    const value = cells[row]![column];
    return `${model.name(row, column)}: ${isKnown(value) ? say(value, unit, format) : 'no reading'}`;
  };
  const exists = ({ row, column }: Cell) => cells[row]?.[column] !== undefined;
  const newest = columns.length - 1;
  const { cell, field } = useCursor({
    label: `${label}, cursor`,
    rows: columns.length ? rows.length : 0,
    columns: columns.length,
    locate: (x, y) => {
      const at = { row: Math.floor(y / high), column: Math.floor(x / wide) };
      return exists(at) ? at : null;
    },
    describe,
    exists,
    // The last day of a calendar; the first row of a table.
    start: calendar
      ? {
          row: Math.max(0, cells.map((line) => line[newest] !== undefined).lastIndexOf(true)),
          column: newest,
        }
      : undefined,
  });

  // Only whole cells are shown, also when the grid scrolls.
  const visible = Math.min(columns.length, Math.max(1, Math.floor((width - nameRoom) / wide)));
  const [first, setFirst] = useState(0);
  const settle = (event: UIEvent<HTMLElement>) => {
    const box = event.currentTarget;
    const whole = Math.round(box.scrollLeft / wide) * wide;
    if (Math.abs(whole - box.scrollLeft) >= 1) box.scrollLeft = whole;
  };

  // The newest days are at the right, so a calendar that does not fit opens there.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (calendar && scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [calendar, gridWidth, width]);
  const cursorColumn = cell?.column;
  useEffect(() => {
    const box = scroller.current;
    if (!box || cursorColumn === undefined || document.activeElement?.parentElement !== box) return;
    const left = cursorColumn * wide;
    if (left < box.scrollLeft) box.scrollLeft = left;
    else if (left + wide > box.scrollLeft + box.clientWidth)
      box.scrollLeft = left + wide - box.clientWidth;
  }, [cursorColumn, wide]);

  // Not drawn again when only the cursor moves.
  const table = useMemo(
    () => (
      <table>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{calendar ? 'Day' : 'Name'}</th>
            {calendar ? (
              <th scope="col">Value</th>
            ) : (
              columns.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))
            )}
          </tr>
        </thead>
        <tbody>
          {days
            ? days.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{day.date}</th>
                  <td>{say(day.value, unit, format)}</td>
                </tr>
              ))
            : rows.map((name, row) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {cells[row]!.map((value, column) => (
                    <td key={columns[column]}>{say(value, unit, format)}</td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    ),
    [calendar, cells, columns, days, format, label, rows, unit],
  );

  return (
    <Frame label={label} text={table}>
      <div ref={ref} className={styles.grid}>
        <div className={styles.names} style={{ width: nameRoom }} aria-hidden="true">
          {rows.map((name, row) => (
            <span
              key={name}
              title={name}
              data-on={cell?.row === row || undefined}
              style={{ height: high, lineHeight: `${high - 2}px` }}
            >
              {calendar && row % 2 === 1 ? '' : name}
            </span>
          ))}
        </div>
        <div
          ref={scroller}
          className={styles.scroller}
          style={{ width: visible * wide }}
          onScroll={(event) => setFirst(Math.round(event.currentTarget.scrollLeft / wide))}
          onScrollEnd={settle}
        >
          <div className={styles.heads} style={{ width: gridWidth }} aria-hidden="true">
            {columnHeads(columns, wide, calendar, first, visible).map((head) => (
              <span key={head.x} style={{ left: head.x }}>
                {head.name}
              </span>
            ))}
          </div>
          <div {...field} className={styles.plot} style={{ width: gridWidth, height: gridHeight }}>
            <canvas
              ref={canvas}
              style={{ width: gridWidth, height: gridHeight }}
              aria-hidden="true"
            />
            {cell ? (
              <span
                className={styles.box}
                style={{
                  left: cell.column * wide - 1,
                  top: cell.row * high - 1,
                  width: wide,
                  height: high,
                }}
              />
            ) : null}
          </div>
        </div>
      </div>
      <div className={styles.foot} aria-hidden="true">
        <span className={styles.readout} data-on={cell ? '' : undefined}>
          {cell
            ? describe(cell)
            : known
              ? `${whole(readings)} readings · ${whole(gaps)} missing`
              : NOT_KNOWN}
        </span>
        <HeatKey top={known ? sayScale(top, unit, format) : null} />
      </div>
    </Frame>
  );
}
