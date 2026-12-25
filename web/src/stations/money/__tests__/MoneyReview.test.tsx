import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Chart } from '../../../components/Chart';
import { StationProvider } from '../../../shell/useStation';
import { BudgetLadder } from '../Budget';
import { EquityHero } from '../EquityHero';
import { MovedToday, Treemap } from '../Holdings';
import { monthEnd } from '../model';
import { MonthHero } from '../MonthHero';
import { MoneyStation } from '../MoneyStation';
import type { BudgetRow, Position } from '../sample';

const SAMPLE = { state: 'sample', asOf: null } as const;
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(join(here, path), 'utf8');

const position = (id: string, today: number, value = 1000): Position => ({
  id,
  label: id.toUpperCase(),
  about: `Sample ${id}`,
  value,
  today,
  since: 0,
});
const action = { name: 'test.point', label: () => 'point', run: () => {} };

describe('Money review: fixed bills', () => {
  const ladder = (row: Partial<BudgetRow>) => {
    const rows = [{ id: 'fixed', label: 'Fixed bills', spent: 0, limit: 600, once: true, ...row }];
    const view = render(<BudgetLadder rows={rows} day={21} days={30} />);
    const text = view.getByRole('table').textContent;
    view.unmount();
    return text;
  };

  it('are called paid only when they are', () => {
    expect(ladder({ spent: 600 })).toContain('600 of 600, paid, once a month');
    expect(ladder({ spent: 700 })).toContain('700 of 600, 100 over the limit');
    expect(ladder({ spent: 0 })).toContain('0 of 600, not paid yet');
    expect(ladder({ spent: 450 })).toContain('450 of 600, 150 still to pay');
  });

  it('that are still open count in the month end', () => {
    const rows: BudgetRow[] = [
      { id: 'a', label: 'A', spent: 200, limit: 600, once: true },
      { id: 'b', label: 'B', spent: 100, limit: 400 },
    ];
    expect(monthEnd(rows, 10, 30)?.end).toBe(900);
  });
});

describe('Money review: no move is not a rise', () => {
  it('in the list of moves', () => {
    const { container } = render(
      <MovedToday positions={[position('still', 0), position('gain', 2)]} chosen={null} />,
    );
    const row = within(screen.getByRole('table')).getByRole('row', { name: /Sample still/ });
    expect(row).toHaveTextContent('no move, 0.00%');
    const steps = Array.from(container.querySelectorAll('g[data-way]'));
    expect(steps.map((step) => step.getAttribute('data-way'))).toEqual(['up', 'flat']);
    expect(steps[1]).toHaveTextContent('= 0.00%');
  });

  it('in the sum of all', () => {
    render(<MovedToday positions={[position('still', 0)]} chosen={null} />);
    expect(screen.getByRole('row', { name: /All together/ })).toHaveTextContent('no move');
  });

  it('nor when a rise and a fall cancel out', () => {
    const pair = [position('gain', 10, 1100), position('loss', -10, 900)];
    render(<MovedToday positions={[...pair, position('drift', 0.0001, 1)]} chosen={null} />);
    expect(screen.getByRole('row', { name: /All together/ })).toHaveTextContent('no move');
  });

  it('and a small move is not shown as zero or as flat', () => {
    const small = [position('small', 0.02)];
    render(<MovedToday positions={small} chosen={null} />);
    expect(screen.getByRole('row', { name: /Sample small/ })).toHaveTextContent('up <1, 0.02%');
    render(<Treemap positions={small} cash={0} chosen={null} action={action} />);
    expect(screen.getByRole('button', { name: /Sample small/ })).toHaveAccessibleName(
      /up 0\.02% today/,
    );
  });

  it('nor is an equity line that never fell given a deepest fall', () => {
    render(<EquityHero source={SAMPLE} values={[100, 100, 100]} range={30} />);
    const figure = document.body;
    expect(figure).toHaveTextContent('= 0.0%');
    expect(figure).not.toHaveTextContent('% deepest');
  });

  it('and one close is still a number', () => {
    render(<EquityHero source={SAMPLE} values={[5000]} range={30} />);
    expect(screen.getByRole('figure', { name: 'Equity now' })).toHaveTextContent('5,000');
    expect(document.body).toHaveTextContent('one close, no line yet');
  });
});

it('Money review: a month that ends on the limit is not "0 under" it', () => {
  const month = { spent: 100, limit: 300, daily: 10, end: 300.2 };
  render(<MonthHero source={SAMPLE} spentByDay={[100]} days={30} month={month} />);
  expect(document.body).toHaveTextContent('on the limit');
});

it('Money review: the ledger adds up to the whole account, and cash has no move', () => {
  render(
    <MemoryRouter initialEntries={['/money']}>
      <StationProvider>
        <MoneyStation />
      </StationProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByTestId('menubar-word-paper'));
  const ledger = within(screen.getByRole('region', { name: 'Ledger' }));
  expect(ledger.getByRole('row', { name: /^CASH/ })).toHaveTextContent(
    'CASHNot invested15,00015.0%——',
  );
  expect(ledger.getByRole('row', { name: /^ALL/ })).toHaveTextContent('100,000100.0%+0.28%—');
});

describe('Money review: charts', () => {
  it('say which shade is higher in words that hold in dark and in light', () => {
    render(<Chart spec={{ kind: 'heatmap', label: 'Heat', rows: 1, cols: 2, values: [0, 100] }} />);
    expect(document.body).toHaveTextContent('A stronger shade is higher.');
    expect(document.body).not.toHaveTextContent(/bright|dark|light/i);
  });

  it('make up no dates for a heatmap that was given none', () => {
    render(<Chart spec={{ kind: 'heatmap', label: 'Heat', rows: 1, cols: 2, values: [1, 2] }} />);
    expect(document.body).not.toHaveTextContent(/\d+\/\d+/);
    expect(document.body).toHaveTextContent('Numbers label the columns.');
  });

  it('say how old the newest reading is when the last ones are missing', () => {
    const { rerender } = render(
      <Chart
        spec={{ kind: 'svg-line', label: 'W', labels: ['a', 'b', 'c'], values: [1, null, null] }}
      />,
    );
    expect(document.body).toHaveTextContent('W: latest 1, 2 readings ago.');
    rerender(
      <Chart spec={{ kind: 'svg-line', label: 'W', labels: ['a', 'b'], values: [null, 2] }} />,
    );
    expect(document.body).toHaveTextContent('W: latest 2.');
  });

  it('do not fill the gap in a line', () => {
    const { container } = render(
      <Chart
        spec={{
          kind: 'svg-line',
          label: 'W',
          labels: ['a', 'b', 'c', 'd', 'e'],
          values: [1, 2, null, 2, 1],
        }}
      />,
    );
    const area = container.querySelector('path[stroke="none"]')!.getAttribute('d')!;
    expect(area.match(/M/g)).toHaveLength(2);
    expect(area.match(/Z/g)).toHaveLength(2);
  });

  it('keep red for what is critical: a slow request is not', () => {
    expect(source('../../../components/V5Charts.module.css')).not.toMatch(
      /danger|apple-red|offline/,
    );
  });
});

it('Money review: the station never reaches for the backdrop', () => {
  const dir = join(here, '..');
  for (const file of readdirSync(dir).filter((name) => /\.tsx?$/.test(name)))
    expect(source(`../${file}`), file).not.toMatch(
      /__vetaSolar|__planetPendingAnchor|shell\/planet|PlanetAnchor|SolarStage/,
    );
});
