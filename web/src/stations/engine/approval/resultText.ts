/* A result's patch and report come from a model. They are only cut up and shown as text, never as markup. */

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  /** Null when there is no diff text for the file. */
  lines: string[] | null;
}

/** Characters that reorder or hide text would let a patch read differently from what it does. */
export const visible = (text: string): string =>
  text.replace(
    /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2028\u2029]|[^\P{Cc}\t\n\r]/gu,
    (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`,
  );

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/** The name in a header line. A name git has quoted stays quoted, so its escapes can be read. */
const named = (text: string) => text.replace(/\r$/, '').replace(/^("?)[ab]\//, '$1');

/**
 * Cuts a patch into the files it writes. Hunk line counts are followed, so a second file without a
 * `diff --git` line is still listed, and the name is the one on the `+++` line, which is what gets written.
 */
export function splitPatch(patch: string): DiffFile[] {
  const lines = patch.replace(/\n$/, '').split('\n');
  const files: DiffFile[] = [];
  let file: (DiffFile & { lines: string[] }) | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let hunks = false;
  lines.forEach((line, index) => {
    const git = line.startsWith('diff --git ');
    // A line that cannot be hunk content ends the hunk, whatever its header counted.
    const inHunk = !git && (oldLeft > 0 || newLeft > 0) && /^(?:[ +\\-]|\r?$)/.test(line);
    const bare = !inHunk && hunks && line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ');
    if (!file || git || bare) {
      file = { path: git ? named(line.slice(11).replace(/^.* (?="?b\/)/, '')) : 'patch', additions: 0, deletions: 0, lines: [] };
      files.push(file);
      oldLeft = newLeft = 0;
      hunks = false;
    }
    file.lines.push(line);
    // Added or removed lines past a hunk's count are still counted.
    if (inHunk || (hunks && !bare && /^[+-]/.test(line))) {
      if (line.startsWith('+')) {
        file.additions += 1;
        newLeft -= 1;
      } else if (line.startsWith('-')) {
        file.deletions += 1;
        oldLeft -= 1;
      } else if (!line.startsWith('\\')) {
        oldLeft -= 1;
        newLeft -= 1;
      }
      return;
    }
    const hunk = HUNK.exec(line);
    if (hunk) {
      oldLeft = Number(hunk[1] ?? 1);
      newLeft = Number(hunk[2] ?? 1);
      hunks = true;
    } else if (!hunks && (line.startsWith('--- ') || line.startsWith('+++ '))) {
      const name = named(line.slice(4).replace(/\t.*$/, ''));
      if (name !== '/dev/null') file.path = name;
    } else if (line.startsWith('rename to ')) {
      file.path = named(line.slice(10));
    }
  });
  return files;
}

export interface Claim {
  claim: string;
  source: string;
}

/** The claims and sources of a report in the Engine's shape. */
export function claimsOf(report: string): Claim[] | null {
  let value: unknown;
  try {
    value = JSON.parse(report);
  } catch {
    return null;
  }
  const claims = (value as { claims?: unknown } | null)?.claims;
  const isClaim = (item: unknown): item is Claim =>
    typeof (item as Claim | null)?.claim === 'string' && typeof (item as Claim).source === 'string';
  return Array.isArray(claims) && claims.length && claims.every(isClaim) ? claims : null;
}
