import { WORLD, type Place } from '../knowledgeAnchor';
import { buildModel, fitCamera, nodeAt, nodeTowards, toScreen, toWorld } from '../mapDraw';
import { findContours, keepPlaces, layoutVault, readPlaces } from '../mapLayout';
import { laneNames } from '../parts/Timeline';
import { ESTUARY_VAULT, SAMPLE_VAULT } from '../sampleVault';
import {
  ageBins,
  ageOf,
  applyChanges,
  ask,
  findStale,
  indexVault,
  suggestLink,
  wordsOf,
  type Vault,
} from '../vault';

const index = indexVault(SAMPLE_VAULT);
const places = layoutVault(index);

const small: Vault = {
  ...ESTUARY_VAULT,
  id: 'small',
  today: '2026-12-01',
  start: 'a',
  notes: [
    {
      id: 'a',
      title: 'Reed beds',
      topic: 'Water',
      kind: 'note',
      origin: 'Trilium',
      checked: '2026-11-30',
      sections: [{ heading: 'Entry', text: 'Reeds slow the water. They like mud.' }],
      links: ['b', 'b', 'a', 'gone'],
    },
    {
      id: 'b',
      title: 'Mud',
      topic: 'Water',
      kind: 'decision',
      origin: 'Savant',
      checked: '2024-12-01',
      decided: '2026-01-02',
      sections: [{ heading: 'Entry', text: 'Mud holds.' }],
      links: ['a'],
    },
    {
      id: 'c',
      title: 'Old reed cutter',
      topic: null,
      kind: 'note',
      origin: 'Trilium',
      checked: null,
      sections: [{ heading: 'Entry', text: 'No date.' }],
      links: [],
    },
  ],
};

describe('Knowledge model', () => {
  it('counts a link once, in both directions, and skips links to nothing and to itself', () => {
    const { linkCount, near, orphans, incoming } = indexVault(small);
    expect(linkCount).toBe(1);
    expect([...near.get('b')!]).toEqual(['a']);
    expect(incoming.get('a')).toEqual(['b']);
    expect(orphans.map(({ id }) => id)).toEqual(['c']);
  });

  it('never guesses an age: a note without a check date is neither fresh nor stale', () => {
    const it = indexVault(small);
    expect(ageOf(small.notes[2]!, small.today)).toBeNull();
    expect(findStale(it, 30).map(({ id }) => id)).toEqual(['b']);
    const { bins, undated } = ageBins(it, 30, 24);
    expect(undated).toBe(1);
    expect(bins.reduce((sum, count) => sum + count, 0)).toBe(2);
    expect(bins[23]).toBe(1);
  });

  it('answers with sentences that stand in the notes, and says nothing when no note has the words', () => {
    expect(wordsOf('What do I know about the reeds?')).toEqual(['reeds']);
    const answer = ask(indexVault(small), 'what do I know about reed', 365);
    expect(answer.hits.map(({ id }) => id)).toEqual(['a', 'c']);
    for (const { note, text } of answer.quotes) {
      expect(note.sections.map((part) => part.text).join(' ')).toContain(text);
    }
    expect(ask(indexVault(small), 'zeppelin', 365)).toMatchObject({
      hits: [],
      quotes: [],
      newest: null,
      stale: 0,
    });
    expect(ask(indexVault(small), '  ', 365).hits).toEqual([]);
  });

  it('suggests a linked note that shares a word, or nothing', () => {
    const it = indexVault(small);
    expect(suggestLink(it, small.notes[2]!)?.id).toBe('a');
    expect(suggestLink(index, index.byId.get('loose-20')!)).toBeNull();
  });

  it('applies a change to one note and leaves the given vault as it was', () => {
    const next = applyChanges(small, [
      { kind: 'check', note: 'b', on: '2026-12-01' },
      { kind: 'link', note: 'c', to: 'a' },
    ]);
    expect(next.notes[1]!.checked).toBe('2026-12-01');
    expect(next.notes[2]!.links).toEqual(['a']);
    expect(next.notes[0]).toBe(small.notes[0]);
    expect(small.notes[2]!.links).toEqual([]);
  });
});

