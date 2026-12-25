import type { Source } from '../../components/deck';

/** Where a note is kept. Both are read through the hub; this screen never talks to them itself. */
export type Origin = 'Trilium' | 'Savant';
export type NoteKind = 'note' | 'project' | 'decision';

export interface NoteSection {
  heading: string;
  text: string;
}

export interface Note {
  id: string;
  title: string;
  /** A shorter name for the map. */
  short?: string;
  /** Null for a loose note that is filed nowhere. */
  topic: string | null;
  kind: NoteKind;
  origin: Origin;
  /** The day somebody last read it and found it right. Null when that was not recorded. */
  checked: string | null;
  sections: readonly NoteSection[];
  links: readonly string[];
  /** Decisions only: the day it was taken, and the decision that took its place. */
  decided?: string;
  replacedBy?: string;
}

export interface Vault {
  id: string;
  name: string;
  source: Source;
  /** The day the ages count to. A sample has a fixed day, so its picture never changes. */
  today: string;
  notes: readonly Note[];
  /** The note the outline and the first view start from. */
  start: string;
  opensAtStart?: boolean;
  /** Questions to try. */
  tries: readonly string[];
}

/** One change to one note. It is shown and confirmed before anything happens. */
export type Change =
  { kind: 'check'; note: string; on: string } | { kind: 'link'; note: string; to: string };

export interface VaultIndex {
  vault: Vault;
  byId: ReadonlyMap<string, Note>;
  /** Links in both directions, without doubles. */
  near: ReadonlyMap<string, ReadonlySet<string>>;
  incoming: ReadonlyMap<string, readonly string[]>;
  topics: readonly { name: string; notes: readonly Note[] }[];
  linkCount: number;
  /** Notes with no date of a check that can be counted from. They are neither fresh nor stale. */
  undated: number;
  orphans: readonly Note[];
  decisions: readonly Note[];
}

const DAY = 86_400_000;

export const nameOf = (note: Note) => note.short ?? note.title;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

/** Days since the last check. Null when there is no date, or one that cannot be right. */
export function ageOf(note: Note, today: string): number | null {
  const age = note.checked === null ? NaN : daysBetween(note.checked, today);
  // One day ahead is another time zone. More than that is a wrong date, not a fresh check.
  return age >= -1 ? Math.max(0, age) : null;
}

/** A note without a date is not stale and not fresh: count it with `VaultIndex.undated`. */
export function isStale(note: Note, today: string, limit: number): boolean {
  const age = ageOf(note, today);
  return age !== null && age > limit;
}

export function indexVault(vault: Vault): VaultIndex {
  const byId = new Map(vault.notes.map((note) => [note.id, note]));
  const near = new Map<string, Set<string>>(vault.notes.map((note) => [note.id, new Set()]));
  const incoming = new Map<string, string[]>();
  const topics = new Map<string, Note[]>();
  let ends = 0;
  for (const note of vault.notes) {
    if (note.topic) topics.set(note.topic, [...(topics.get(note.topic) ?? []), note]);
    for (const to of new Set(note.links)) {
      if (to === note.id || !byId.has(to)) continue;
      near.get(note.id)!.add(to);
      near.get(to)!.add(note.id);
      incoming.set(to, [...(incoming.get(to) ?? []), note.id]);
    }
  }
  for (const set of near.values()) ends += set.size;
  return {
    vault,
    byId,
    near,
    incoming,
    topics: [...topics]
      .map(([name, notes]) => ({ name, notes }))
      .sort((a, b) => b.notes.length - a.notes.length || a.name.localeCompare(b.name)),
    linkCount: ends / 2,
    undated: vault.notes.filter((note) => ageOf(note, vault.today) === null).length,
    orphans: vault.notes.filter((note) => near.get(note.id)!.size === 0),
    decisions: vault.notes
      .filter((note) => note.decided)
      .sort((a, b) => a.decided!.localeCompare(b.decided!)),
  };
}

export function applyChanges(vault: Vault, changes: readonly Change[]): Vault {
  if (!changes.length) return vault;
  return {
    ...vault,
    notes: vault.notes.map((note) =>
      changes
        .filter((change) => change.note === note.id)
        .reduce<Note>(
          (now, change) =>
            change.kind === 'check'
              ? // The hub may have read a later check since. A date that cannot be right is no check.
                {
                  ...now,
                  checked:
                    ageOf(now, vault.today) !== null && now.checked! > change.on
                      ? now.checked
                      : change.on,
                }
              : change.to === now.id || now.links.includes(change.to)
                ? now
                : { ...now, links: [...now.links, change.to] },
          note,
        ),
    ),
  };
}

/**
 * The notes that others lean on come first, then the single entries, each group with the oldest check on
 * top. A note without a date is not guessed at.
 */
export function findStale(index: VaultIndex, limit: number): Note[] {
  const { vault, near } = index;
  return vault.notes
    .filter((note) => isStale(note, vault.today, limit))
    .sort(
      (a, b) =>
        Number(near.get(b.id)!.size > 5) - Number(near.get(a.id)!.size > 5) ||
        a.checked!.localeCompare(b.checked!),
    );
}

/** How many notes were last checked in each step of `step` days before today, the newest first. */
export function ageBins(index: VaultIndex, step: number, count: number) {
  const bins = Array.from({ length: count }, () => 0);
  let undated = 0;
  for (const note of index.vault.notes) {
    const age = ageOf(note, index.vault.today);
    if (age === null) undated += 1;
    else bins[Math.min(count - 1, Math.max(0, Math.floor(age / step)))]! += 1;
  }
  return { bins, undated };
}

