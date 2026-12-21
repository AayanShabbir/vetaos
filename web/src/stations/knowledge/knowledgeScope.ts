export type KnowledgeScopeState = 'match' | 'mismatch' | 'unknown';

/** Resolves whether the selected workspace matches the source workspace. Unknown never matches. */
export function resolveKnowledgeScope(
  selectedWorkspace: string | null | undefined,
  sourceWorkspace: string,
): KnowledgeScopeState {
  const selected = (selectedWorkspace ?? '').trim();
  if (!selected) return 'unknown';
  return selected === sourceWorkspace.trim() ? 'match' : 'mismatch';
}
