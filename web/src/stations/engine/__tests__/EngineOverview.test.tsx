import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';

const OVERVIEW_IDS = [
  'panel-overview',
  'overview-bridge-pill',
  'overview-bridge-text',
  'overview-workstreams',
  'overview-topology-meta',
  'overview-topology-badge',
  'btn-overview-retry',
  'overview-topology-strip',
  'overview-topology-note',
  'overview-status-queue',
  'kpi-val-workspaces',
  'kpi-sub-workspaces',
  'kpi-badge-workspaces',
  'kpi-val-tasks',
  'kpi-sub-tasks',
  'kpi-badge-tasks',
  'kpi-val-edges',
  'kpi-sub-edges',
  'kpi-badge-edges',
  'kpi-val-harnesses',
  'overview-run-stream',
  'overview-harness-matrix',
  'overview-schedule',
] as const;

describe('Engine Overview', () => {
  afterEach(() => {
    cleanup();
  });

  it('T6: renders #panel-overview, all 23 IDs, KPIs, 5 bento cards, and dense rows', async () => {
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const panel = document.getElementById('panel-overview');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveClass('is-active');

    for (const id of OVERVIEW_IDS) {
      expect(document.getElementById(id), `missing #${id}`).toBeInTheDocument();
    }

    expect(document.getElementById('kpi-val-workspaces')).toHaveTextContent('4');
    expect(document.getElementById('kpi-val-tasks')).toHaveTextContent('12');
    expect(document.getElementById('kpi-val-edges')).toHaveTextContent('12');
    expect(document.getElementById('kpi-val-harnesses')).toHaveTextContent('9');
    expect(document.getElementById('kpi-val-harnesses')).toHaveTextContent(String(HARNESS_TOTAL_COUNT));

    expect(document.querySelectorAll('#overview-workstreams tbody tr')).toHaveLength(4);
    expect(document.querySelectorAll('#overview-topology-strip .v4-topology-node-btn')).toHaveLength(3);
    expect(document.querySelectorAll('#overview-status-queue .bento-queue-list .overview-row')).toHaveLength(5);
    expect(document.querySelectorAll('#overview-run-stream .bento-stream-list .overview-row')).toHaveLength(0);
    await waitFor(() =>
      expect(document.getElementById('overview-run-stream')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      ),
    );
    expect(document.querySelectorAll('#overview-harness-matrix .bento-matrix-list .overview-row')).toHaveLength(9);
    expect(document.querySelectorAll('#overview-schedule .bento-schedule-list .overview-row')).toHaveLength(6);
  });

  it('T7: sorts workstreams table when clicking header cells', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const headers = document.querySelectorAll('#overview-workstreams thead th');
    expect(headers).toHaveLength(4);

    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-sort', 'ascending');
    expect(document.querySelector('#overview-workstreams tbody tr td')).toHaveTextContent(
      'Earth Shader Calibration',
    );

    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-sort', 'descending');
    expect(document.querySelector('#overview-workstreams tbody tr td')).toHaveTextContent(
      'Inventory cleanup',
    );
  });

  it('T8: jumps from attention queue to Pipelines and from harness matrix to Fleet', () => {
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const firstQueueRow = document.querySelector(
      '#overview-status-queue .bento-queue-list .overview-row',
    )!;
    fireEvent.click(firstQueueRow);
    expect(document.getElementById('panel-pipelines')).toHaveClass('is-active');

    fireEvent.click(document.querySelector('[data-testid="engine-tab-overview"]')!);
    expect(document.getElementById('panel-overview')).toHaveClass('is-active');
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const claudeMatrixRow = document.querySelector(
      '#overview-harness-matrix .overview-row[data-harness="claude"]',
    )!;
    fireEvent.click(claudeMatrixRow);
    expect(document.getElementById('panel-fleet')).toHaveClass('is-active');
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');
  });

  it("T9: queue gate badge reads each row's own task gate, not the harness gate", () => {
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const pillFor = (title: string) =>
      Array.from(document.querySelectorAll('#overview-status-queue .bento-queue-list .overview-row'))
        .find((row) => row.querySelector('.queue-title')?.textContent === title)
        ?.querySelector('.status-pill');

    // demo-t04 is UNVERIFIED while its harness (Antigravity) is VERIFIED.
    expect(pillFor('parallel: UI Polish & Local Lint')?.textContent).toBe('○ UNVERIFIED');
    // demo-t01 is VERIFIED.
    expect(pillFor('phase: Intake & Lock')?.textContent).toBe('✓ VERIFIED');
  });

  it('T10: Overview mounts solar backdrop owner, high-contrast scrims, and compact 1024x600 rules', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const shell = container.querySelector('#v4-viewport-shell');
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');
    expect(container.querySelector('#solar-stage')).toHaveAttribute('data-focus', 'sun');

    const here = dirname(fileURLToPath(import.meta.url));
    const overviewCss = readFileSync(join(here, '../overview/EngineOverviewView.module.css'), 'utf8');
    expect(overviewCss).not.toMatch(new RegExp('!' + 'important', 'i'));
    expect(overviewCss).not.toMatch(/#0a84ff/i);
    expect(overviewCss).toMatch(/color-mix\(in srgb, var\(--hv-surface\) (8\d|9\d)%/);
    expect(overviewCss).toMatch(/@media\s*\([^)]*(700px|1120px)/);

    const shellCss = readFileSync(join(here, '../../../shell/ViewportShell.module.css'), 'utf8');
    expect(shellCss).not.toMatch(/min-height:\s*700px/);
  });
});
