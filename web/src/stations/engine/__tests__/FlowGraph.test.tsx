import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAN_SAMPLE } from '../../../data/enginePlan';
import { depths, LaneGraph, RailGraph } from '../shared/FlowGraph';

const edgeCount = PLAN_SAMPLE.tasks.reduce((sum, task) => sum + task.dependsOn.length, 0);
const left = (id: string) => parseFloat(screen.getByTestId(`flow-node-${id}`).style.left);
const top = (id: string) => parseFloat(screen.getByTestId(`flow-node-${id}`).style.top);

describe('plan graphs', () => {
  afterEach(cleanup);

  it('ranks tasks by how deep their prerequisites go', () => {
    const depth = depths(PLAN_SAMPLE.tasks);
    expect([depth.get('P-01'), depth.get('P-03'), depth.get('P-04'), depth.get('P-08')]).toEqual([0, 2, 2, 5]);
  });

  it('lays lanes by role, left to right, with parallel tasks stacked', () => {
    const onPick = vi.fn();
    render(<LaneGraph tasks={PLAN_SAMPLE.tasks} onPick={onPick} />);
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^flow-edge-/)).toHaveLength(edgeCount);
    expect(left('P-01')).toBeLessThan(left('P-02'));
    expect(left('P-03')).toBe(left('P-04'));
    expect(top('P-03')).toBeLessThan(top('P-04'));
    expect(top('P-02')).toBeLessThan(top('P-03'));

    const node = screen.getByTestId('flow-node-P-05');
    expect(node).toHaveTextContent('Define');
    expect(node).toHaveTextContent('Ready');
    expect(node).toHaveTextContent('0/2');
    fireEvent.click(node);
    expect(onPick).toHaveBeenCalledWith('P-05');
  });

  it('never runs off a narrow panel: it switches to the rail', () => {
    let resize!: ResizeObserverCallback;
    vi.stubGlobal('ResizeObserver', function (callback: ResizeObserverCallback) {
      resize = callback;
      return { observe: vi.fn(), disconnect: vi.fn() };
    });
    render(<LaneGraph tasks={PLAN_SAMPLE.tasks} />);
    const size = (width: number) =>
      act(() => resize([{ contentRect: { width, height: 600 } } as ResizeObserverEntry], {} as ResizeObserver));
    size(1000);
    expect(parseFloat(screen.getByTestId('flow-graph').style.width)).toBe(1000);
    size(600);
    expect(screen.getByTestId('flow-graph').querySelector('ul')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('lists the plan in order beside its rail for narrow panels', () => {
    const onPick = vi.fn();
    render(<RailGraph tasks={PLAN_SAMPLE.tasks} onPick={onPick} />);
    const rows = screen.getAllByTestId(/^flow-node-/);
    expect(rows).toHaveLength(PLAN_SAMPLE.tasks.length);
    expect(rows[0]).toHaveTextContent('P-01');
    expect(screen.getAllByTestId(/^flow-edge-/)).toHaveLength(edgeCount);
    fireEvent.click(screen.getByTestId('flow-node-P-05'));
    expect(onPick).toHaveBeenCalledWith('P-05');
  });
});
