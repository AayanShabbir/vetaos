import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { StationProvider } from '../../../shell/useStation';
import { KnowledgeStation } from '../KnowledgeStation';
import { clearTrail } from '../knowledgeSelection';
import { readPlaces } from '../mapLayout';
import { ESTUARY_VAULT } from '../sampleVault';
import type { Vault } from '../vault';

const show = (props: ComponentProps<typeof KnowledgeStation> = {}) =>
  render(
    <MemoryRouter initialEntries={['/knowledge']}>
      <StationProvider>
        <KnowledgeStation {...props} />
      </StationProvider>
    </MemoryRouter>,
  );
const press = (name: string, arg?: string) => {
  let result: ReturnType<typeof pressAction> | undefined;
  act(() => {
    result = pressAction(name, arg);
  });
  return result!;
};
const reader = () => screen.getByTestId('knowledge-reader');
const steps = () =>
  within(screen.getByTestId('knowledge-trail'))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

const LIVE: Vault = {
  ...ESTUARY_VAULT,
  id: 'live-test',
  name: 'Test vault',
  source: { state: 'live', asOf: new Date().toISOString() },
};

const OWN = { vault: LIVE, selectedWorkspace: 'Veta OS' };

describe('Knowledge deck', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/knowledge');
    clearTrail();
  });

  it('shows the sample as SAMPLE and the owner’s own notes as UNKNOWN with the reason', () => {
    const { container } = show();
    const badges = [...container.querySelectorAll('[data-part="truth"]')].map(
      (badge) => badge.textContent,
    );
    expect(badges.filter((text) => text!.includes('LIVE'))).toEqual([]);
    expect(badges.filter((text) => text!.startsWith('UNKNOWN'))).toEqual([
      'UNKNOWNOlympus read port not built',
    ]);
    expect(badges.filter((text) => text!.startsWith('SAMPLE')).length).toBe(badges.length - 1);
    expect(container.querySelectorAll('[data-hero]')).toHaveLength(1);
  });

  it('writes down how the owner got to a note, and goes back along it', () => {
    show();
    expect(steps()).toEqual(['start1Glaze recipes']);
    expect(press('knowledge.previous')).toEqual({
      ok: false,
      reason: 'There is no note before this one.',
    });

    fireEvent.click(within(screen.getByTestId('knowledge-orphans')).getAllByRole('button')[0]!);
    fireEvent.click(within(screen.getByTestId('knowledge-stale')).getAllByRole('button')[0]!);
    fireEvent.click(within(reader()).getAllByTestId(/^knowledge-item-/)[0]!);
    expect(steps().map((text) => text!.replace(/\d.*/, ''))).toEqual([
      'start',
      'no links',
      'to check',
      'by link',
    ]);

    fireEvent.click(screen.getByTestId('knowledge-previous'));
    expect(steps()).toHaveLength(3);
    expect(press('knowledge.trailStep', '1')).toEqual({ ok: true });
    expect(steps()).toEqual(['start1Glaze recipes']);
    expect(within(reader()).getByRole('heading', { name: 'Glaze recipes' })).toBeInTheDocument();
  });

  it('answers a question with quotes and sources, by the field and by name', () => {
    show();
    fireEvent.change(screen.getByTestId('knowledge-search-input'), {
      target: { value: 'moisture' },
    });
    fireEvent.click(screen.getByTestId('knowledge-search-button'));
    expect(screen.getByTestId('knowledge-tab-search')).toHaveAttribute('aria-selected', 'true');
    const answer = screen.getByRole('region', { name: 'What the notes say about moisture' });
    expect(answer).toHaveTextContent('Water the benches in the morning, never at night.');
    fireEvent.click(within(answer).getByRole('button', { name: 'Source 1: Bench moisture' }));
    expect(within(reader()).getByRole('heading', { name: 'Bench moisture' })).toBeInTheDocument();

    expect(press('knowledge.ask', 'honey')).toEqual({ ok: true });
    expect(
      screen.getByRole('region', { name: 'What the notes say about honey' }),
    ).toBeInTheDocument();
    press('knowledge.clearQuestion');
    expect(screen.getByTestId('knowledge-search-input')).toHaveValue('');
  });

  it('finds fewer stale notes when the limit goes up', () => {
    show();
    const count = () =>
      Number(
        /(\d[\d,]*)/
          .exec(screen.getByText(/^Notes to check again: /).textContent!)![1]!
          .replace(',', ''),
      );
    const before = count();
    fireEvent.change(screen.getByTestId('knowledge-stale-limit'), { target: { value: '600' } });
    expect(count()).toBeLessThan(before);
    expect(count()).toBeGreaterThan(0);
  });

  it('lists every decision on the timeline and says what replaced one', () => {
    show();
    const timeline = screen.getByTestId('knowledge-decisions');
    expect(within(timeline).getAllByRole('button')).toHaveLength(16);
    fireEvent.click(
      within(timeline).getByRole('button', {
        name: /Feed the starter once a day, replaced by Feed the starter twice a day/,
      }),
    );
    expect(reader()).toHaveTextContent('replaced by "Feed the starter twice a day"');
  });

  it('changes nothing before the confirm, and only this sample after it', () => {
    show();
    press('knowledge.open', 'orphan:loose-02');
    const before = readPlaces('sample-workshop').get('loose-02');
    expect(before).toBeDefined();
    expect(press('knowledge.confirmWrite').ok).toBe(false);
    fireEvent.click(screen.getByTestId('knowledge-link-note'));
    expect(screen.getByTestId('knowledge-confirm')).toHaveTextContent('Nothing is sent');
    expect(screen.getByTestId('knowledge-confirm-no')).toHaveFocus();
    expect(screen.getByTestId('knowledge-orphans')).toHaveTextContent('No links · 37');

    fireEvent.click(screen.getByTestId('knowledge-confirm-no'));
    expect(screen.queryByTestId('knowledge-confirm')).toBeNull();
    expect(screen.getByTestId('knowledge-orphans')).toHaveTextContent('No links · 37');

    fireEvent.click(screen.getByTestId('knowledge-link-note'));
    fireEvent.click(screen.getByTestId('knowledge-confirm-yes'));
    expect(screen.getByTestId('knowledge-orphans')).toHaveTextContent('No links · 36');
    expect(screen.getByTestId('knowledge-write-result')).toHaveTextContent(
      'Changed in this sample only',
    );
    expect(readPlaces('sample-workshop').get('loose-02')).toEqual(before);
  });

  it('Escape closes the question first, then the note, and leaves the rest', () => {
    show();
    press('knowledge.open', 'loose-02');
    fireEvent.click(screen.getByTestId('knowledge-link-note'));
    fireEvent.keyDown(screen.getByTestId('knowledge-confirm'), { key: 'Escape' });
    expect(screen.queryByTestId('knowledge-confirm')).toBeNull();
    expect(reader()).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('knowledge-reader')).toBeNull();
    expect(screen.getByTestId('knowledge-start')).toBeInTheDocument();
  });

  it('shows a vault from the hub as LIVE and blocks writing while there is no port', () => {
    const { container } = show({ ...OWN });
    expect(container.querySelector('[data-hero] [data-part="truth"]')).toHaveTextContent(/^LIVE/);
    expect(document.body.textContent).not.toMatch(/Example data|SAMPLE/);
    press('knowledge.open', 'node-soil');
    expect(press('knowledge.markChecked', 'node-soil')).toEqual({
      ok: false,
      reason: 'The hub has no write port for notes in this build.',
    });
  });

  it('says Empty for a hub vault without notes instead of drawing a map of nothing', () => {
    show({ ...OWN, vault: { ...LIVE, notes: [] } });
    expect(screen.getByTestId('knowledge-graph-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.queryByTestId('knowledge-map')).toBeNull();
  });

  it('sends one confirmed change through the hub, and keeps the old note when the hub refuses', async () => {
    const onWrite = vi
      .fn()
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValueOnce(undefined);
    show({ ...OWN, onWrite });
    press('knowledge.open', 'node-soil');
    fireEvent.click(screen.getByTestId('knowledge-mark-checked'));
    expect(onWrite).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('knowledge-confirm-yes'));
    await waitFor(() =>
      expect(screen.getByTestId('knowledge-write-result')).toHaveTextContent('Not written'),
    );
    expect(reader()).not.toHaveTextContent('checked 0 days ago');

    fireEvent.click(screen.getByTestId('knowledge-mark-checked'));
    fireEvent.click(screen.getByTestId('knowledge-confirm-yes'));
    await waitFor(() =>
      expect(screen.getByTestId('knowledge-write-result')).toHaveTextContent('Written.'),
    );
    expect(onWrite).toHaveBeenCalledTimes(2);
    expect(onWrite).toHaveBeenLastCalledWith({ kind: 'check', note: 'node-soil', on: LIVE.today });
    expect(reader()).toHaveTextContent('checked 0 days ago');
  });

  it('names its actions while it is on the screen, and only then', () => {
    const { unmount } = show();
    const mine = () => listActions().filter((name) => name.startsWith('knowledge.'));
    expect(mine()).toEqual([
      'knowledge.ask',
      'knowledge.cancelWrite',
      'knowledge.clearQuestion',
      'knowledge.closeReader',
      'knowledge.confirmWrite',
      'knowledge.linkNote',
      'knowledge.markChecked',
      'knowledge.open',
      'knowledge.openConnections',
      'knowledge.openSection',
      'knowledge.previous',
      'knowledge.recheck',
      'knowledge.staleAfter',
      'knowledge.trailStep',
      'knowledge.wholeMap',
      'knowledge.zoomIn',
      'knowledge.zoomOut',
      'knowledge.zoomToNote',
    ]);
    expect(press('knowledge.open', 'no-such-note').ok).toBe(false);
    unmount();
    expect(mine()).toEqual([]);
  });

  it('forgets the open note when the source is denied', () => {
    const { unmount } = show();
    press('knowledge.open', 'kiln-shelf-wash');
    unmount();
    const denied = show({ readState: 'denied' });
    expect(document.body.textContent).not.toMatch(/Shelf wash|Glaze|2,000/);
    denied.unmount();
    show();
    expect(steps()).toEqual(['start1Glaze recipes']);
  });
});