// ---- "What do I know about X" ----

const SMALL_WORDS = new Set(
  'a about and are did do does for have how i in is it know me my of on or our tell the to was we what when where which who why with'.split(
    ' ',
  ),
);

export function wordsOf(question: string): string[] {
  const all = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const telling = all.filter((word) => !SMALL_WORDS.has(word));
  return [...new Set(telling.length ? telling : all)];
}

export interface Quote {
  note: Note;
  text: string;
}

export interface Answer {
  words: readonly string[];
  hits: readonly Note[];
  /** Sentences as they stand in the notes. Nothing is written by a model. */
  quotes: readonly Quote[];
  topics: readonly string[];
  stale: number;
  undated: number;
  newest: string | null;
}

const sentences = (text: string) => text.match(/[^.!?]+[.!?]*/g)?.map((part) => part.trim()) ?? [];

/** The sentence with the most of the words. When the title has them all, the note opens with the best one. */
function quoteFrom(note: Note, words: readonly string[]): string | null {
  const title = note.title.toLowerCase();
  if (words.every((word) => title.includes(word)))
    return sentences(note.sections[0]?.text ?? '')[0] ?? null;
  let best: { text: string; found: number } | null = null;
  for (const section of note.sections) {
    for (const text of sentences(section.text)) {
      const low = text.toLowerCase();
      const found = words.filter((word) => low.includes(word)).length;
      if (found && (!best || found > best.found)) best = { text, found };
    }
  }
  return best?.text ?? null;
}

/** A plain word search over titles, topics and text, with the strongest notes first. */
export function ask(index: VaultIndex, question: string, limit: number): Answer {
  const words = wordsOf(question);
  const scored: { note: Note; score: number }[] = [];
  if (words.length) {
    for (const note of index.vault.notes) {
      const title = `${note.title} ${note.short ?? ''}`.toLowerCase();
      const topic = (note.topic ?? '').toLowerCase();
      let text: string | null = null;
      let score = 0;
      for (const word of words) {
        if (title.includes(word)) score += 6;
        else if (topic.includes(word)) score += 3;
        else {
          text ??= note.sections
            .map((part) => `${part.heading} ${part.text}`)
            .join(' ')
            .toLowerCase();
          if (!text.includes(word)) {
            score = 0;
            break;
          }
          score += 1;
        }
      }
      if (score)
        scored.push({ note, score: score * (1 + Math.log1p(index.near.get(note.id)!.size)) });
    }
    scored.sort((a, b) => b.score - a.score || a.note.title.localeCompare(b.note.title));
  }
  return answerFrom(
    index,
    words,
    scored.map((entry) => entry.note),
    limit,
    (note) => quoteFrom(note, words),
  );
}

/** What the vault says about one open note: the note itself and the notes it is linked with. */
export function askAbout(index: VaultIndex, id: string, limit: number): Answer {
  const size = (note: Note) => index.near.get(note.id)!.size;
  const beside = [...index.near.get(id)!]
    .map((other) => index.byId.get(other)!)
    .sort((a, b) => size(b) - size(a) || a.title.localeCompare(b.title));
  const hits = [index.byId.get(id)!, ...beside];
  return answerFrom(
    index,
    [],
    hits,
    limit,
    (note) => sentences(note.sections[0]?.text ?? '')[0] ?? null,
  );
}

function answerFrom(
  index: VaultIndex,
  words: readonly string[],
  hits: readonly Note[],
  limit: number,
  quote: (note: Note) => string | null,
): Answer {
  // Notes that others lean on are quoted before single log entries.
  const leaned = (note: Note) => index.near.get(note.id)!.size > 2;
  const [first, ...rest] = hits;
  const order = words.length ? hits : rest;
  const quotes: Quote[] = [];
  for (const note of [
    ...(words.length || !first ? [] : [first]),
    ...order.filter(leaned),
    ...order.filter((note) => !leaned(note)),
  ]) {
    if (quotes.length === 4) break;
    const text = quote(note);
    if (text && !quotes.some((other) => other.text === text)) quotes.push({ note, text });
  }
  const { today } = index.vault;
  return {
    words,
    hits,
    quotes,
    topics: [...new Set(hits.flatMap((note) => (note.topic ? [note.topic] : [])))],
    stale: hits.filter((note) => isStale(note, today, limit)).length,
    undated: hits.filter((note) => ageOf(note, today) === null).length,
    newest: hits.reduce<string | null>(
      (last, note) =>
        ageOf(note, today) !== null && (!last || note.checked! > last) ? note.checked : last,
      null,
    ),
  };
}

/** For a note without links: the linked note that shares the most words with it. */
export function suggestLink(index: VaultIndex, note: Note): Note | null {
  const words = wordsOf([note.title, ...note.sections.map((part) => part.text)].join(' ')).filter(
    (word) => word.length > 3,
  );
  let best: { note: Note; score: number } | null = null;
  for (const other of index.vault.notes) {
    const size = index.near.get(other.id)!.size;
    if (other.id === note.id || size === 0) continue;
    const title = other.title.toLowerCase();
    const found = words.filter((word) => title.includes(word)).length;
    if (!found) continue;
    const score = found * 100 + Math.min(size, 99);
    if (!best || score > best.score) best = { note: other, score };
  }
  return best?.note ?? null;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
