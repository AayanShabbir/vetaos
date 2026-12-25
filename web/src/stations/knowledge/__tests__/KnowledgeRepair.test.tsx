import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { pressAction } from '../../../actions/namedActions';
import { StationProvider } from '../../../shell/useStation';
import { KnowledgeStation } from '../KnowledgeStation';
import { WORLD } from '../knowledgeAnchor';
import { clearTrail, selectKnowledge } from '../knowledgeSelection';
import { buildModel, crosses, drawFocus, drawGround, fitCamera, toScreen } from '../mapDraw';
import { layoutVault } from '../mapLayout';
import type { Ink } from '../../../components/deck/canvas';
import { TopicPanel } from '../parts/TopicPanel';
import { ESTUARY_VAULT, SAMPLE_VAULT } from '../sampleVault';
import { applyChanges, ageOf, ask, findStale, indexVault, type Note, type Vault } from '../vault';

type Props = ComponentProps<typeof KnowledgeStation>;

const tree = (props: Props = {}) => (
  <MemoryRouter initialEntries={['/knowledge']}>
    <StationProvider>
      <KnowledgeStation {...props} />
    </StationProvider>
  </MemoryRouter>
);
const show = (props: Props = {}) => render(tree(props));
const press = (name: string, arg?: string) => {
  let result: ReturnType<typeof pressAction> | undefined;
  act(() => {
    result = pressAction(name, arg);
  });
  return result!;
};
const LIVE: Vault = {
  ...ESTUARY_VAULT,
  id: 'live-repair',
  name: 'Test vault',
  source: { state: 'live', asOf: new Date().toISOString() },
};
const OWN = { vault: LIVE, selectedWorkspace: 'Veta OS' };
const dated = (checked: string | null): Vault => ({
  ...LIVE,
  notes: LIVE.notes.map((note) => ({ ...note, checked })),
});

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/knowledge');
  clearTrail();
});

describe('notes from the hub are withheld like the examples', () => {
  it.each([
    ['another workspace', { vault: LIVE, selectedWorkspace: 'School' }],
    ['no confirmed workspace', { vault: LIVE }],
    ['an empty vault of another workspace', { vault: { ...LIVE, notes: [] } }],
  ])('%s', (_, props) => {
    show(props);
    expect(screen.getByTestId('knowledge-scope-withheld')).toBeInTheDocument();
    expect(screen.queryByTestId('knowledge-map')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Sediment budget|Test vault|LIVE/);
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(/Notes\s*UNKNOWN/);
  });

  it.each(['denied', 'empty'] as const)('a read that is %s wins over notes in memory', (state) => {
    const { rerender } = show(OWN);
    expect(screen.getByTestId('knowledge-map')).toBeInTheDocument();
    rerender(tree({ ...OWN, readState: state }));
    expect(screen.getByTestId('knowledge-graph-state')).toHaveAttribute('data-state', state);
    expect(screen.queryByTestId('knowledge-map')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Sediment budget|Test vault|LIVE/);
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(/Notes\s*UNKNOWN/);
  });

  it('keeps the age of a vault that was read and has no notes', () => {
    const asOf = new Date(Date.now() - 3.5 * 86_400_000).toISOString();
    const { container } = show({
      ...OWN,
      vault: { ...LIVE, notes: [], source: { state: 'stale', asOf } },
    });
    expect(container.querySelector('[data-hero] [data-part="truth"]')).toHaveTextContent('STALE3d');
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(asOf.slice(0, 10));
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(/Notes\s*0/);
  });
});

