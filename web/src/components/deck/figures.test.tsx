import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BigNumber } from './BigNumber';
import { Dial } from './Dial';
import { Ladder } from './Ladder';
import { Spark, sparkPath } from './Spark';
import { Strip, stripRuns } from './Strip';

describe('BigNumber', () => {
  it('shows the change with a mark and a word', () => {
    render(<BigNumber label="Queue" value={12} unit="tasks" change={{ by: -3, over: 'in 1 h' }} />);
    expect(screen.getByRole('figure', { name: 'Queue' })).toHaveTextContent('▼ 3 tasks in 1 h');
  });

  it('does not call a missing change no change', () => {
    render(<BigNumber label="Queue" value={null} change={{ by: null, over: 'in 1 h' }} />);
    const figure = screen.getByRole('figure');
    expect(figure).toHaveTextContent('not known');
    expect(figure).toHaveTextContent('change not known in 1 h');
    expect(figure).not.toHaveTextContent('0');
  });
});

describe('Dial', () => {
  const arcs = () => screen.getByRole('figure').querySelectorAll('[stroke-dasharray]');

  it('says the value, its scale, target, usual range and trend', () => {
    render(
      <Dial
        label="Load"
        value={61}
        max={100}
        unit="%"
        target={80}
        usual={[40, 70]}
        trend={{ by: 6, over: 'in 1 h' }}
      />,
    );
    expect(
      screen.getByText('61%, scale 0 to 100%, target 80%, usual 40 to 70%, ▲ 6% in 1 h'),
    ).toBeInTheDocument();
    expect(arcs()[0]).toHaveAttribute('stroke-dasharray', '61.000 200');
  });

  it('draws no arc for a value that is not known, and a real 0 as 0', () => {
    const { rerender } = render(<Dial label="Load" value={null} max={100} />);
    expect(arcs()).toHaveLength(0);
    expect(screen.getByText('not known, scale 0 to 100')).toBeInTheDocument();
    rerender(<Dial label="Load" value={0} max={100} />);
    expect(arcs()).toHaveLength(1);
    expect(screen.getByText('0, scale 0 to 100')).toBeInTheDocument();
  });

  it('keeps the true number when it is outside the scale, and says so', () => {
    render(<Dial label="Load" value={108} max={100} />);
    expect(screen.getByText('108, above the scale, scale 0 to 100')).toBeInTheDocument();
    expect(arcs()[0]).toHaveAttribute('stroke-dasharray', '100.000 200');
  });
});

describe('Ladder', () => {
  it('has a table with the pair, target, usual range and state', () => {
    render(
      <Ladder
        label="Runs"
        names={['this week', 'last week']}
        rows={[
          { id: 'a', label: 'builder', value: 46, pair: 38, target: 60, usual: [28, 52] },
          {
            id: 'b',
            label: 'reader',
            value: null,
            pair: 0,
            signal: { tone: 'fail', word: 'lost' },
          },
        ]}
      />,
    );
    const rows = within(screen.getByRole('table', { name: 'Runs' })).getAllByRole('row');
    const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent);
    expect(cells(rows[0]!)).toEqual(['Name', 'this week', 'last week', 'target', 'usual', 'state']);
    expect(cells(rows[1]!)).toEqual(['builder', '46', '38', '60', '28 to 52', 'not judged']);
    expect(cells(rows[2]!)).toEqual(['reader', 'not known', '0', 'none', 'none', 'lost']);
  });

  it('draws no bar for a value that is not known', () => {
    render(<Ladder label="Runs" rows={[{ id: 'a', label: 'a', value: null }]} />);
    expect(screen.getByRole('figure').querySelectorAll('svg rect')).toHaveLength(0);
  });

  it('puts all bars on one scale', () => {
    render(
      <Ladder
        label="Runs"
        max={200}
        rows={[
          { id: 'a', label: 'a', value: 50 },
          { id: 'b', label: 'b', value: 400 },
        ]}
      />,
    );
    const widths = [...screen.getByRole('figure').querySelectorAll('svg rect')].map((bar) =>
      bar.getAttribute('width'),
    );
    expect(widths).toEqual(['25.000%', '100.000%']);
  });
});

