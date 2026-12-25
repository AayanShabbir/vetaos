// Example data for sample pull request #41 only: reviews, lines without a test, and callers.
// Nothing here is read from anywhere, so every panel that draws it says SAMPLE.

/** A place in an example patch, named by the text of its line, so the patch can move. */
export interface SamplePlace {
  path: string;
  text: string;
}

export interface SampleReview {
  who: string;
  stance: 'agree' | 'disagree' | 'silent';
  quote: string | null;
  at: SamplePlace | null;
}

export interface SampleEvidence {
  reviews: readonly SampleReview[];
  /** Added lines no test runs: the first line, and how many added lines from there. */
  untested: ReadonlyArray<SamplePlace & { lines: number }>;
  /** Files outside the change that import a changed file. */
  callers: ReadonlyArray<{ name: string; uses: readonly string[] }>;
}

export const SAMPLE_EVIDENCE: Readonly<Record<number, SampleEvidence>> = {
  41: {
    reviews: [
      {
        who: 'Hermes',
        stance: 'disagree',
        quote: 'The query now names four columns. A caller that reads task.budget gets an error.',
        at: { path: 'engine/pg.py', text: 'SELECT task_id, title, depends_on' },
      },
      {
        who: 'Codex',
        stance: 'agree',
        quote: 'A cycle now stops with the names of its tasks. The old order hid it.',
        at: { path: 'engine/sort.py', text: 'raise CycleError(sorted(waiting))' },
      },
      { who: 'DeepSeek', stance: 'silent', quote: null, at: null },
    ],
    untested: [
      { path: 'engine/dispatch.py', text: 'except CycleError as error:', lines: 3 },
      { path: 'engine/sort.py', text: 'True while a dependency is not finished', lines: 2 },
      { path: 'engine/pg.py', text: 'return [Task(**row) for row in rows]', lines: 1 },
    ],
    callers: [
      { name: 'engine/api.py', uses: ['engine/dispatch.py'] },
      { name: 'engine/preview.py', uses: ['engine/sort.py'] },
      { name: 'engine/usage.py', uses: ['engine/pg.py'] },
      { name: 'runner/loop.py', uses: ['engine/dispatch.py', 'engine/pg.py'] },
    ],
  },
};
