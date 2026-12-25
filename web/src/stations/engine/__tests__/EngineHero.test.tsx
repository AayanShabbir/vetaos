import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { HARNESS_SPECS } from '../../../data/harnesses';

const RUN = {
  command_id: 'cmd-1',
  started_at: '2026-12-20T10:00:00.000Z',
  ended_at: null,
  receipt_ref: null,
};
const runs = (...states: string[]) => states.map((state, index) => ({ ...RUN, run_id: `run-${index}`, state }));

function openOverview(result: unknown) {
  window.vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({})),
    listRuns: vi.fn(async () => result),
  } as unknown as Window['vetaosDesktop'];
  render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return screen.getByTestId('engine-hero');
}

const ledger = (state: string, list: unknown[], fetched_at = new Date().toISOString()) => ({
  state,
  source: 'engine_ledger',
  fetched_at,
  runs: list,
});
const number = (id: string) => screen.getByTestId(`hero-${id}`).querySelector('dd')!;
/** A run count is drawn digit by digit for the eye and written once for a screen reader: this is the written one. */
const read = (id: string) => number(id).querySelector('.sr-only')!;

describe('Engine Overview hero slot', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete window.vetaosDesktop;
  });

  it('counts the runs of a live ledger read, each with a mark and a word', async () => {
    const hero = openOverview(
      ledger('live', runs('running', 'running', 'queued', 'succeeded', 'succeeded', 'succeeded', 'failed', 'cancelled')),
    );
    expect(hero.tagName).toBe('SECTION');
    await waitFor(() => expect(hero).toHaveTextContent('LIVE'));
    expect(screen.getByTestId('hero-runs-running')).toHaveTextContent('▶ Running2');
    expect(screen.getByTestId('hero-runs-queued')).toHaveTextContent('○ Queued1');
    expect(screen.getByTestId('hero-runs-done')).toHaveTextContent('● Done3');
    expect(screen.getByTestId('hero-runs-failed')).toHaveTextContent('▲ Failed1');
    expect(screen.getByTestId('hero-runs-failed')).toHaveAttribute('data-tone', 'fail');
    expect(hero).toHaveTextContent(/8 runs read at \d\d:\d\d UTC · 1 in another state/);
  });

  it('shows a real 0, without red, when a live read has no failed run', async () => {
    const hero = openOverview(ledger('live', runs('running')));
    await waitFor(() => expect(hero).toHaveTextContent('LIVE'));
    expect(read('runs-failed')).toHaveTextContent(/^0$/);
    expect(screen.getByTestId('hero-runs-failed')).not.toHaveAttribute('data-tone');
  });

  it('marks a cached read STALE and keeps its counts', async () => {
    const hero = openOverview(ledger('cached', runs('succeeded'), '2026-12-20T10:00:00.000Z'));
    await waitFor(() => expect(hero).toHaveTextContent('STALE'));
    expect(hero).not.toHaveTextContent('LIVE');
    expect(read('runs-done')).toHaveTextContent(/^1$/);
    expect(hero).toHaveTextContent('1 run read at 10:00 UTC');
  });

  it.each([
    ['unavailable', 'Unavailable · Engine ledger could not be read'],
    ['denied', 'The engine ledger denied access'],
  ])('says UNKNOWN and never 0 when the ledger is %s', async (state, reason) => {
    const hero = openOverview({ state });
    await waitFor(() => expect(hero).toHaveTextContent(reason));
    expect(hero).toHaveTextContent('UNKNOWN');
    for (const id of ['runs-running', 'runs-queued', 'runs-done', 'runs-failed']) {
      expect(read(id)).toHaveTextContent(/^not known$/);
      expect(number(id)).not.toHaveTextContent('0');
    }
  });

  it('counts every tool once and marks the counts SAMPLE', () => {
    const hero = openOverview({ state: 'unavailable' });
    const total = HARNESS_SPECS.length;
    const sum = ['working', 'attention', 'failed', 'idle', 'offline'].reduce((all, id) => all + Number(number(`tools-${id}`).textContent), 0);
    expect(sum).toBe(total);
    expect(hero).toHaveTextContent('SAMPLE');
    expect(hero).toHaveTextContent(`${total} tools`);
  });

  it.each([
    [900, 546, true, true],
    // Here the Reactor puts its words beside the machine only while the counts take height from it.
    [894, 586, false, true],
    [614, 522, false, true],
    [520, 560, false, false],
  ])('places the counts by the size of the panel alone, %i by %i', async (width, height, beside, words) => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    // The Reactor sees less height than the panel whenever the counts stand under it.
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      const place = this.closest<HTMLElement>('[data-testid="engine-reactor"]');
      return this === place ? height : height - 24 - (place?.dataset.beside ? 0 : 49);
    });
    openOverview({ state: 'unavailable' });
    const place = screen.getByTestId('engine-reactor');
    expect(place.dataset.beside).toBe(beside ? 'true' : undefined);
    // It stays so after the Reactor has measured itself and chosen.
    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(within(place).getByTestId('reactor')).toHaveAttribute('data-phase', 'failed'));
    expect(place.dataset.beside).toBe(beside ? 'true' : undefined);
    expect(within(place).getByTestId('reactor').dataset.beside !== undefined).toBe(words);
  });

  it('keeps the two ways out, to active work and to the plan', () => {
    const hero = openOverview({ state: 'unavailable' });
    fireEvent.click(within(hero).getByTestId('g02-active-work'));
    expect(document.getElementById('panel-pipelines')).toHaveClass('is-active');
    cleanup();
    fireEvent.click(within(openOverview({ state: 'unavailable' })).getByTestId('g02-review-plan'));
    expect(document.getElementById('panel-plan')).toHaveClass('is-active');
  });
});
