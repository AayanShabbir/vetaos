import { useMemo } from 'react';
import type { Source } from '../../../components/deck';
import { fromDeckJson } from './deckJson';
import {
  fromBridge,
  mergePulls,
  shownPulls,
  unknownPart,
  type DeckData,
  type DeckDay,
  type DeckPull,
  type Part,
} from './deckModel';
import { DECK_SAMPLE, SAMPLE_PULLS } from './deckSample';
import { aged, useOld } from './freshness';
import { useGitHub, type GitHubView } from './useGitHub';

const DAY = 86_400_000;
const NOT_SENT = 'the desktop app does not send this yet';

/** What the desktop app says about its own reading, in the words of the panels. */
export function sourceOf(github: GitHubView): Source {
  if (github.source === 'sample') return { state: 'sample', asOf: null };
  if (github.source === 'live') return { state: 'live', asOf: github.fetchedAt };
  if (github.source === 'cached')
    return { state: 'stale', asOf: github.fetchedAt, reason: 'a kept copy: GitHub was not read again' };
  return { state: 'unknown', asOf: null, reason: 'reason' in github ? github.reason : 'GitHub could not be read' };
}

/** The desktop app sends the last days only. The days before are not in the list, so nothing is said about them. */
export function daysFromBridge(perDay: readonly number[], fetchedAt: string | null): DeckDay[] | null {
  const last = Date.parse(fetchedAt ?? '');
  if (!perDay.length || Number.isNaN(last)) return null;
  return perDay.map((total, i) => ({
    date: new Date(last - (perDay.length - 1 - i) * DAY).toISOString().slice(0, 10),
    total,
    person: null,
    agent: null,
  }));
}

function bridgeYear(github: GitHubView): DeckData['year'] {
  const source = sourceOf(github);
  const days = 'fetchedAt' in github ? daysFromBridge(github.commitsPerDay, github.fetchedAt) : null;
  if (!days) return unknownPart(source.reason ?? NOT_SENT);
  const reason = `the desktop app sends the last ${days.length} days only`;
  return { source: { ...source, reason: source.reason ? `${source.reason}; ${reason}` : reason }, data: { days, byRepo: [] } };
}

const SAMPLE = fromDeckJson(DECK_SAMPLE);

/** The older of two readings. A time that is not known counts as the oldest. */
const older = (a: Source, b: Source) => ((Date.parse(b.asOf ?? '') || 0) < (Date.parse(a.asOf ?? '') || 0) ? b : a);

/**
 * The desktop app's pull requests with what the deck knows more. One panel has one truth, so rows that only
 * an older deck has make the whole panel as old as the older of the two, and a sample is never mixed into a reading.
 */
function joinPulls(github: GitHubView, deck: DeckData['pulls'] | undefined): Part<DeckPull[]> {
  const source = sourceOf(github);
  if (!deck?.data || deck.source.state === 'sample') return { source, data: github.pulls.map(fromBridge) };
  const old = deck.source.state === 'stale';
  // An age that was counted then is wrong now, so an old deck adds who wrote it and nothing that moves.
  const data = mergePulls(github.pulls, deck.data).map((pull) => (old && pull.own ? { ...pull, ageDays: null } : pull));
  // The screen shows one repository at a time, so each has its own list of what is shown.
  const kept = old && [...new Set(data.map((pull) => pull.repo))].some((repo) => shownPulls(data.filter((pull) => pull.repo === repo)).list.some((pull) => pull.own === null));
  // What an old deck did not find is not a live "none".
  if (!kept) return { source, data, repos: old ? undefined : deck.repos };
  const oldest = source.state === 'stale' ? older(source, deck.source) : deck.source;
  return { source: { state: 'stale', asOf: oldest.asOf, reason: 'some of these are from a kept copy of the deck' }, data, repos: deck.repos };
}

const PARTS = ['pulls', 'issues', 'actions', 'year', 'unreleased', 'rate'] as const;

/**
 * One view of GitHub for the screen. Pull requests come from the desktop app, since only those can be
 * acted on. The rest comes from the deck JSON when there is one. Without a desktop app and without JSON it
 * is the marked sample.
 */
export function deckView(github: GitHubView, json: DeckData | null): DeckData {
  if (github.source === 'sample') {
    return json ?? { ...SAMPLE, pulls: { source: sourceOf(github), data: mergePulls(SAMPLE_PULLS, SAMPLE.pulls.data ?? []) } };
  }
  const read = github.source === 'live' || github.source === 'cached';
  const pulls: Part<DeckPull[]> = read ? joinPulls(github, json?.pulls) : { source: sourceOf(github), data: null };
  const none = unknownPart(NOT_SENT);
  return {
    generatedAt: json?.generatedAt ?? null,
    pulls,
    issues: json?.issues ?? none,
    actions: json?.actions ?? none,
    year: json?.year.data ? json.year : bridgeYear(github),
    unreleased: json?.unreleased ?? none,
    rate: json?.rate ?? none,
  };
}

/** `json` is what `veta-github deck` printed, once something passes it on. Undefined until then. */
export function useGitHubDeck(json?: unknown) {
  const github = useGitHub();
  const printed = useMemo(() => (json === undefined ? null : fromDeckJson(json)), [json]);
  // The deck is printed once, so what it calls live gets old on the screen.
  const old = useOld(PARTS.map((name) => printed?.[name].source.asOf ?? null));
  const parsed = useMemo(() => {
    if (!printed) return null;
    const now = <T,>(part: Part<T>, name: (typeof PARTS)[number]): Part<T> => ({ ...part, source: aged(part.source, old[PARTS.indexOf(name)] === '1') });
    return {
      ...printed,
      pulls: now(printed.pulls, 'pulls'),
      issues: now(printed.issues, 'issues'),
      actions: now(printed.actions, 'actions'),
      year: now(printed.year, 'year'),
      unreleased: now(printed.unreleased, 'unreleased'),
      rate: now(printed.rate, 'rate'),
    };
  }, [printed, old]);
  const { source, pulls, commitsPerDay, bridge, refresh } = github;
  const fetchedAt = 'fetchedAt' in github ? github.fetchedAt : null;
  const reason = 'reason' in github ? github.reason : '';
  const view = useMemo(
    () =>
      deckView(
        source === 'denied' || source === 'unavailable'
          ? { source, reason, pulls, commitsPerDay, bridge }
          : { source, fetchedAt, pulls, commitsPerDay, bridge },
        parsed,
      ),
    [source, reason, fetchedAt, pulls, commitsPerDay, bridge, parsed],
  );
  return { view, bridge, refresh, sample: source === 'sample' && !parsed };
}
