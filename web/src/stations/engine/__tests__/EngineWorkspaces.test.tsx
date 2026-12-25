import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';

describe('EngineWorkspaces (T9–T13)', () => {
  const origInnerWidth = window.innerWidth;

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: origInnerWidth,
    });
  });

  it('T9: /engine/workspaces renders #pipeline-left-nav with Open filter active and 3 workspaces', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.getElementById('pipeline-left-nav')).toBeInTheDocument();
    expect(screen.getByTestId('pipeline-filter-open')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('3');
    expect(document.getElementById('pipeline-workspace-subtitle')).toHaveTextContent(`${HARNESS_TOTAL_COUNT}-harness workflow`);
    expect(screen.getByTestId('pipeline-ws-demo-ws-observatory')).toBeInTheDocument();
    expect(screen.getByTestId('pipeline-ws-demo-ws-shader')).toBeInTheDocument();
    expect(screen.getByTestId('pipeline-ws-demo-ws-empty')).toBeInTheDocument();
  });

  it('T10: clicking pipeline-ws-demo-ws-shader updates active workspace capsule and renders 4 DAG nodes', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-shader'));
    expect(document.getElementById('pipeline-active-ws-name')).toHaveTextContent(
      'Elbow Sensor Calibration',
    );
    expect(document.getElementById('pipeline-active-ws-counts')).toHaveTextContent(
      '4 tasks · 3 edges',
    );
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(4);
  });

  it('T11: All filter reveals Inventory cleanup (zero-edge constellation) and Empty Sandbox Workspace', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('pipeline-filter-all'));
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('4');

    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-inventory'));
    expect(document.getElementById('pipeline-canvas-notice-text')).toHaveTextContent(
      'Unlinked tasks — grouped by stage',
    );
    expect(document.querySelectorAll('#pipeline-svg .pipeline-node')).toHaveLength(2);
    expect(document.querySelectorAll('#pipeline-svg .pipeline-edge-group')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('pipeline-ws-demo-ws-empty'));
    expect(document.getElementById('pipeline-canvas-overlay')).not.toHaveAttribute('hidden');
    expect(document.getElementById('pipeline-overlay-title')).toHaveTextContent(
      'Empty sandbox workspace',
    );
  });

  it('T12: search input filters workspaces and Reset filters restores all workspaces', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const search = document.getElementById('pipeline-workspace-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'Shader' } });
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('1');

    fireEvent.change(search, { target: { value: 'nonexistent-xyz' } });
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('0');
    expect(document.getElementById('pipeline-ws-empty')).not.toHaveAttribute('hidden');

    fireEvent.click(document.getElementById('btn-pipeline-ws-reset')!);
    expect(search.value).toBe('');
    expect(document.getElementById('pipeline-ws-count')).toHaveTextContent('4');
  });

  it('T13: Status (OR) and Priority (AND) filter chips filter DAG tasks and popover toggles', () => {
    render(
      <MemoryRouter initialEntries={['/engine/pipelines']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const activeChip = document.querySelector('[data-pipeline-status="active"]')!;
    fireEvent.click(activeChip);
    expect(activeChip).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('pipeline-canvas-notice-text')).toHaveTextContent(
      'Filtered 2 of 8 tasks',
    );

    const criticalChip = document.querySelector('[data-pipeline-priority="critical"]')!;
    fireEvent.click(criticalChip);
    expect(criticalChip).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('pipeline-canvas-notice-text')).toHaveTextContent(
      'Filtered 1 of 8 tasks',
    );

    const picker = document.getElementById('btn-workspace-picker')!;
    const popover = document.getElementById('pipeline-workspace-popover')!;
    expect(popover).toHaveAttribute('hidden');
    fireEvent.click(picker);
    expect(popover).not.toHaveAttribute('hidden');
    expect(picker).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens the failed sample run from the recent runs', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('recent-run-8'));
    expect(screen.getByTestId('pipelines-run-failed')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('pipelines-headline')).toHaveTextContent('Engineer: worker core failed');
  });

  it('shows the tasks of a sample workspace on the Map sheet, and a pick opens that task in Pipelines', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspace']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const detail = screen.getByTestId('workspace-detail');
    expect(screen.getByTestId('workspace-back-to-earth')).toHaveTextContent('Back to Topology');
    expect(detail).toHaveTextContent('Engineer: worker core waits for your approval');
    fireEvent.click(detail.querySelector('[data-task-id="demo-t05"]')!);
    expect(document.getElementById('v4-pipelines-stage')).toBeInTheDocument();
    expect(document.getElementById('pipeline-task-title')).toHaveTextContent('Architect: merge findings');
  });

  it('shows the approval mark only for a run that waits for one', () => {
    render(
      <MemoryRouter initialEntries={['/engine/workspaces']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /Paused for approval/ })).toHaveAttribute('data-phase', 'approval');
    expect(screen.getByRole('button', { name: /Workspace has no tasks to run/ })).toHaveAttribute('data-phase', 'blocked');
  });
});
