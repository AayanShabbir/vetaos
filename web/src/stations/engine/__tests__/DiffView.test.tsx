import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiffView, ReportView } from '../approval/DiffView';
import { claimsOf, splitPatch, visible } from '../approval/resultText';

const PATCH = `diff --git a/src/a.txt b/src/a.txt
--- a/src/a.txt
+++ b/src/a.txt
@@ -1,2 +1,2 @@
--- a line that starts with dashes
+<img src=x onerror=alert(1)>
 same
--- a/src/hidden.sh
+++ b/src/hidden.sh
@@ -0,0 +1 @@
+rm -rf /
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
-gone
`;

describe('diff view', () => {
  afterEach(cleanup);

  it('lists every file the patch writes, with its counts', () => {
    expect(splitPatch(PATCH).map((f) => [f.path, f.additions, f.deletions])).toEqual([
      ['src/a.txt', 1, 1],
      ['src/hidden.sh', 1, 0],
      ['old.txt', 0, 1],
    ]);
  });

  it('names a file rightly in an odd patch and counts what a hunk left out', () => {
    const crlf = 'diff --git a/old.txt b/old.txt\r\n--- a/old.txt\r\n+++ /dev/null\r\n@@ -1 +0,0 @@\r\n-gone\r\n';
    expect(splitPatch(crlf).map((f) => [f.path, f.deletions])).toEqual([['old.txt', 1]]);
    expect(splitPatch('diff --git "a/caf\\303.bin" "b/caf\\303.bin"\n')[0]?.path).toBe('"caf\\303.bin"');
    const short = '--- a/good.py\n+++ b/good.py\n@@ -1 +1 @@\n x\n+++ b/other.py\n';
    expect(splitPatch(short).map((f) => [f.path, f.additions])).toEqual([['good.py', 1]]);
  });

  it('keeps the whole report beside its claims', () => {
    render(<ReportView report={'{"claims":[{"claim":"Safe","source":"s","notes":"not safe"}]}'} />);
    expect(screen.getByLabelText('Claims and sources')).toHaveTextContent('Safe');
    expect(screen.getByLabelText('Report text')).toHaveTextContent('not safe');
  });

  it('opens the first file, switches on a click and shows markup as text', () => {
    const { container } = render(<DiffView label="Files changed" files={splitPatch(PATCH)} />);
    expect(screen.getByLabelText('Diff of src/a.txt')).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /src\/hidden\.sh/ }));
    expect(screen.getByLabelText('Diff of src/hidden.sh')).toHaveTextContent('+rm -rf /');
  });

  it('cuts a long diff until asked for all of it', () => {
    const lines = Array.from({ length: 900 }, (_, i) => `+line ${i}`);
    render(<DiffView label="Files changed" files={[{ path: 'big', additions: 900, deletions: 0, lines }]} />);
    expect(screen.getByLabelText('Diff of big')).not.toHaveTextContent('line 899');
    fireEvent.click(screen.getByTestId('diff-show-all'));
    expect(screen.getByLabelText('Diff of big')).toHaveTextContent('line 899');
  });

  it('makes characters that reorder text visible', () => {
    expect(visible('a\u202Eb')).toBe('a⟨U+202E⟩b');
    expect(visible('a\u00AD\u{E0041}\tb\r\n')).toBe('a⟨U+00AD⟩⟨U+E0041⟩\tb\r\n');
  });

  it('shows a report it cannot read as claims just as it came', () => {
    expect(claimsOf('plain words')).toBeNull();
    expect(claimsOf('{"claims":[{"claim":"x"}]}')).toBeNull();
    render(<ReportView report="plain <b>words</b>" />);
    expect(screen.getByLabelText('Report text')).toHaveTextContent('plain <b>words</b>');
  });
});
