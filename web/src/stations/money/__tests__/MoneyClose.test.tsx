import { render, screen, within } from '@testing-library/react';
import { Chart } from '../../../components/Chart';
import { V5Charts } from '../../../components/V5Charts';
import { EVIDENCE_CHARTS_EXAMPLE } from '../../../data/evidenceCharts';
import { EquityHero } from '../EquityHero';
import { MovedToday, Treemap } from '../Holdings';
import { MonthHero } from '../MonthHero';
import type { Position } from '../sample';

const SAMPLE = { state: 'sample', asOf: null } as const;
const action = { name: 'test.point', label: () => 'point', run: () => {} };
const BROKEN = /NaN|∞|Infinity/;

const position = (id: string, value: number, today: number): Position => ({
  id,
  label: id.toUpperCase(),
  about: `Sample ${id}`,
  value,
  today,
  since: 0,
});

/** The words of the page, and every number a graphic is drawn with. */
const everything = () => new XMLSerializer().serializeToString(document.body);
const fact = (name: RegExp) => screen.getByText(name).nextElementSibling;

describe('Money close: a percentage that does not exist is not shown', () => {
  it.each([
    [[0, 100], '▲ 100 USD, % not reported'],
    [[0, 0], '= 0 USD, % not reported'],
    [[-50, 50], '▲ 100 USD, % not reported'],
    [[100, 150], '▲ 50.0%'],
  ])('equity %j over the sessions: %s', (values, words) => {
    render(<EquityHero source={SAMPLE} values={values} range={30} />);
    expect(fact(/^In 2 sessions$/)).toHaveTextContent(words);
    expect(everything()).not.toMatch(BROKEN);
  });

  it('a fall under a peak of zero is not called 0%', () => {
    render(<EquityHero source={SAMPLE} values={[0, -50]} range={30} />);
    expect(fact(/^Below peak now$/)).toHaveTextContent('not reported');
    expect(fact(/^Deepest$/)).toHaveTextContent('not reported');
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      expect.stringContaining('below the peak, % not reported'),
    );
  });

  it('a scale of small amounts names no line twice', () => {
    const { container } = render(<EquityHero source={SAMPLE} values={[0, 0]} range={30} />);
    const labels = Array.from(container.querySelectorAll('g > line + text')).map(
      (text) => text.textContent,
    );
    expect(labels.length).toBeGreaterThan(2);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('positions that are worth nothing have no shares', () => {
    render(<Treemap positions={[position('gone', 0, 0)]} cash={0} chosen={null} action={action} />);
    expect(document.body).toHaveTextContent('the account holds 0 USD');
    expect(everything()).not.toMatch(BROKEN);
  });

  it('a holding that lost all of its value has no known amount, and neither has the sum', () => {
    const rows = [position('gone', 0, -100), position('gain', 110, 10)];
    render(<MovedToday positions={rows} chosen={null} />);
    const row = (name: RegExp) => within(screen.getByRole('table')).getByRole('row', { name });
    expect(row(/Sample gone/)).toHaveTextContent('amount not known, 100.00%');
    expect(row(/Sample gain/)).toHaveTextContent('up 10, 10.00%');
    expect(row(/All together/)).toHaveTextContent('not known');
    // Only the known move has a bar: neither the lost holding nor the sum is drawn with a length.
    const bars = Array.from(document.querySelectorAll('svg rect')).filter(
      (rect) => rect.getAttribute('x') !== '0',
    );
    expect(bars).toHaveLength(1);
    expect(everything()).not.toMatch(BROKEN);
  });

  it('a month without a limit or spending still draws', () => {
    const month = { spent: 0, limit: 0, daily: 0, end: 0 };
    render(<MonthHero source={SAMPLE} spentByDay={[0]} days={30} month={month} />);
    expect(everything()).not.toMatch(BROKEN);
    const at = (words: RegExp) =>
      Number(screen.getByText(words, { selector: 'text' }).getAttribute('y'));
    expect(at(/^limit$/) - at(/^today, day 1/)).toBeGreaterThanOrEqual(16);
  });
});

describe('Money close: charts count what they draw', () => {
  it('a cell without an entry is missing in the words too', () => {
    const { container } = render(
      <Chart spec={{ kind: 'heatmap', label: 'Heat', rows: 2, cols: 2, values: [1, 2] }} />,
    );
    const titles = Array.from(container.querySelectorAll('rect title'));
    const missing = titles.filter((title) => title.textContent!.endsWith('No data'));
    expect(missing).toHaveLength(2);
    missing.forEach((title) => expect(title.parentElement).toHaveClass(/cellEmpty/));
    expect(document.body).toHaveTextContent('Heat: 2 filled cells, 2 missing.');
  });

  it('an entry without a cell is not counted', () => {
    render(
      <Chart spec={{ kind: 'heatmap', label: 'Heat', rows: 1, cols: 2, values: [1, 2, 9] }} />,
    );
    expect(document.body).toHaveTextContent('Heat: 2 filled cells, 0 missing.');
  });

  it('a time without a value is a missing interval, and makes the last reading old', () => {
    render(<Chart spec={{ kind: 'line', label: 'W', times: [1, 2, 3], values: [5] }} />);
    expect(document.body).toHaveTextContent('W: latest 5, 2 readings ago. 2 missing intervals');
  });

  it('a budget says how far it is over, and gives no share of a limit of zero', () => {
    const [first, second, ...rest] = EVIDENCE_CHARTS_EXAMPLE.roster;
    const roster = [
      { ...first!, budget_used: 150, budget_limit: 100 },
      { ...second!, budget_used: 50, budget_limit: 0 },
      ...rest,
    ];
    const { container } = render(<V5Charts data={{ ...EVIDENCE_CHARTS_EXAMPLE, roster }} />);
    const row = (name: string) => container.querySelector(`[data-budget-row="${name}"]`);
    expect(row(first!.name)).toHaveTextContent('· 150%');
    expect(row(second!.name)).toHaveTextContent('share not known');
    expect(row(second!.name)).not.toHaveTextContent('· 0%');
    expect(container.querySelectorAll('[data-over]')).toHaveLength(2);
    expect(row(first!.name)).toHaveTextContent('◆ over the limit');
  });
});