describe('Knowledge sample', () => {
  it('has 2,000 made-up notes with unique ids, marked as a sample', () => {
    expect(SAMPLE_VAULT.source.state).toBe('sample');
    expect(new Set(SAMPLE_VAULT.notes.map(({ id }) => id)).size).toBe(2000);
    expect(index.orphans).toHaveLength(37);
    expect(index.decisions).toHaveLength(16);
    for (const note of index.decisions)
      if (note.replacedBy) expect(index.byId.has(note.replacedBy)).toBe(true);
    for (const note of SAMPLE_VAULT.notes)
      for (const id of note.links) expect(index.byId.has(id)).toBe(true);
  });
});

describe('Knowledge map', () => {
  const gapOf = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);

  it('puts every note on the map, at the same place each time', () => {
    expect(places.size).toBe(2000);
    for (const { x, y } of places.values()) {
      expect(x).toBeGreaterThan(-40);
      expect(x).toBeLessThan(WORLD.width + 40);
      expect(y).toBeGreaterThan(-40);
      expect(y).toBeLessThan(WORLD.height + 40);
    }
    expect([...layoutVault(indexVault({ ...SAMPLE_VAULT }))]).toEqual([...places]);
  });

  it('keeps the old places when a note is added, also after a reload', () => {
    localStorage.clear();
    keepPlaces('t', places);
    const kept = readPlaces('t');
    expect([...kept]).toEqual([...places]);
    const added = {
      ...SAMPLE_VAULT.notes[40]!,
      id: 'new-note',
      links: ['kiln-glaze-recipes'],
      topic: 'Kiln',
    };
    const next = layoutVault(
      indexVault({ ...SAMPLE_VAULT, notes: [...SAMPLE_VAULT.notes, added] }),
      kept,
    );
    for (const [id, at] of places) expect(next.get(id)).toEqual(at);
    expect(gapOf(next.get('new-note')!, places.get('kiln-glaze-recipes')!)).toBeLessThan(160);
  });

  it('reads a broken store as an empty one', () => {
    localStorage.setItem('veta.knowledge.map.v1.t', '{"not":"rows"}');
    expect(readPlaces('t').size).toBe(0);
    localStorage.setItem('veta.knowledge.map.v1.t', '[["a",1,2],["b","x",3],7]');
    expect([...readPlaces('t')]).toEqual([['a', { x: 1, y: 2 }]]);
    localStorage.setItem('veta.knowledge.map.v1.t', 'nonsense');
    expect(readPlaces('t').size).toBe(0);
  });

  it('draws closed contours, and a higher level never covers more ground', () => {
    const cluster = Array.from({ length: 60 }, (_, i) => ({
      x: 400 + (i % 8) * 9,
      y: 400 + Math.floor(i / 8) * 9,
    }));
    const contours = findContours(cluster, [0.5, 5, 500]);
    const area = (loop: Place[]) =>
      Math.abs(
        loop.reduce(
          (sum, a, i) =>
            sum + a.x * loop[(i + 1) % loop.length]!.y - loop[(i + 1) % loop.length]!.x * a.y,
          0,
        ) / 2,
      );
    expect(contours[0]!.loops).toHaveLength(1);
    expect(area(contours[0]!.loops[0]!)).toBeGreaterThan(area(contours[1]!.loops[0]!));
    expect(contours[2]!.loops).toEqual([]);
  });

  it('finds the note under a point and the next one in a direction', () => {
    const model = buildModel(index, places, [], 365);
    const view = { width: 900, height: 600 };
    const camera = { ...fitCamera(view), scale: 3, ...places.get('kiln-glaze-recipes')! };
    expect(nodeAt(model, camera, view, { x: 450, y: 300 })).toBe('kiln-glaze-recipes');
    const at = toScreen(camera, view, { x: 10, y: 20 });
    expect(toWorld(camera, view, at).x).toBeCloseTo(10);
    const right = nodeTowards(index, model, 'kiln-glaze-recipes', 1, 0);
    expect(places.get(right)!.x).toBeGreaterThan(places.get('kiln-glaze-recipes')!.x);
    expect(nodeTowards(index, model, 'no-such-note', 1, 0)).toBe('no-such-note');
  });

  it('gives a name on the timeline a free lane, or only a mark', () => {
    const lanes = laneNames(
      Array.from({ length: 6 }, (_, i) => ({ x: 10 + i, wide: 200 })),
      600,
    );
    expect(lanes.filter(Boolean)).toHaveLength(3);
    expect(new Set(lanes.filter(Boolean).map((spot) => spot!.lane)).size).toBe(3);
    expect(laneNames([{ x: 590, wide: 100 }], 600)[0]).toEqual({ lane: 0, left: true });
  });
});
