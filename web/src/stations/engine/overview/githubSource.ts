import type { Source } from '../../../components/deck';
import type { GitHubView } from '../github/useGitHub';
import { SAMPLE } from './overviewStory';

/** How far a GitHub read can be trusted. */
export function githubSource(github: GitHubView): Source {
  if (github.source === 'sample') return SAMPLE;
  if ('reason' in github) return { state: 'unknown', asOf: null, reason: github.reason };
  return { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt };
}
