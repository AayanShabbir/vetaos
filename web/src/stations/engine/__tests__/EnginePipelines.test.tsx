import { fireEvent, render, screen, within } from '@testing-library/react';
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

  it('T1: renders #panel-pipelines, #v4-pipelines-stage, 8 DAG nodes, 9 edges, and one column per role', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
    expect(document.getElementById('v4-pipelines-stage')).toBeInTheDocument();
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(8);
    expect(document.querySelectorAll('#pipeline-svg .pipeline-edge-group')).toHaveLength(9);

    const headers = Array.from(document.querySelectorAll('#pipeline-svg .pipeline-depth-title')).map(
      (el) => el.textContent,
    );
    expect(headers).toEqual(['Plan', 'Architect', 'Researcher', 'Architect', 'Engineer', 'Verifier']);
  });

  it('T1b: renders identically on ?tab=pipelines', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/?tab=pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(8);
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
      'Architect: split the work',
    );
    expect(document.getElementById('pipeline-task-deps')).toHaveTextContent('Plan: lock goal and scope');
    expect(document.getElementById('pipeline-task-dependents')).toHaveTextContent(
      'Researcher: library options',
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
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(8);
  });

  it('T4: Approve / Unblock marks demo-t06 done / VERIFIED and appends [sim:approve] to log', () => {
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

  it('T5: Reassign cycles demo-t06 harness through HARNESS_SPECS and updates harness note', () => {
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

    const node = document.querySelector('.pipeline-node[data-task-node="demo-t06"]')!;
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

    for (const [id, harness, model] of [
      ['demo-t03', 'deepseek', 'DeepSeek V4'],
      ['demo-t04', 'hermes', 'Hermes Agent'],
    ]) {
      const researcher = document.querySelector(`.pipeline-node[data-task-node="${id}"]`)!;
      expect(researcher).toHaveAttribute('data-harness', harness);
      expect(researcher.textContent).toContain(model);
      expect(researcher.textContent).toContain('Rig');
      expect(researcher.textContent).toContain('1 dep');
    }

    const node = document.querySelector('.pipeline-node[data-task-node="demo-t05"]')!;
    expect(node).toHaveAttribute('data-harness', 'codex');
    expect(node.textContent).toContain('2 deps');

    fireEvent.click(node);
    const panel = document.getElementById('pipeline-task-inspector')!;
    expect(panel).toHaveAttribute('data-harness', 'codex');
    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Codex');
    expect(document.getElementById('pipeline-task-model')).toHaveTextContent('GPT-6.1 Terra');
    expect(document.getElementById('pipeline-task-machine')).toHaveTextContent('Rig');
    const deps = document.getElementById('pipeline-task-deps');
    expect(deps).toHaveTextContent('Researcher: library options');
    expect(deps).toHaveTextContent('Researcher: prior decisions');

    fireEvent.click(document.querySelector('.pipeline-node[data-task-node="demo-t06"]')!);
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
    expect(layout.nodes).toHaveLength(8);
    expect(layout.edges).toHaveLength(9);
    expect(layout.colHeaders.map((c) => [c.label, c.count])).toEqual([
      ['Plan', 1],
      ['Architect', 1],
      ['Researcher', 2],
      ['Architect', 1],
      ['Engineer', 2],
      ['Verifier', 1],
    ]);

    expect(Object.fromEntries(layout.depthMap)).toEqual({
      'demo-t01': 0,
      'demo-t02': 1,
      'demo-t03': 2,
      'demo-t04': 2,
      'demo-t05': 3,
      'demo-t06': 4,
      'demo-t07': 4,
      'demo-t08': 5,
    });

    // Two-row columns (Researcher, Engineer) start at y=54; single rows center at y=130.
    expect(layout.nodes.map((n) => [n.task.task_id, n.x, n.y])).toEqual([
      ['demo-t01', 24, 130],
      ['demo-t02', 240, 130],
      ['demo-t03', 456, 54],
      ['demo-t04', 456, 206],
      ['demo-t05', 672, 130],
      ['demo-t06', 888, 54],
      ['demo-t07', 888, 206],
      ['demo-t08', 1104, 130],
    ]);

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

  it('T14: at 2400px the inspector docks on the awaiting-approval task and Escape or Close keeps it', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('2400px'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      render(
        <MemoryRouter initialEntries={['/engine/pipelines']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      const inspector = document.getElementById('pipeline-task-inspector')!;
      expect(inspector).not.toHaveAttribute('hidden');
      expect(document.getElementById('pipeline-task-title')).toHaveTextContent('Engineer: worker core');

      fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-shader'));
      expect(document.getElementById('pipeline-task-title')).toHaveTextContent(
        'Boost night-side city lights falloff',
      );

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(inspector).not.toHaveAttribute('hidden');
      fireEvent.click(within(inspector).getByRole('button', { name: 'Close' }));
      expect(inspector).not.toHaveAttribute('hidden');
      expect(document.getElementById('pipeline-task-title')).toHaveTextContent(
        'Boost night-side city lights falloff',
      );
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('T15: at 2400px both timeline and table show, GitHub moves under the left nav, and the detail panel lists the task record', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('2400px'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      render(
        <MemoryRouter initialEntries={['/engine/pipelines']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      expect(document.querySelector('[aria-label="Run timeline"]')).not.toBeNull();
      expect(document.querySelector('[aria-label="Pipeline tasks"]')).not.toBeNull();
      expect(screen.queryByTestId('pipelines-lower-timeline')).toBeNull();
      const leftNav = document.getElementById('pipeline-left-nav')!;
      expect(leftNav.parentElement?.querySelector('[aria-label="GitHub"]')).not.toBeNull();
      expect(document.getElementById('pipeline-task-id')).toHaveTextContent('demo-t06');
    } finally {
      window.matchMedia = origMatchMedia;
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
