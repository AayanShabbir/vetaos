import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVIDENCE_CHARTS_EXAMPLE, type EvidenceChartsData } from '../../data/evidenceCharts';
import { GalleryPage } from '../../gallery/GalleryPage';
import { V5Charts } from '../V5Charts';

const KINDS = ['latency', 'throughput', 'swimlane', 'quota', 'budgets', 'calendar'] as const;
const TABLE_ROWS: Record<(typeof KINDS)[number], number> = {
  latency: 16,
  throughput: 16,
  swimlane: 6,
  quota: 12,
  budgets: 8,
  calendar: 28,
};

function figure(container: HTMLElement, kind: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-v5-chart="${kind}"]`);
  if (!el) throw new Error(`missing chart ${kind}`);
  return el;
}

describe('V5Charts (R4 rails + charts-v5 data semantics)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders six figures with EXAMPLE DATA tags, units and equivalent tables', () => {
    const { container } = render(<V5Charts />);
    expect(container.querySelector('[data-testid="v5-charts"]')).toBeInTheDocument();

    const figures = container.querySelectorAll<HTMLElement>('[data-v5-chart]');
    expect(figures).toHaveLength(6);
    expect(Array.from(figures).map((el) => el.dataset.v5Chart)).toEqual([...KINDS]);
    expect(within(container).getAllByText('EXAMPLE DATA')).toHaveLength(6);
    expect(container).toHaveTextContent(/offline example/i);
    expect(container).toHaveTextContent(/zero live readings/i);

    for (const kind of KINDS) {
      const fig = figure(container, kind);
      const rows = fig.querySelectorAll('tbody tr');
      expect(rows, `${kind} table rows`).toHaveLength(TABLE_ROWS[kind]);
      expect(fig.querySelector('table thead th'), `${kind} table header`).not.toBeNull();
    }
  });

  it('breaks latency and throughput lines at missing buckets and marks measured zero', () => {
    const { container } = render(<V5Charts />);
    const latency = figure(container, 'latency');
    const throughput = figure(container, 'throughput');

    const p95 = latency.querySelector('path[data-series="p95"]');
    const req = throughput.querySelector('path[data-series="req_s"]');
    expect(p95?.getAttribute('d')).toBeTruthy();
    expect(req?.getAttribute('d')).toBeTruthy();
    // Two contiguous missing buckets split the 16 hours into two segments (no interpolation).
    expect((p95?.getAttribute('d') ?? '').match(/M/g) ?? []).toHaveLength(2);
    expect((req?.getAttribute('d') ?? '').match(/M/g) ?? []).toHaveLength(2);

    expect(latency).toHaveTextContent('GAP');
    expect(latency).toHaveTextContent('0 measured');
    expect(latency).toHaveTextContent(
      'At 11:00 UTC, 95% of requests finished within 218 ms. Target: 180 ms.',
    );
    expect(throughput).toHaveTextContent('req/s');
    expect(throughput).toHaveTextContent('GAP');
    expect(throughput).toHaveTextContent('At 11:00 UTC, traffic was 46 requests/s.');
    expect(within(latency).getAllByText('Missing gap').length).toBeGreaterThanOrEqual(2);
  });

  it('draws an unknown run duration as a start marker with no duration bar', () => {
    const { container } = render(<V5Charts />);
    const swimlane = figure(container, 'swimlane');
    const unknown = swimlane.querySelector<HTMLElement>('[data-run-id="run-04"]');
    const completed = swimlane.querySelector<HTMLElement>('[data-run-id="run-01"]');

    expect(unknown).not.toBeNull();
    expect(unknown?.dataset.durationUnknown).toBe('true');
    expect(unknown?.querySelector('[data-run-bar]')).toBeNull();
    expect(unknown).toHaveTextContent(/duration unknown/i);
    expect(unknown).toHaveTextContent('GAP');
    expect(completed?.querySelector('[data-run-bar]')).not.toBeNull();
    expect(swimlane).toHaveTextContent('minutes');
  });

  it('keeps measured zero distinct from missing in quota, budgets and calendar', () => {
    const { container } = render(<V5Charts />);
    const quota = figure(container, 'quota');
    const budgets = figure(container, 'budgets');
    const calendar = figure(container, 'calendar');

    expect(quota.querySelectorAll('[data-quota-hour]')).toHaveLength(12);
    expect(quota).toHaveTextContent('0 measured');
    expect(quota).toHaveTextContent('GAP');
    expect(quota).toHaveTextContent('calls of cap');

    const rows = budgets.querySelectorAll<HTMLElement>('[data-budget-row]');
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('Hermes');
    const budgetRows = Array.from(budgets.querySelectorAll<HTMLElement>('[data-budget-row]'));
    expect(budgetRows.find((row) => row.textContent?.includes('Grok'))).toHaveTextContent('GAP');
    expect(budgetRows.find((row) => row.textContent?.includes('DeepSeek'))).toHaveTextContent(
      'measured zero',
    );
    expect(budgets).toHaveTextContent('21 Dec · 00:00 UTC');
    expect(budgets).toHaveTextContent('calls');

    expect(calendar.querySelectorAll('[data-calendar-date]')).toHaveLength(28);
    expect(calendar).toHaveTextContent('events per day');
    expect(calendar).toHaveTextContent('0 recorded');
    expect(calendar).toHaveTextContent('GAP');
    expect(calendar).not.toHaveTextContent('?');
  });

  it('treats malformed non-numeric values as GAP, never zero or a question mark', () => {
    const malformed = JSON.parse(JSON.stringify(EVIDENCE_CHARTS_EXAMPLE)) as EvidenceChartsData;
    (malformed.latency_throughput[0] as unknown as { p95_ms: unknown }).p95_ms = 'oops';
    (malformed.runs[1] as unknown as { duration_min: unknown }).duration_min = 'NaN';
    (malformed.hourly_quota[0] as unknown as { used: unknown }).used = Number.NaN;

    const { container } = render(<V5Charts data={malformed} />);
    expect(figure(container, 'latency')).toHaveTextContent('GAP');
    const run02 = figure(container, 'swimlane').querySelector('[data-run-id="run-02"]');
    expect(run02?.getAttribute('data-duration-unknown')).toBe('true');
    expect(run02?.querySelector('[data-run-bar]')).toBeNull();
    const quota00 = figure(container, 'quota').querySelector('[data-quota-hour="00h"]');
    expect(quota00).toHaveTextContent('GAP');
    expect(quota00).not.toHaveTextContent('0 measured');
    expect(figure(container, 'quota').querySelector('[data-quota-hour]')).toHaveTextContent('GAP');
    expect(container.textContent).not.toContain('?');
    expect(container.textContent).not.toMatch(/NaN|oops/);
  });

  it('renders negative measured values as unavailable, never as measured or zero', () => {
    const invalid = JSON.parse(JSON.stringify(EVIDENCE_CHARTS_EXAMPLE)) as EvidenceChartsData;
    invalid.hourly_quota[1]!.used = -3;
    invalid.roster[1]!.budget_used = -5;
    invalid.latency_throughput[0]!.req_s = -2;

    const { container } = render(<V5Charts data={invalid} />);
    const quota01 = figure(container, 'quota').querySelector('[data-quota-hour="01h"]');
    expect(quota01).toHaveTextContent('GAP');
    expect(quota01).not.toHaveTextContent('-3');
    expect(quota01).not.toHaveTextContent('0 measured');
    expect(quota01?.getAttribute('data-state')).toBe('missing');
    expect(figure(container, 'quota').querySelectorAll('tbody tr')[1]).toHaveTextContent(
      'GAP (unavailable)',
    );
    expect(figure(container, 'quota')).not.toHaveTextContent('-3');
    const budgetRow = figure(container, 'budgets').querySelector('[data-budget-row="Codex"]');
    expect(budgetRow).toHaveTextContent('GAP');
    expect(budgetRow).not.toHaveTextContent('-5');
    const throughputRow = figure(container, 'throughput').querySelector('tbody tr');
    expect(throughputRow).toHaveTextContent('Missing gap');
    expect(throughputRow).not.toHaveTextContent('-2');
  });

  it('renders a negative run start as unavailable, never as an invented zero', () => {
    const invalid = JSON.parse(JSON.stringify(EVIDENCE_CHARTS_EXAMPLE)) as EvidenceChartsData;
    invalid.runs[0]!.start_min = -5;

    const { container } = render(<V5Charts data={invalid} />);
    const swimlane = figure(container, 'swimlane');
    const run = swimlane.querySelector<HTMLElement>('[data-run-id="run-01"]');

    expect(run).not.toBeNull();
    expect(run?.querySelector('[data-run-bar]')).toBeNull();
    expect(run?.querySelector('[data-run-marker]')).toBeNull();
    expect(run).toHaveTextContent(/start unknown/i);
    expect(swimlane.querySelectorAll('tbody tr')[0]).toHaveTextContent('Missing');
    expect(swimlane).not.toHaveTextContent('-5');
  });

  it('does not render cells with unexpected state strings as measured', () => {
    const invalid = JSON.parse(JSON.stringify(EVIDENCE_CHARTS_EXAMPLE)) as EvidenceChartsData;
    (invalid.calendar_7x4[0] as unknown as { state: string }).state = 'bogus';
    (invalid.hourly_quota[0] as unknown as { state: string }).state = 'bogus';

    const { container } = render(<V5Charts data={invalid} />);
    const calendar = figure(container, 'calendar');
    const calCell = calendar.querySelector('[data-calendar-date]');
    expect(calCell).toHaveAttribute('data-state', 'missing');
    expect(calCell).toHaveTextContent('GAP');
    expect(calendar.querySelector('tbody tr')).toHaveTextContent('GAP (unavailable)');
    expect(calendar).not.toHaveTextContent('Nov 23 · 4');

    const quota00 = figure(container, 'quota').querySelector('[data-quota-hour="00h"]');
    expect(quota00).toHaveAttribute('data-state', 'missing');
    expect(quota00).toHaveTextContent('GAP');
    expect(figure(container, 'quota').querySelectorAll('tbody tr')[0]).toHaveTextContent(
      'GAP (unavailable)',
    );
  });

  it('ships R4 dark-only tokens and mounts in the Gallery with zero network calls', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const tokensCss = readFileSync(join(here, '../../tokens/v4r4-dark.css'), 'utf8');
    expect(tokensCss).toContain('--p2r3-ink-primary');
    expect(tokensCss).toContain('--p2r3-surface-panel');
    expect(tokensCss).not.toMatch(/data-theme=['"]light['"]/);
    expect(tokensCss).not.toMatch(/@import|https?:\/\//);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    const { container } = render(<GalleryPage />);
    expect(container.querySelector('[data-testid="v5-charts"]')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
