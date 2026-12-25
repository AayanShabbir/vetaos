import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import { pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { HOLD_MS } from '../approval/HoldButton';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { buildTopologicalFlowLayout, DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';

function NavHelper({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="nav-helper" onClick={() => navigate(to)}>
      Go
    </button>
  );
}

/** Keeps Approve pressed until it counts. */
function holdApprove() {
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(document.getElementById('btn-pipeline-approve')!, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS));
  } finally {
    vi.useRealTimers();
  }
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

  it('T4: Approve / Unblock asks for a hold, then marks demo-t06 done / VERIFIED and appends [sim:approve] to log', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.getElementById('btn-pipeline-approve')!);
    expect(document.getElementById('pipeline-task-status')).toHaveTextContent('Needs you');
    expect(document.getElementById('pipeline-run-log')).not.toHaveTextContent('[sim:approve]');
    expect(screen.getByText('Keep Approve pressed until the bar is full.')).toBeInTheDocument();

    holdApprove();
    expect(document.getElementById('pipeline-task-status')).toHaveTextContent('Done');
    expect(document.getElementById('pipeline-task-gate')).toHaveTextContent('VERIFIED');
    expect(document.getElementById('pipeline-run-log')).toHaveTextContent('[sim:approve]');
  });

  it('T5: Reassign names the next harness first, and only its confirm changes demo-t06', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Claude');
    fireEvent.click(document.getElementById('btn-pipeline-reassign')!);
    expect(screen.getByTestId('pipelines-reassign')).toHaveTextContent('Has it nowClaude · Claude OpusGets itCodex');
    expect(document.getElementById('pipeline-task-harness-note')).toHaveTextContent('Claude');
    expect(document.getElementById('pipeline-run-log')).not.toHaveTextContent('[sim:reassign]');

    fireEvent.click(screen.getByTestId('pipelines-reassign-confirm'));
    expect(screen.queryByTestId('pipelines-reassign')).toBeNull();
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
        'Smooth the slow-speed torque falloff',
      );

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(inspector).not.toHaveAttribute('hidden');
      fireEvent.click(within(inspector).getByRole('button', { name: 'Close' }));
      expect(inspector).not.toHaveAttribute('hidden');
      expect(document.getElementById('pipeline-task-title')).toHaveTextContent(
        'Smooth the slow-speed torque falloff',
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

describe('EnginePipelines, inside the run', () => {
  const open = () => {
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    return screen.getByTestId('pipelines-scrubber');
  };
  const phaseOf = (id: string) =>
    document.querySelector(`.pipeline-node[data-task-node="${id}"]`)!.getAttribute('data-phase');
  const laneOf = (id: string) =>
    document.querySelector(`[aria-label="Run timeline"] [data-task-id="${id}"]`)!.getAttribute('data-phase');
  const edgeOf = (from: string, to: string) =>
    document.querySelector(`.pipeline-edge-group[data-edge-source="${from}"][data-edge-target="${to}"]`)!;
  const seek = (moment: string) => act(() => void pressAction('pipelines.seek', moment));
  const graphMoment = () => screen.getByTestId('pipelines-graph-moment');
  const moment = () => screen.getByTestId('pipelines-moment');

  it('starts at the latest moment and says so in words', () => {
    const slider = open();
    expect(moment()).toHaveTextContent('LATEST11:16:34');
    expect(graphMoment()).toHaveTextContent('LATEST11:16:34');
    expect(slider).toHaveAttribute('aria-valuetext', '11:16:34, the latest moment');
    expect(screen.getByTestId('pipelines-latest')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('pipelines-headline')).toHaveTextContent('Engineer: worker core waits for your approval');
  });

  it('rewinds the graph, the timeline and the log to the same moment', () => {
    open();
    seek('09:37:20');
    expect(moment()).toHaveTextContent('PAST09:37:20');
    expect(graphMoment()).toHaveTextContent('PAST09:37:20');
    for (const [id, phase] of [
      ['demo-t02', 'done'],
      ['demo-t03', 'running'],
      ['demo-t04', 'running'],
      ['demo-t05', 'waiting'],
      ['demo-t06', 'waiting'],
    ] as const) {
      expect(phaseOf(id)).toBe(phase);
      expect(laneOf(id)).toBe(phase);
    }
    expect(screen.getByTestId('pipelines-headline')).toHaveTextContent('2 tasks run side by side');

    fireEvent.click(screen.getByTestId('pipelines-lower-log'));
    const lines = Array.from(document.querySelectorAll('[aria-label="Run log"] time')).map((el) => el.textContent!);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line <= '09:37:20')).toBe(true);
    expect(screen.getByTestId('pipelines-run-log')).toHaveTextContent('not shown: this is the past');

    fireEvent.click(screen.getByTestId('pipelines-latest'));
    expect(moment()).toHaveTextContent('LATEST');
    expect(phaseOf('demo-t06')).toBe('approval');
    expect(screen.getByTestId('pipelines-run-log')).not.toHaveTextContent('not shown: this is the past');
  });

  it('moves with the arrow keys, from event to event, and to both ends', () => {
    const slider = open();
    const now = () => Number(slider.getAttribute('aria-valuenow'));
    const end = now();
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(now()).toBe(end - 10);
    fireEvent.keyDown(slider, { key: 'ArrowLeft', shiftKey: true });
    expect(now()).toBe(end - 70);
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(now()).toBe(end - 60);
    fireEvent.keyDown(slider, { key: 'PageDown' });
    expect(moment()).toHaveTextContent('PAST11:14:53');
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(now()).toBe(Number(slider.getAttribute('aria-valuemin')));
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(now()).toBe(Number(slider.getAttribute('aria-valuemin')));
    fireEvent.keyDown(slider, { key: 'End' });
    expect(moment()).toHaveTextContent('LATEST');
    expect(now()).toBe(end);
  });

  it('follows a drag', () => {
    const slider = open();
    slider.getBoundingClientRect = () => new DOMRect(100, 0, 400, 40);
    const min = Number(slider.getAttribute('aria-valuemin'));
    const max = Number(slider.getAttribute('aria-valuemax'));
    fireEvent.pointerDown(slider, { button: 0, buttons: 1, clientX: 200 });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(Math.round(min + (max - min) / 4));
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 300 });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(Math.round(min + (max - min) / 2));
    fireEvent.pointerMove(slider, { buttons: 0, clientX: 120 });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(Math.round(min + (max - min) / 2));
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 900 });
    expect(moment()).toHaveTextContent('LATEST');
  });

  it('plays from 1x to 60x and stops at the latest moment', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setInterval', 'clearInterval', 'performance'] });
    try {
      const slider = open();
      const now = () => Number(slider.getAttribute('aria-valuenow'));
      const speeds = Array.from(document.querySelectorAll('[data-speed]')).map((el) => el.textContent);
      expect(speeds).toEqual(['1x', '5x', '15x', '30x', '60x']);

      const gained = (speed: string) => {
        seek('09:30:00');
        fireEvent.click(document.querySelector(`[data-speed="${speed}"]`)!);
        fireEvent.click(screen.getByTestId('pipelines-play'));
        const from = now();
        act(() => void vi.advanceTimersByTime(2000));
        fireEvent.click(screen.getByTestId('pipelines-play'));
        return now() - from;
      };
      const slow = gained('1');
      const fast = gained('60');
      expect(slow).toBeGreaterThanOrEqual(1);
      expect(slow).toBeLessThanOrEqual(3);
      expect(fast).toBeGreaterThanOrEqual(100);
      expect(fast).toBeLessThanOrEqual(130);

      seek('11:16:00');
      fireEvent.click(screen.getByTestId('pipelines-play'));
      expect(screen.getByTestId('pipelines-play')).toHaveTextContent('Pause');
      act(() => void vi.advanceTimersByTime(3000));
      expect(moment()).toHaveTextContent('LATEST');
      expect(screen.getByTestId('pipelines-play')).toHaveTextContent('Play');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a packet only while a real handover is on its way', () => {
    open();
    expect(edgeOf('demo-t06', 'demo-t08')).toHaveAttribute('data-handover', 'held');
    seek('09:15:00');
    expect(screen.queryAllByTestId('pipelines-packet')).toHaveLength(0);
    expect(edgeOf('demo-t01', 'demo-t02')).toHaveAttribute('data-handover', 'idle');
    // The plan is done at 09:18:14 and the next task starts at 09:22:11.
    seek('09:20:00');
    expect(edgeOf('demo-t01', 'demo-t02')).toHaveAttribute('data-handover', 'moving');
    expect(within(edgeOf('demo-t01', 'demo-t02') as unknown as HTMLElement).getByTestId('pipelines-packet')).toBeInTheDocument();
    seek('09:22:11');
    expect(edgeOf('demo-t01', 'demo-t02')).toHaveAttribute('data-handover', 'delivered');
    expect(screen.queryAllByTestId('pipelines-packet')).toHaveLength(0);
  });

  it('marks the critical path in the graph, in the timeline and in words', () => {
    open();
    const critical = Array.from(document.querySelectorAll('.pipeline-node[data-critical]')).map((el) =>
      el.getAttribute('data-task-node'),
    );
    expect(critical).toEqual(['demo-t01', 'demo-t02', 'demo-t03', 'demo-t05', 'demo-t06']);
    expect(document.querySelectorAll('.pipeline-edge-group[data-critical]')).toHaveLength(4);
    const lanes = Array.from(document.querySelectorAll('[aria-label="Run timeline"] [data-task-id][data-critical]'));
    expect(lanes.map((el) => el.getAttribute('data-task-id'))).toEqual(critical);
    expect(document.getElementById('pipeline-stage-legend')).toHaveTextContent(
      'Critical path 47m 57s of work, 1h 18m of waiting. Longest wait 1h 10m, before Engineer: worker core',
    );
  });

  it('locks Approve and Reassign in the past, and frees them at the latest moment', () => {
    open();
    seek('11:10:00');
    expect(document.getElementById('btn-pipeline-approve')).toBeDisabled();
    expect(document.getElementById('btn-pipeline-reassign')).toBeDisabled();
    fireEvent.click(screen.getByTestId('pipelines-latest'));
    expect(document.getElementById('btn-pipeline-approve')).toBeEnabled();
    expect(document.getElementById('btn-pipeline-reassign')).toBeEnabled();
  });

  it('takes a failed node apart: first bad event, cause chain, last good step', () => {
    open();
    expect(document.querySelectorAll('.pipeline-node[data-phase="failed"]')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    expect(phaseOf('demo-t06')).toBe('failed');
    expect(screen.getByTestId('pipelines-headline')).toHaveTextContent('Engineer: worker core failed');
    expect(document.getElementById('btn-pipeline-approve')).toBeDisabled();

    fireEvent.click(screen.getByTestId('pipelines-headline-autopsy'));
    const autopsy = within(screen.getByTestId('pipelines-autopsy'));
    const chain = within(autopsy.getByRole('region', { name: 'Cause chain' })).getAllByRole('listitem');
    expect(chain.map((el) => el.textContent!.match(/\d\d:\d\d:\d\d/)![0])).toEqual([
      '07:21:15',
      '07:27:02',
      '07:35:48',
      '07:41:52',
    ]);
    expect(chain[0]).toHaveTextContent('First bad event · Researcher: library options');
    const good = autopsy.getByRole('region', { name: 'Last good step' });
    expect(good).toHaveTextContent('Briefs sent to both researchers');
    expect(good).toHaveTextContent('07:16:02');

    // A line of the chain takes the whole screen to its moment.
    fireEvent.click(within(chain[0]!).getByRole('button'));
    expect(moment()).toHaveTextContent('PAST07:21:15');
    expect(phaseOf('demo-t03')).toBe('running');
    expect(laneOf('demo-t03')).toBe('running');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('pipelines-autopsy')).toBeNull();
  });

  it('prepares a retry, asks for a confirm, and sends nothing', () => {
    open();
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    act(() => void pressAction('pipelines.autopsy', 'demo-t06'));
    expect(pressAction('pipelines.confirmRetry')).toEqual({ ok: false, reason: 'There is no retry to confirm' });
    expect(screen.queryByTestId('pipelines-retry-confirm')).toBeNull();

    fireEvent.click(screen.getByTestId('pipelines-retry-prepare'));
    const retry = screen.getByTestId('pipelines-retry');
    expect(retry).toHaveAttribute('data-stage', 'review');
    expect(retry).toHaveTextContent('Researcher: library options');
    expect(retry).toHaveTextContent('5,000 nodes');
    expect(retry).not.toHaveTextContent('Prepared, not sent');

    fireEvent.click(screen.getByTestId('pipelines-retry-confirm'));
    expect(retry).toHaveAttribute('data-stage', 'prepared');
    expect(retry).toHaveTextContent('Prepared, not sent');
    expect(phaseOf('demo-t06')).toBe('failed');

    act(() => void pressAction('pipelines.cancelRetry'));
    expect(screen.queryByTestId('pipelines-retry')).toBeNull();
  });

  it('refuses an autopsy of a task that did not fail', () => {
    open();
    const answer = pressAction('pipelines.autopsy', 'demo-t02');
    expect(answer.ok).toBe(false);
    expect(screen.queryByTestId('pipelines-autopsy')).toBeNull();
  });

  it('shows UNKNOWN and no numbers while the live read is off', () => {
    open();
    fireEvent.click(screen.getByTestId('pipeline-mode-live'));
    expect(screen.queryByTestId('pipelines-scrubber')).toBeNull();
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('Not known');
    expect(document.getElementById('pipeline-graph-panel')).toHaveTextContent('UNKNOWN');
    expect(document.getElementById('pipeline-graph-panel')).not.toHaveTextContent('SAMPLE');

    // Nothing of the sample run is left on the screen, and nothing that can be seen in the graph is a number.
    expect(document.querySelectorAll('.pipeline-node, .pipeline-edge-group')).toHaveLength(0);
    expect(document.querySelectorAll('[aria-label="Run timeline"], [aria-label="Pipeline tasks"], [aria-label="Run log"]')).toHaveLength(0);
    const graph = document.getElementById('pipeline-graph-panel')!.cloneNode(true) as HTMLElement;
    graph.querySelectorAll('[hidden]').forEach((el) => el.remove());
    expect(graph.textContent).not.toMatch(/\d/);
    expect(screen.queryByRole('region', { name: 'Recent runs' })).toBeNull();
  });

  it('does not come back to an old moment when the other run was shown in between', () => {
    open();
    seek('09:37:20');
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    expect(moment()).toHaveTextContent('LATEST07:41:52');
    fireEvent.click(screen.getByTestId('pipelines-run-current'));
    expect(moment()).toHaveTextContent('LATEST11:16:34');
    expect(document.getElementById('btn-pipeline-approve')).toBeEnabled();
  });

  it('does not open the failed run or its autopsy again after a visit to another workspace', () => {
    open();
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    fireEvent.click(screen.getByTestId('pipelines-headline-autopsy'));
    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-shader'));
    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-observatory'));
    expect(screen.queryByTestId('pipelines-autopsy')).toBeNull();
    expect(screen.getByTestId('pipelines-run-current')).toHaveAttribute('aria-pressed', 'true');

    // From another workspace the row of the failed run still leads straight to it.
    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-shader'));
    fireEvent.click(screen.getByTestId('recent-run-8'));
    expect(phaseOf('demo-t06')).toBe('failed');
  });

  it('says what really unlocks Approve in the failed run, also in its past', () => {
    open();
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    seek('07:20:00');
    const inspector = document.getElementById('pipeline-task-inspector')!;
    expect(inspector).toHaveTextContent('Choose "This run" to approve or reassign.');
    expect(inspector).not.toHaveTextContent('Go to the latest moment to approve');
  });

  it('shows the gate of the past, not the gate of today', () => {
    open();
    holdApprove();
    expect(document.getElementById('pipeline-task-gate')).toHaveTextContent('VERIFIED');
    seek('11:10:00');
    expect(document.getElementById('pipeline-task-gate')).toHaveTextContent('AWAITING APPROVAL');
    seek('11:02:15');
    expect(document.getElementById('pipeline-task-gate')).toHaveTextContent('Gate not known then');
  });

  it('refuses a moment that is not on a clock', () => {
    open();
    for (const wrong of ['10:75', '09:99:99', '24:00', '99999', 'noon']) {
      expect(pressAction('pipelines.seek', wrong).ok).toBe(false);
    }
    expect(moment()).toHaveTextContent('LATEST');
    seek('10:15');
    expect(moment()).toHaveTextContent('PAST10:15:00');
  });

  it('never counts a task without a time as zero', () => {
    open();
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    fireEvent.click(screen.getByTestId('pipelines-headline-autopsy'));
    fireEvent.click(screen.getByTestId('pipelines-retry-prepare'));
    expect(screen.getByTestId('pipelines-retry')).toHaveTextContent(
      'At least 30m 43s. No time is recorded for Verifier: independent check',
    );
    fireEvent.click(screen.getByTestId('pipelines-lower-table'));
    expect(screen.getByRole('row', { name: /Verifier: independent check/ })).toHaveTextContent('not started');
  });

  it('keeps red for the task that failed: a warning has its own mark and no red', () => {
    open();
    fireEvent.click(screen.getByTestId('pipelines-run-failed'));
    fireEvent.click(screen.getByTestId('pipelines-headline-autopsy'));
    fireEvent.click(screen.getByTestId('pipelines-lower-log'));
    const lines = Array.from(document.querySelectorAll('[aria-label="Run log"] li'));
    expect(lines.filter((el) => el.textContent!.includes('△')).map((el) => el.getAttribute('data-tone'))).toEqual(['warn', 'warn', 'warn']);
    expect(lines.filter((el) => el.textContent!.includes('▲')).map((el) => el.getAttribute('data-tone'))).toEqual(['fail']);

    for (const file of ['parts/PipelineGraph', 'parts/RunLog', 'parts/RunScrubber', 'parts/AutopsyPanel']) {
      const css = readFileSync(join(process.cwd(), `src/stations/engine/pipelines/${file}.module.css`), 'utf8');
      const red = css.match(/[^{}]+\{[^{}]*--hv-status-offline[^{}]*\}/g) ?? [];
      expect(red.length).toBeGreaterThan(0);
      for (const rule of red) expect(rule.split('{')[0]).toMatch(/fail|broken|data-last/);
    }
  });

  it('puts the timeline away when there is no task, and says what is known', () => {
    open();
    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-empty'));
    expect(document.querySelector('[aria-label="Run timeline"]')).toBeNull();
    expect(document.getElementById('pipeline-overlay-body')).toHaveTextContent(
      'Its last run began at 09:04 and took 1m. Stopped: Workspace has no tasks to run.',
    );
  });

  it('stops the clock of the run while the tab is hidden, also with reduced motion', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const show = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    };
    try {
      for (const motion of ['full', 'reduced']) {
        document.documentElement.dataset.motion = motion;
        const { unmount } = render(
          <MemoryRouter initialEntries={['/engine/pipelines']}>
            <AppRoutes />
          </MemoryRouter>,
        );
        const now = () => Number(screen.getByTestId('pipelines-scrubber').getAttribute('aria-valuenow'));
        seek('09:30:00');
        fireEvent.click(screen.getByTestId('pipelines-play'));
        show(true);
        const from = now();
        act(() => void vi.advanceTimersByTime(5000));
        expect(now()).toBe(from);
        show(false);
        act(() => void vi.advanceTimersByTime(2000));
        expect(now()).toBeGreaterThan(from + 50);
        expect(now()).toBeLessThan(from + 130);
        unmount();
      }
    } finally {
      delete (document as { hidden?: boolean }).hidden;
      delete document.documentElement.dataset.motion;
      vi.useRealTimers();
    }
  });
});

