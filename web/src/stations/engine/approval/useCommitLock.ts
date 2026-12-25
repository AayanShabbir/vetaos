import { useState } from 'react';

/**
 * Remembers the commit that was on screen when the decision was opened. When another one takes its
 * place, or it can no longer be read, `changed` says so until the owner takes the new one.
 */
export function useCommitLock(commit: string | null) {
  const [seen, setSeen] = useState(commit);
  // The commit may arrive after the first draw. That first one is the one that was opened.
  if (seen === null && commit !== null) setSeen(commit);
  const opened = seen ?? commit;
  return {
    seen: opened,
    changed: opened !== null && opened !== commit,
    take: () => setSeen(commit),
  };
}
