import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAN_SAMPLE } from '../../../data/enginePlan';
import { FlowGraph } from '../shared/FlowGraph';

const yOf = (element: Element | null) =>
  Number(/translate\([-\d.]+ ([-\d.]+)/.exec(element?.getAttribute('transform') ?? '')?.[1]);

describe('FlowGraph', () => {
  afterEach(() => {
    cleanup();
  });

  it('draws top-to-bottom edges with arrowheads and met/total chips, and clicks nodes', () => {
    const onPick = vi.fn();
    const { container } = render(<FlowGraph tasks={PLAN_SAMPLE.tasks} onPick={onPick} />);

    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(container.querySelector('marker')).toBeInTheDocument();
    const edgeCount = PLAN_SAMPLE.tasks.reduce((sum, task) => sum + task.dependsOn.length, 0);
    expect(screen.getAllByTestId(/^flow-edge-/)).toHaveLength(edgeCount);
    expect(screen.getByTestId('flow-edge-P-01-P-02')).toHaveTextContent('1/1');
    expect(screen.getByTestId('flow-edge-P-03-P-05')).toHaveTextContent('0/2');
    expect(screen.getByTestId('flow-edge-P-06-P-08')).toHaveTextContent('0/1');

    const first = screen.getByTestId('flow-node-P-01');
    const second = screen.getByTestId('flow-node-P-02');
    expect(yOf(first)).toBeLessThan(yOf(second));

    const node = screen.getByTestId('flow-node-P-05');
    expect(node).toHaveTextContent('Define');
    expect(node).toHaveTextContent('Ready');
    fireEvent.click(node);
    expect(onPick).toHaveBeenCalledWith('P-05');
  });

  it('leaves the chip off an edge when the target has no pass conditions', () => {
    const { container } = render(
      <FlowGraph
        tasks={[
          { id: 'A', title: 'First', status: 'complete', dependsOn: [] },
          { id: 'B', title: 'Second', status: 'ready', dependsOn: ['A'] },
        ]}
      />,
    );
    const edge = container.querySelector('[data-testid="flow-edge-A-B"]');
    expect(edge).toBeInTheDocument();
    expect(edge?.querySelector('text')).toBeNull();
  });
});