describe('EnginePipelines: a decision belongs to one task', () => {
  const open = () =>
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );
  const phaseOf = (id: string) =>
    document.querySelector(`.pipeline-node[data-task-node="${id}"]`)!.getAttribute('data-phase');
  const select = (id: string) =>
    fireEvent.click(document.querySelector(`.pipeline-node[data-task-node="${id}"]`)!);
  const press = (name: string, id?: string) => {
    let answer: ReturnType<typeof pressAction>;
    act(() => {
      answer = pressAction(name, id);
    });
    return answer!;
  };
  const approve = () => document.getElementById('btn-pipeline-approve')!;
  const reassign = () => document.getElementById('btn-pipeline-reassign')!;
  const harness = () => document.getElementById('pipeline-task-harness-note')!.textContent;
  const shownTask = () => document.getElementById('pipeline-task-id')!.textContent;
  const inspector = () => document.getElementById('pipeline-task-inspector')!;

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['pointer', 'keyboard'])('drops a %s hold when another task is selected on the way', (by) => {
    open();
    select('demo-t06');
    vi.useFakeTimers();
    approve().focus();
    if (by === 'pointer') fireEvent.pointerDown(approve(), { button: 0 });
    else fireEvent.keyDown(approve(), { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
    select('demo-t07');
    // The key is still down, so the keyboard goes on repeating it.
    fireEvent.keyDown(approve(), { key: 'Enter', repeat: true });
    act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
    expect(shownTask()).toBe('demo-t07');
    expect(phaseOf('demo-t06')).toBe('approval');
    expect(phaseOf('demo-t07')).toBe('ready');
    expect(document.getElementById('pipeline-run-log')).not.toHaveTextContent('[sim:approve]');
  });

  it('drops a hold when the task itself changes on the way', () => {
    open();
    select('demo-t06');
    press('pipelines.reassign', 'demo-t06');
    vi.useFakeTimers();
    act(() => approve().focus());
    const before = approve();
    fireEvent.keyDown(before, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
    // The same task gets news: another harness.
    press('pipelines.confirmReassign', 'demo-t06');
    act(() => approve().focus());
    act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
    expect(harness()).toBe('Codex');
    expect(approve()).not.toBe(before);
    expect(phaseOf('demo-t06')).toBe('approval');
  });

  it('keeps the focus on Approve after a finished keyboard hold', () => {
    open();
    select('demo-t06');
    act(() => approve().focus());
    vi.useFakeTimers();
    fireEvent.keyDown(approve(), { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(phaseOf('demo-t06')).toBe('done');
    expect(approve()).toHaveFocus();
    expect(approve()).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the harness of a task that is over', () => {
    open();
    select('demo-t07');
    holdApprove();
    expect(phaseOf('demo-t07')).toBe('done');
    const before = harness();
    expect(reassign()).toBeDisabled();
    fireEvent.click(reassign());
    expect(press('pipelines.reassign', 'demo-t07')).toEqual({
      ok: false,
      reason: 'This task is over, so it keeps its harness.',
    });
    expect(press('pipelines.confirmReassign', 'demo-t07').ok).toBe(false);
    expect(harness()).toBe(before);
    expect(inspector()).toHaveTextContent('It is over, so it keeps its harness.');
  });

  it('gives a task to exactly the harness it named, all the way round the list', () => {
    open();
    select('demo-t06');
    const seen = new Set<string>();
    for (let turn = 0; turn < HARNESS_SPECS.length; turn += 1) {
      fireEvent.click(reassign());
      const named = screen.getByTestId('pipelines-reassign-confirm').textContent!.replace('Give it to ', '');
      fireEvent.click(screen.getByTestId('pipelines-reassign-confirm'));
      expect(harness()).toBe(named);
      seen.add(named);
    }
    expect([...seen].sort()).toEqual(HARNESS_SPECS.map((item) => item.name).sort());
  });

  it('forgets the new harness when it is cancelled, or another task is shown', () => {
    open();
    select('demo-t06');
    fireEvent.click(reassign());
    fireEvent.click(within(screen.getByTestId('pipelines-reassign')).getByText('Cancel'));
    expect(screen.queryByTestId('pipelines-reassign')).toBeNull();
    expect(reassign()).toHaveFocus();

    fireEvent.click(reassign());
    expect(press('pipelines.confirmReassign', 'demo-t07').ok).toBe(false);
    select('demo-t07');
    expect(screen.queryByTestId('pipelines-reassign')).toBeNull();
    expect(press('pipelines.confirmReassign', 'demo-t07').ok).toBe(false);
    select('demo-t06');
    expect(screen.queryByTestId('pipelines-reassign')).toBeNull();
    expect(harness()).toBe('Claude');
  });

  it('opens the detail and goes to Approve when it is asked for by name, and still wants the hold', () => {
    open();
    expect(inspector()).not.toBeVisible();
    expect(press('pipelines.approve', 'demo-t06')).toEqual({ ok: true });
    expect(inspector()).toBeVisible();
    expect(approve()).toHaveFocus();
    expect(phaseOf('demo-t06')).toBe('approval');

    // Another task by name: that one is shown, not the one that was there.
    expect(press('pipelines.approve', 'demo-t07')).toEqual({ ok: true });
    expect(shownTask()).toBe('demo-t07');
    expect(approve()).toHaveFocus();
    expect(phaseOf('demo-t07')).toBe('ready');
    holdApprove();
    expect(phaseOf('demo-t07')).toBe('done');
    expect(phaseOf('demo-t06')).toBe('approval');
  });

  it('refuses to approve by name what it cannot show, and what is approved', () => {
    open();
    for (const wrong of [undefined, 'demo-t99', 'demo-t01']) {
      expect(press('pipelines.approve', wrong).ok).toBe(false);
    }
    expect(inspector()).not.toBeVisible();
  });

  it('does not show another task in place of one that the filters hide', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <NavHelper to="/engine/pipelines" />
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-pipeline-priority="critical"]')!);
    fireEvent.click(screen.getByTestId('nav-helper'));
    const hidden = 'The filters hide this task. Change them first';
    expect(press('pipelines.approve', 'demo-t07')).toEqual({ ok: false, reason: hidden });
    expect(press('pipelines.reassign', 'demo-t07')).toEqual({ ok: false, reason: hidden });
    expect(press('pipelines.approve', 'demo-t06')).toEqual({ ok: true });
    expect(shownTask()).toBe('demo-t06');
  });

  it('goes to Approve from the command line too', () => {
    open();
    press('shell.command');
    const dialog = document.querySelector<HTMLDialogElement>('#command-palette')!;
    expect(dialog).toHaveAttribute('open');
    press('pipelines.approve', 'demo-t06');
    expect(approve()).not.toHaveFocus();
    act(() => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    });
    expect(approve()).toHaveFocus();
  });
});