describe('scale labels', () => {
  const scale = (value: number, format?: (value: number) => string) => {
    const { container, unmount } = render(
      <Ladder label="Runs" rows={[{ id: 'a', label: 'a', value }]} format={format} />,
    );
    // The scale is the last block of the drawing when there is no key.
    const labels = [
      ...container.querySelector('figure > [aria-hidden]')!.lastElementChild!.children,
    ];
    unmount();
    return labels.map((label) => label.textContent);
  };

  it('names the true value at the middle and the end', () => {
    expect(scale(0)).toEqual(['0', '0.5', '1']);
    expect(scale(5)).toEqual(['0', '2.5', '5']);
    expect(scale(2.2)).toEqual(['0', '1.25', '2.5']);
    expect(scale(46)).toEqual(['0', '25', '50']);
    expect(scale(1900)).toEqual(['0', '1,000', '2,000']);
  });

  it('leaves the middle out when the words of the screen would round it', () => {
    const thousands = (value: number) => `${Math.round(value / 1000)}k`;
    expect(scale(5000, thousands)).toEqual(['0', '5k']);
    expect(scale(60_000, thousands)).toEqual(['0', '30k', '60k']);
  });
});

describe('Spark', () => {
  it('says the last value once', () => {
    render(<Spark label="Reply" values={[3, 9, 296]} unit="ms" />);
    const spoken = screen.getByRole('figure').cloneNode(true) as HTMLElement;
    for (const hidden of spoken.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    expect(spoken.textContent!.match(/296 ms/g)).toHaveLength(1);
    expect(spoken).toHaveTextContent('last: 296 ms');
  });

  it('lifts the pen over a gap and keeps a lonely reading visible', () => {
    const draw = (values: Array<number | null>) =>
      sparkPath(
        values,
        (x) => x,
        (y) => y,
      );
    expect(draw([1, 2, null, 4, null, 6, 7])).toBe(
      'M0.0 1.0L1.0 2.0M3.0 4.0m-1 0h2M5.0 6.0L6.0 7.0',
    );
    expect(draw([null, null])).toBe('');
  });

  it('does not show an older reading as the last one', () => {
    render(<Spark label="Reply" values={[3, 9, null]} unit="ms" />);
    expect(screen.getByText('last: not known')).toBeInTheDocument();
    expect(screen.getByText('low 3, high 9, 1 missing')).toBeInTheDocument();
  });

  it('says that there are no readings', () => {
    render(<Spark label="Reply" values={[]} />);
    expect(screen.getByRole('figure')).toHaveTextContent('no readings');
  });
});

describe('Strip', () => {
  const moments = [
    { at: '09:00', tone: 'ok' },
    { at: '10:00', tone: 'ok' },
    { at: '11:00', tone: null },
    { at: '12:00', tone: 'fail' },
  ] as const;

  it('joins equal moments and names every state', () => {
    expect(stripRuns(moments).map((run) => run.count)).toEqual([2, 1, 1]);
    render(<Strip label="Runner" moments={moments} words={{ fail: 'crashed' }} />);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '09:00 to 10:00: healthy',
      '11:00: not known',
      '12:00: crashed',
    ]);
  });

  it('gives each state a shape of its own', () => {
    const shapes = (['ok', 'run', 'wait', 'fail', 'idle', null] as const).map((tone) => {
      const { container, unmount } = render(<Strip label="s" moments={[{ at: '1', tone }]} />);
      const shape = container.querySelector('path[fill]')!.getAttribute('d');
      unmount();
      return shape;
    });
    expect(new Set(shapes).size).toBe(6);
  });

  it('says that the present state is not known', () => {
    render(
      <Strip
        label="Runner"
        moments={[
          { at: '1', tone: 'ok' },
          { at: '2', tone: null },
        ]}
      />,
    );
    expect(screen.getByRole('figure').querySelector('figcaption')).toHaveTextContent('not known');
  });
});
