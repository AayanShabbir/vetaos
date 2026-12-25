import type { Source } from '../../../components/deck';
import type { Pull } from '../github/githubContract';
import type { GitHubView } from '../github/useGitHub';
import { SAMPLE_EVIDENCE } from './approvalSample';
import { EXAMPLE_PATCHES } from './examplePatch';
import { findLine, readLines } from './lineMap';
import type { DiffFile } from './resultText';

export type Stance = 'agree' | 'disagree' | 'silent';

export interface Place {
  path: string;
  /** Index of the line in the file's diff. */
  line: number;
}

export interface Review {
  who: string;
  stance: Stance;
  /** The words as they were written, or null when there are none. */
  quote: string | null;
  at: Place | null;
}

export interface Caller {
  name: string;
  uses: readonly string[];
}

/** Everything the screen knows about one change. A part with no source is null, never empty. */
export interface Evidence {
  /** The change itself is an example, like the gate it belongs to. */
  sample: boolean;
  files: readonly DiffFile[];
  /** Changed lines whose text is here, of all the lines the change has. */
  drawn: number;
  reviews: readonly Review[] | null;
  /** Added lines no test runs, for each file. */
  untested: ReadonlyMap<string, ReadonlySet<number>> | null;
  callers: readonly Caller[] | null;
}

export function evidenceOf(pull: Pull, sample: boolean): Evidence {
  const files = pull.files.map((file) => ({
    ...file,
    lines: (sample && EXAMPLE_PATCHES[file.path]?.split('\n')) || null,
  }));
  const drawn = files
    .flatMap((file) => (file.lines ? readLines(file.lines) : []))
    .filter(({ kind }) => kind === 'add' || kind === 'del').length;
  const extra = sample ? SAMPLE_EVIDENCE[pull.number] : undefined;
  if (!extra) return { sample, files, drawn, reviews: null, untested: null, callers: null };
  const linesOf = (path: string) => files.find((file) => file.path === path)?.lines ?? null;
  const placeOf = (at: { path: string; text: string } | null): Place | null => {
    const line = at ? findLine(linesOf(at.path), at.text) : null;
    return at && line !== null ? { path: at.path, line } : null;
  };
  const untested = new Map(files.map((file) => [file.path, new Set<number>()]));
  for (const gap of extra.untested) {
    const start = placeOf(gap);
    if (!start) continue;
    const lines = linesOf(gap.path)!;
    for (let line = start.line, left = gap.lines; left > 0 && line < lines.length; line += 1) {
      if (!lines[line]!.startsWith('+')) continue;
      untested.get(gap.path)!.add(line);
      left -= 1;
    }
  }
  return {
    sample,
    files,
    drawn,
    reviews: extra.reviews.map((review) => ({ ...review, at: placeOf(review.at) })),
    untested,
    callers: extra.callers,
  };
}

/** How far the pull requests can be trusted. */
export function gitHubSource(github: GitHubView): Source {
  if (github.source === 'sample') {
    return { state: 'sample', asOf: null, reason: 'Example pull request with a few made-up lines of each file.' };
  }
  if ('reason' in github) return { state: 'unknown', asOf: null, reason: github.reason };
  return { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt };
}