describe('the question before a write', () => {
  it.each(['cancel', 'escape'])('gives the focus back to the button that asked: %s', (way) => {
    show();
    press('knowledge.open', 'orphan:loose-02');
    const asked = screen.getByTestId('knowledge-link-note');
    asked.focus();
    fireEvent.click(asked);
    expect(screen.getByTestId('knowledge-confirm-no')).toHaveFocus();
    if (way === 'cancel') fireEvent.click(screen.getByTestId('knowledge-confirm-no'));
    else fireEvent.keyDown(screen.getByTestId('knowledge-confirm'), { key: 'Escape' });
    expect(asked).toHaveFocus();
  });

  it('gives the focus to the reader when the change takes the button away', () => {
    show();
    press('knowledge.open', 'orphan:loose-02');
    screen.getByTestId('knowledge-link-note').focus();
    fireEvent.click(screen.getByTestId('knowledge-link-note'));
    fireEvent.click(screen.getByTestId('knowledge-confirm-yes'));
    expect(screen.queryByTestId('knowledge-link-note')).toBeNull();
    expect(screen.getByTestId('knowledge-reader-close')).toHaveFocus();
  });

  it('sends a change once while the hub has not answered, also after a visit elsewhere', async () => {
    let answer = () => {};
    const onWrite = vi.fn(() => new Promise<void>((done) => (answer = done)));
    const { unmount } = show({ ...OWN, onWrite });
    press('knowledge.open', 'node-soil');
    press('knowledge.markChecked', 'node-soil');
    act(() => {
      pressAction('knowledge.confirmWrite');
      pressAction('knowledge.confirmWrite');
    });
    expect(onWrite).toHaveBeenCalledTimes(1);
    const waits = {
      ok: false,
      reason: 'The hub has not answered the last change to this note yet.',
    };
    expect(press('knowledge.markChecked', 'node-soil')).toEqual(waits);
    unmount();
    show({ ...OWN, onWrite });
    expect(press('knowledge.markChecked', 'node-soil')).toEqual(waits);
    await act(async () => answer());
    await waitFor(() => expect(press('knowledge.markChecked', 'node-soil')).toEqual({ ok: true }));
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it('asks for no link that is there already or goes nowhere', () => {
    show({ ...OWN, onWrite: vi.fn() });
    const { id, links } = LIVE.notes.find((note) => note.links.length)!;
    expect(press('knowledge.linkNote', `${id}>${id}`)).toEqual({
      ok: false,
      reason: 'A note cannot link to itself.',
    });
    expect(press('knowledge.linkNote', `${id}>${links[0]}`)).toEqual({
      ok: false,
      reason: 'This link is there already.',
    });
    expect(screen.queryByTestId('knowledge-confirm')).toBeNull();
    const again = applyChanges(LIVE, [
      { kind: 'link', note: id, to: links[0]! },
      { kind: 'link', note: id, to: id },
    ]);
    expect(again.notes.find((note) => note.id === id)!.links).toEqual(links);
  });

  it('does not put an older check over a newer one from the hub', () => {
    const { id } = LIVE.notes[0]!;
    const vault = dated('2026-09-20');
    const after = applyChanges(vault, [{ kind: 'check', note: id, on: '2026-09-01' }]);
    expect(after.notes[0]!.checked).toBe('2026-09-20');
  });
});

describe('a note without a check date', () => {
  it('is counted apart, and a topic of such notes has no number to check', () => {
    const none = indexVault(dated(null));
    expect(none.undated).toBe(LIVE.notes.length);
    expect(findStale(none, 30)).toEqual([]);
    expect(ask(none, 'estuary', 30)).toMatchObject({ stale: 0, newest: null });
    expect(ask(none, 'estuary', 30).undated).toBeGreaterThan(0);

    render(<TopicPanel index={none} source={LIVE.source} limit={30} />);
    const table = screen.getByRole('table', { name: 'Notes by topic', hidden: true });
    for (const row of within(table).getAllByRole('row', { hidden: true }).slice(1))
      expect(within(row).getAllByRole('cell', { hidden: true })[1]).toHaveTextContent('not known');
    expect(screen.getByText(/^\d+ without a check date/)).toBeInTheDocument();
  });

  it('never shows as nothing to check', () => {
    show({ ...OWN, vault: dated(null) });
    fireEvent.click(screen.getByTestId('knowledge-tab-properties'));
    expect(screen.getByTestId('knowledge-stale')).toHaveTextContent(/not known *of 22 notes/);
    expect(document.querySelector('[data-hero]')).toHaveTextContent('UNKNOWN to check');
  });

  it('takes a date that cannot be right as no date', () => {
    const note = (checked: string): Note => ({ ...LIVE.notes[0]!, checked });
    expect(ageOf(note('not a day'), '2026-09-22')).toBeNull();
    expect(ageOf(note('2027-09-22'), '2026-09-22')).toBeNull();
    expect(ageOf(note('2026-09-23'), '2026-09-22')).toBe(0);
    expect(ageOf(note('2026-09-20'), '2026-09-22')).toBe(2);
  });
});

it('offers its questions in the search view too when no note is open', () => {
  show();
  fireEvent.click(screen.getByTestId('knowledge-tab-search'));
  expect(screen.queryByRole('button', { name: 'glaze' })).toBeNull();
  press('knowledge.closeReader');
  fireEvent.click(screen.getByRole('button', { name: 'glaze' }));
  expect(screen.getByRole('region', { name: 'What the notes say about glaze' })).toBeVisible();
});

it('calls only the sample an example', () => {
  const { unmount } = show(OWN);
  expect(screen.getByRole('list', { name: 'Notes in this vault' })).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('knowledge-tab-search'));
  fireEvent.change(screen.getByTestId('knowledge-search-input'), { target: { value: 'zzzz' } });
  expect(screen.getByTestId('knowledge-search-empty')).toHaveTextContent(/^No note in this vault/);
  expect(document.body.textContent).not.toMatch(/example/i);
  for (const named of document.querySelectorAll('[aria-label]'))
    expect(named.getAttribute('aria-label')).not.toMatch(/example/i);
  unmount();
});

it('a cleared selection closes the reader and does not open the first note again', () => {
  show();
  act(() => selectKnowledge('kiln-shelf-wash'));
  expect(screen.getByTestId('knowledge-reader')).toBeInTheDocument();
  act(() => selectKnowledge(null));
  expect(screen.queryByTestId('knowledge-reader')).toBeNull();
  expect(screen.getByTestId('knowledge-start')).toBeInTheDocument();
});

it('has every place of the map in the first view, at every size the screen has', () => {
  for (const view of [
    { width: 440, height: 300 },
    { width: 700, height: 560 },
    { width: 2100, height: 1100 },
  ])
    for (const at of [
      { x: 0, y: 0 },
      { x: WORLD.width, y: WORLD.height },
    ]) {
      const { x, y } = toScreen(fitCamera(view), view, at);
      expect(x).toBeGreaterThanOrEqual(8);
      expect(x).toBeLessThanOrEqual(view.width - 8);
      expect(y).toBeGreaterThanOrEqual(8);
      expect(y).toBeLessThanOrEqual(view.height - 8);
    }
});

describe('names on the map', () => {
  const index = indexVault(SAMPLE_VAULT);
  const model = buildModel(index, layoutVault(index), [], 365);
  const view = { width: 730, height: 500 };
  const camera = fitCamera(view);
  const texts: string[] = [];
  const context = new Proxy({} as CanvasRenderingContext2D, {
    get: (_, key) =>
      key === 'measureText'
        ? (text: string) => ({ width: text.length * 7.2 })
        : key === 'fillText'
          ? (text: string) => texts.push(text)
          : () => {},
    set: () => true,
  });
  const ink = {} as Ink;
  const ground = (covered?: { x: number; y: number; w: number; h: number }[]) =>
    drawGround(context, ink, 1, 'mono', model, camera, view, {
      quiet: false,
      topicCounts: new Map(),
      covered,
    });

  it('stay off the part that a button covers', () => {
    const button = { x: 300, y: 100, w: 200, h: 150 };
    const under = (names: ReturnType<typeof ground>) =>
      [...names.values()].filter(
        ({ box }) =>
          box.x < button.x + button.w &&
          box.x + box.w > button.x &&
          box.y < button.y + button.h &&
          box.y + box.h > button.y,
      );
    expect(under(ground()).length).toBeGreaterThan(0);
    expect(under(ground([button]))).toEqual([]);
  });

  it('stand beside the mark of the open note, also at the edge of the map', () => {
    const edge = index.orphans.reduce((a, b) =>
      model.byId.get(b.id)!.x > model.byId.get(a.id)!.x ? b : a,
    );
    const { x } = toScreen(camera, view, model.byId.get(edge.id)!);
    const written: number[] = [];
    const spy = new Proxy(context, {
      get: (target, key) =>
        key === 'fillText'
          ? (text: string, at: number) => text === (edge.short ?? edge.title) && written.push(at)
          : Reflect.get(target, key),
    });
    // Nowhere is free, so the name is forced.
    const full = new Map([
      ['all', { box: { x: 0, y: 0, w: view.width, h: view.height }, text: '', topic: false }],
    ]);
    drawFocus(spy, ink, 'mono', index, model, camera, view, full, {
      chosen: edge.id,
      hover: null,
      hits: null,
      trail: [],
      accent: '',
    });
    const wide = (edge.short ?? edge.title).length * 7.2;
    expect(written).toHaveLength(1);
    expect(written[0]! + wide < x - 8 || written[0]! > x + 8).toBe(true);
  });

  it('are written again over the lines of the open note', () => {
    const chosen = 'kiln-glaze-recipes';
    const names = ground();
    const at = (id: string) => toScreen(camera, view, model.byId.get(id)!);
    const crossed = [...names]
      .filter(([id, { box }]) => {
        const near = index.near.get(chosen)!;
        return (
          id !== chosen && !near.has(id) && [...near].some((to) => crosses(box, at(chosen), at(to)))
        );
      })
      .map(([, label]) => label.text);
    expect(crossed.length).toBeGreaterThan(0);
    texts.length = 0;
    drawFocus(context, ink, 'mono', index, model, camera, view, names, {
      chosen,
      hover: null,
      hits: null,
      trail: [],
      accent: '',
    });
    expect(texts).toEqual(expect.arrayContaining(crossed));
  });
});
