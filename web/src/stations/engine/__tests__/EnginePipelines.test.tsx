import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { buildTopologicalFlowLayout, DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';

function NavHelper({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="nav-helper" onClick={() => navigate(to)}>
      Go
    </button>
  );
}

describe('EnginePipelines (T1–T8)', () => {
  const origInnerWidth = window.innerWidth;

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: origInnerWidth,
    });
  });

  it('T1: renders #panel-pipelines, #v4-pipelines-stage, 7 DAG nodes, 10 edges, and 4 column headers', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
    expect(document.getElementById('v4-pipelines-stage')).toBeInTheDocument();
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(7);
    expect(document.querySelectorAll('#pipeline-svg .pipeline-edge-group')).toHaveLength(10);

    const headers = Array.from(document.querySelectorAll('#pipeline-svg .pipeline-depth-title')).map(
      (el) => el.textContent,
    );
    expect(headers).toEqual(['Intake', 'Build', 'Verify', 'Release']);
  });

  it('T1b: renders identically on ?tab=pipelines', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/?tab=pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(7);
  });

  it('T2: clicking node demo-t02 updates inspector title, deps, and dependents', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const node = document.querySelector('.pipeline-node[data-task-node="demo-t02"]');
    expect(node).not.toBeNull();
    fireEvent.click(node!);

    expect(document.getElementById('pipeline-task-title')).toHaveTextContent(
      'parallel: Tokens + Shell UI',
    );
    expect(document.getElementById('pipeline-task-deps')).toHaveTextContent('phase: Intake & Lock');
    expect(document.getElementById('pipeline-task-dependents')).toHaveTextContent(
      'phase: Red-Green SHA Gate',
    );
  });

  it('T3: switching to Live mode shows Offline Preview overlay and switching back restores DAG', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('pipeline-mode-live'));
    const overlay = document.getElementById('pipeline-canvas-overlay');
    expect(overlay).not.toHaveAttribute('hidden');
    expect(document.getElementById('pipeline-overlay-title')).toHaveTextContent(
      'Offline / Snapshot state preview',
    );
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(0);

    fireEvent.click(document.getElementById('btn-overlay-demo')!);
    expect(overlay).toHaveAttribute('hidden');
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(7);
  });

  it('T4: Approve / Unblock marks demo-t03 done / VERIFIED and appends [sim:approve] to log', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.getElementById('btn-pipeline-approve')!);
    expect(document.getElementById('pipeline-task-status')).toHaveTextContent('Done');
    expect(document.getElementById('pipeline-task-gate')).toHaveTextContent('VERIFIED');
    expect(document.getElementById('pipeline-run-log')).toHaveTextContent('[sim:approve]');
  });

  it('T5: Reassign cycles demo-t03 harness through HARNESS_SPECS and updates harness note', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Claude');
    fireEvent.click(document.getElementById('btn-pipeline-reassign')!);
    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Codex');
    expect(document.getElementById('pipeline-run-log')).toHaveTextContent('[sim:reassign]');
  });

  it('T6: Center graph button and keyboard +, -, 0, Arrow keys update viewport transform & zoom readout', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const canvas = document.getElementById('pipeline-flow-canvas')!;
    const readout = document.getElementById('pipeline-zoom-readout')!;
    const initialZoom = readout.textContent;

    fireEvent.keyDown(canvas, { key: '+' });
    expect(readout.textContent).not.toBe(initialZoom);

    fireEvent.keyDown(canvas, { key: '-' });
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    fireEvent.keyDown(canvas, { key: '0' });
    expect(readout.textContent).toBe(initialZoom);

    fireEvent.click(document.getElementById('btn-pipeline-fit')!);
    expect(readout.textContent).toBe(initialZoom);
  });

  it('T7: choosing a task slides in the inspector, and Escape closes it', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const inspector = document.getElementById('pipeline-task-inspector')!;
    expect(inspector).toHaveAttribute('hidden');

    const node = document.querySelector('.pipeline-node[data-task-node="demo-t03"]')!;
    fireEvent.click(node);
    expect(inspector).not.toHaveAttribute('hidden');
    expect(inspector).toHaveAttribute('data-harness', 'claude');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(inspector).toHaveAttribute('hidden');

    fireEvent.click(node);
    expect(inspector).not.toHaveAttribute('hidden');
  });

  it('T12: cards show harness, model, machine and dependency count; details show gates and no stage timeline', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const node = document.querySelector('.pipeline-node[data-task-node="demo-t05"]')!;
    expect(node).toHaveAttribute('data-harness', 'hermes');
    expect(node.textContent).toContain('Hermes');
    expect(node.textContent).toContain('Hermes Agent');
    expect(node.textContent).toContain('Rig');
    expect(node.textContent).toContain('2 deps');

    fireEvent.click(node);
    const panel = document.getElementById('pipeline-task-inspector')!;
    expect(panel).toHaveAttribute('data-harness', 'hermes');
    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Hermes');
    expect(document.getElementById('pipeline-task-model')).toHaveTextContent('Hermes Agent');
    expect(document.getElementById('pipeline-task-machine')).toHaveTextContent('Rig');
    const deps = document.getElementById('pipeline-task-deps');
    expect(deps).toHaveTextContent('parallel: Tokens + Shell UI');
    expect(deps).toHaveTextContent('pipeline: Worker Execution (Core)');

    const ladder = panel.querySelector('[aria-label="Gate ladder"]')!;
    const labels = Array.from(ladder.querySelectorAll('li > span:first-child')).map(
      (el) => el.textContent?.split(' ·')[0],
    );
    expect(labels).toEqual(['Planned', 'Built', 'Verifying', 'Signoff']);
    expect(Array.from(ladder.querySelectorAll('li')).map((el) => el.getAttribute('data-state'))).toEqual(
      ['done', 'done', 'now', 'next'],
    );
    expect(document.getElementById('pipeline-timeline')).toBeNull();
    expect(document.getElementById('pipeline-time-axis')).toBeNull();
  });

  it('T8: cleanly unmounts #v4-pipelines-stage when switching to /life', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
        <NavHelper to="/life" />
      </MemoryRouter>,
    );

    expect(document.getElementById('v4-pipelines-stage')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('nav-helper'));
    expect(document.getElementById('v4-pipelines-stage')).not.toBeInTheDocument();
    expect(document.getElementById('panel-life')).toBeInTheDocument();
  });

  it('T9: Kahn topological layout matches legacy depths, column ordering, node x/y, fallbacks, and orthogonal edge paths', () => {
    const wsTasks = DEMO_SNAPSHOT.tasks.filter((t) => t.workspace_id === 'demo-ws-observatory');
    const layout = buildTopologicalFlowLayout(wsTasks);

    expect(layout.layoutMode).toBe('dag');
    expect(layout.nodes).toHaveLength(7);
    expect(layout.edges).toHaveLength(10);
    expect(layout.colHeaders.map((c) => [c.label, c.count])).toEqual([
      ['Intake', 1],
      ['Build', 3],
      ['Verify', 2],
      ['Release', 1],
    ]);

    expect(Object.fromEntries(layout.depthMap)).toEqual({
      'demo-t01': 0,
      'demo-t02': 1,
      'demo-t03': 1,
      'demo-t04': 1,
      'demo-t05': 2,
      'demo-t06': 2,
      'demo-t07': 3,
    });

    const byNodeId = new Map(layout.nodes.map((n) => [String(n.task.task_id), n]));
    // Tallest column (Build, 3 rows) starts at y=54; Intake (1 row) centers vertically at y=170
    expect(byNodeId.get('demo-t01')?.x).toBe(24);
    expect(byNodeId.get('demo-t01')?.y).toBe(170);
    expect(byNodeId.get('demo-t02')?.x).toBe(240);
    expect(byNodeId.get('demo-t02')?.y).toBe(54);
    expect(byNodeId.get('demo-t03')?.y).toBe(170);
    expect(byNodeId.get('demo-t04')?.y).toBe(286);
    expect(byNodeId.get('demo-t05')?.x).toBe(456);
    expect(byNodeId.get('demo-t05')?.y).toBe(112);
    expect(byNodeId.get('demo-t06')?.y).toBe(228);
    expect(byNodeId.get('demo-t07')?.x).toBe(672);
    expect(byNodeId.get('demo-t07')?.y).toBe(170);

    for (const edge of layout.edges) {
      expect(edge.d).toMatch(/^M \d+ \d+ (H \d+|V \d+|.* Q )/);
    }
    expect(layout.edges.some((e) => e.d.includes(' Q '))).toBe(true);

    // Disconnected zero-edge fallback -> constellation mode
    const baseTask = DEMO_SNAPSHOT.tasks[0]!;
    const disconnected: SavantTask[] = [
      { ...baseTask, task_id: 'd1', title: 'A', status: 'todo', workspace_id: 'w1', depends_on: [] },
      { ...baseTask, task_id: 'd2', title: 'B', status: 'done', workspace_id: 'w1', depends_on: [] },
    ];
    const constLayout = buildTopologicalFlowLayout(disconnected);
    expect(constLayout.layoutMode).toBe('constellation');
    expect(constLayout.nodes).toHaveLength(2);
    expect(constLayout.edges).toHaveLength(0);

    // Cycle fallback terminates cleanly and preserves all nodes
    const cyclic: SavantTask[] = [
      { ...baseTask, task_id: 'c1', title: 'C1', status: 'active', workspace_id: 'w1', depends_on: ['c2'] },
      { ...baseTask, task_id: 'c2', title: 'C2', status: 'active', workspace_id: 'w1', depends_on: ['c1'] },
    ];
    const cycleLayout = buildTopologicalFlowLayout(cyclic);
    expect(cycleLayout.layoutMode).toBe('dag');
    expect(cycleLayout.nodes).toHaveLength(2);
    expect(cycleLayout.edges).toHaveLength(2);
  });

  it('T10: removes all window and document listeners registered by EnginePipelinesView on unmount', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    const winAdded: Array<[string, EventListenerOrEventListenerObject]> = [];
    const docAdded: Array<[string, EventListenerOrEventListenerObject]> = [];

    const origWinAdd = window.addEventListener.bind(window);
    const origWinRemove = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRemove = document.removeEventListener.bind(document);

    const winAddSpy = vi
      .spyOn(window, 'addEventListener')
      .mockImplementation((type, listener, options) => {
        if (type === 'resize' || type === 'pointermove' || type === 'pointerup' || type === 'pointercancel') {
          winAdded.push([type, listener]);
        }
        origWinAdd(type, listener, options);
      });
    const winRemSpy = vi
      .spyOn(window, 'removeEventListener')
      .mockImplementation((type, listener, options) => {
        origWinRemove(type, listener, options);
      });
    const docAddSpy = vi
      .spyOn(document, 'addEventListener')
      .mockImplementation((type, listener, options) => {
        if (type === 'keydown' || type === 'click') {
          docAdded.push([type, listener]);
        }
        origDocAdd(type, listener, options);
      });
    const docRemSpy = vi
      .spyOn(document, 'removeEventListener')
      .mockImplementation((type, listener, options) => {
        origDocRemove(type, listener, options);
      });

    try {
      render(
        <MemoryRouter initialEntries={['/engine/pipelines']}>
          <AppRoutes />
          <NavHelper to="/life" />
        </MemoryRouter>,
      );

      expect(winAdded.some(([t]) => t === 'resize')).toBe(true);

      // Choosing a task opens the slide-in inspector, which registers its Escape key listener
      fireEvent.click(document.querySelector('.pipeline-node[data-task-node="demo-t02"]')!);
      expect(docAdded.some(([t]) => t === 'keydown')).toBe(true);

      // Open workspace picker popover so EngineWorkspacesView also registers its document click listener
      fireEvent.click(document.getElementById('btn-workspace-picker')!);
      expect(docAdded.some(([t]) => t === 'click')).toBe(true);

      fireEvent.click(screen.getByTestId('nav-helper'));
      expect(document.getElementById('v4-pipelines-stage')).not.toBeInTheDocument();

      const componentWinListeners = winAdded.filter(
        ([, fn]) => typeof fn === 'function' && fn.name === 'onResize',
      );
      expect(componentWinListeners).toHaveLength(1);
      for (const [type, listener] of componentWinListeners) {
        expect(winRemSpy).toHaveBeenCalledWith(type, listener);
      }
      for (const [type, listener] of docAdded) {
        expect(docRemSpy).toHaveBeenCalledWith(type, listener);
      }
    } finally {
      winAddSpy.mockRestore();
      winRemSpy.mockRestore();
      docAddSpy.mockRestore();
      docRemSpy.mockRestore();
    }
  });

  it('T11: active node drag unmount removes window pointermove, pointerup, and pointercancel', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    const winAdded: Array<[string, EventListenerOrEventListenerObject]> = [];
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRemove = window.removeEventListener.bind(window);

    const winAddSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointermove' || type === 'pointerup' || type === 'pointercancel') {
        winAdded.push([type, listener]);
      }
      origWinAdd(type, listener, options);
    });
    const winRemSpy = vi
      .spyOn(window, 'removeEventListener')
      .mockImplementation((type, listener, options) => {
        origWinRemove(type, listener, options);
      });

    try {
      render(
        <MemoryRouter initialEntries={['/engine/pipelines']}>
          <AppRoutes />
          <NavHelper to="/life" />
        </MemoryRouter>,
      );

      const before = winAdded.length;
      const node = document.querySelector('.pipeline-node[data-task-node="demo-t02"]');
      expect(node).not.toBeNull();
      fireEvent.pointerDown(node!, { button: 0, clientX: 40, clientY: 40 });

      const dragListeners = winAdded.slice(before);
      expect(dragListeners.map(([type]) => type)).toEqual([
        'pointermove',
        'pointerup',
        'pointercancel',
      ]);

      fireEvent.click(screen.getByTestId('nav-helper'));
      expect(document.getElementById('v4-pipelines-stage')).not.toBeInTheDocument();

      for (const [type, listener] of dragListeners) {
        expect(winRemSpy).toHaveBeenCalledWith(type, listener);
      }
    } finally {
      winAddSpy.mockRestore();
      winRemSpy.mockRestore();
    }
  });
});
