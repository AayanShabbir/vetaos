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

describe('columnHeads in a scrolled calendar', () => {
  const names = ['Oct', '', '', '', 'Nov', '', '', '', 'Dec', '', '', ''];

  it('names the month it starts in, and cuts no name at either side', () => {
    const heads = columnHeads(names, 10, true, 1, 9);
    expect(heads.map((head) => head.name)).toEqual(['Oct', 'Nov']);
    for (const { x, name } of heads) {
      expect(x).toBeGreaterThanOrEqual(10);
      expect(x + name.length * 7.25).toBeLessThanOrEqual(101);
    }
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
    expect(field).toHaveAttribute('aria-valuetext', 'Wed 23 Dec 2026: 2');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(field).toHaveAttribute('aria-valuetext', 'Tue 22 Dec 2026: no reading');
  });

  it('starts on the newest day and stays on days that are shown', () => {
    // Tuesday to Thursday: Monday and Friday to Sunday of this week are outside.
    const days = [22, 23, 24].map((day) => ({ date: `2026-12-${day}`, value: day }));
    render(<Heatgrid kind="calendar" label="Tasks" days={days} />);
    const field = screen.getByRole('slider');
    expect(field).toHaveAttribute('aria-valuetext', 'Thu 24 Dec 2026: 24');
    fireEvent.focus(field);
    const press = (key: string) => {
      fireEvent.keyDown(field, { key });
      return field.getAttribute('aria-valuetext');
    };
    expect(press('ArrowDown')).toBe('Thu 24 Dec 2026: 24');
    expect(press('ArrowUp')).toBe('Wed 23 Dec 2026: 23');
    expect(press('ArrowUp')).toBe('Tue 22 Dec 2026: 22');
    expect(press('ArrowUp')).toBe('Tue 22 Dec 2026: 22');
  });

  it('stops at the first and last day of a row that starts or ends later than the others', () => {
    // Thursday 10 to Thursday 24: the Monday row has no day in the first week.
    const days = Array.from({ length: 15 }, (_, i) => ({ date: `2026-12-${10 + i}`, value: i }));
    render(<Heatgrid kind="calendar" label="Tasks" days={days} />);
    const field = screen.getByRole('slider');
    fireEvent.focus(field);
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'Home']) fireEvent.keyDown(field, { key });
    expect(field).toHaveAttribute('aria-valuetext', 'Mon 14 Dec 2026: 4');
  });
});
