import { useCallback, useEffect, useRef, useState } from 'react';
import type { GitHubBridge, GitHubData, GitHubRead } from './githubContract';
import { useOld } from './freshness';
import { GITHUB_SAMPLE } from './githubSample';

export type GitHubView =
  | (GitHubData & { source: 'sample' | 'live' | 'cached'; fetchedAt: string | null; bridge: GitHubBridge | null })
  | (GitHubData & { source: 'denied' | 'unavailable'; reason: string; bridge: GitHubBridge | null });

const bridgeOf = (): GitHubBridge | null =>
  (window as unknown as { vetaosDesktop?: { github?: GitHubBridge } }).vetaosDesktop?.github ?? null;

const NONE: GitHubData = { pulls: [], commitsPerDay: [] };

/** Real GitHub through the desktop app; the marked sample only where there is no bridge at all. */
export function useGitHub(): GitHubView & { refresh: () => void } {
  const [bridge] = useState(bridgeOf);
  const [read, setRead] = useState<GitHubRead | null>(null);
  // Only the newest read may land: an older one that answers late is stale.
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const turn = ++latest.current;
    const land = (next: GitHubRead) => {
      if (turn === latest.current) setRead(next);
    };
    void bridge?.read().then(land, () => land({ state: 'unavailable', reason: 'GitHub could not be read.' }));
  }, [bridge]);
  useEffect(refresh, [refresh]);
  // It is read once and when asked. After some minutes that is a kept copy, on every screen that shows it.
  const old = useOld([read && 'fetchedAt' in read ? read.fetchedAt : null]) === '1';

  if (!bridge) return { ...GITHUB_SAMPLE, source: 'sample', fetchedAt: null, bridge, refresh };
  if (!read) return { ...NONE, source: 'unavailable', reason: 'Reading GitHub…', bridge, refresh };
  if ('reason' in read) return { ...NONE, source: read.state, reason: read.reason, bridge, refresh };
  const { state, ...data } = read;
  return { ...data, source: state === 'live' && old ? 'cached' : state, bridge, refresh };
}
