import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { heatStep, HEAT_STEPS } from './heat';
import { columnHeads, Heatgrid } from './Heatgrid';
import { calendarModel, matrixModel } from './heatgridModel';

describe('heatStep', () => {
  it('keeps a gap, a zero and the smallest value apart', () => {
    expect([null, undefined, NaN, 0, 0.001, 100, 900].map((value) => heatStep(value, 100))).toEqual(
      [-1, -1, -1, 0, 1, HEAT_STEPS, HEAT_STEPS],
    );
  });
});

describe('calendarModel', () => {
  it('puts Monday first, and a day that was not given is a gap', () => {
    // 2026-12-24 is a Thursday.
    const { cells, name } = calendarModel([
      { date: '2026-12-24', value: 3 },
      { date: '2026-12-26', value: 0 },
    ]);
    expect(cells.map((row) => row[0])).toEqual([
      undefined,
      undefined,
      undefined,
      3,
      null,
      0,
      undefined,
    ]);
    expect(name(3, 0)).toBe('Thu 24 Dec 2026');
  });

  it('is empty without a readable date', () => {
    expect(calendarModel([{ date: 'soon', value: 1 }]).columns).toEqual([]);
  });
});

describe('columnHeads', () => {
  it('leaves out names that would overlap, and a first month of a few days', () => {
    expect(columnHeads(['00', '01', '02', '03'], 16).map((head) => head.name)).toEqual([
      '00',
      '02',
    ]);
    expect(
      columnHeads(['Dec', 'Jan', '', '', '', 'Feb'], 13, true).map((head) => head.name),
    ).toEqual(['Jan']);
  });
});

describe('Heatgrid', () => {
  it('fills missing matrix values with gaps, not zeros', () => {
    expect(matrixModel(['a'], ['x', 'y'], [[1]]).cells).toEqual([[1, null]]);
    render(
      <Heatgrid
        kind="matrix"
        label="Runs"
        rows={['Mon']}
        columns={['00', '02']}
        values={[[0, null]]}
        unit="runs"
      />,
    );
    const row = within(screen.getByRole('table', { name: 'Runs' })).getAllByRole('row')[1]!;
    expect([...row.children].map((cell) => cell.textContent)).toEqual([
      'Mon',
      '0 runs',
      'not known',
    ]);
  });

  it('reads the cell under the cursor', () => {
    render(
      <Heatgrid
        kind="calendar"
        label="Tasks"
        days={[
          { date: '2026-12-21', value: 5 },
          { date: '2026-12-23', value: 2 },
        ]}
      />,
    );
    const field = screen.getByRole('slider', { name: 'Tasks, cursor' });
    fireEvent.focus(field);
    expect(field).toHaveAttribute('aria-valuetext', 'Mon 21 Dec 2026: 5');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveAttribute('aria-valuetext', 'Tue 22 Dec 2026: no reading');
  });
});
