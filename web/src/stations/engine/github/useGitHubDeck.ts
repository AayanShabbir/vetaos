import { useMemo } from 'react';
import type { Source } from '../../../components/deck';
import { fromDeckJson } from './deckJson';
import {
  fromBridge,
  mergePulls,
  unknownPart,
  type DeckData,
  type DeckDay,
  type DeckPull,
  type Part,
} from './deckModel';
import { DECK_SAMPLE, SAMPLE_PULLS } from './deckSample';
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
  const pulls: Part<DeckPull[]> = read
    ? {
        source: sourceOf(github),
        data: json?.pulls.data ? mergePulls(github.pulls, json.pulls.data) : github.pulls.map(fromBridge),
      }
    : { source: sourceOf(github), data: null };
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
  const parsed = useMemo(() => (json === undefined ? null : fromDeckJson(json)), [json]);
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
