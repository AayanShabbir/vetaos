/**
 * Every button is a named action. A person presses it through ActionButton; later Veta presses the
 * same one through pressAction, so both pass the same check.
 */
export interface NamedAction<Arg = string> {
  /** Stable name, for example "map.stopRun". */
  name: string;
  /** What it will do, in plain words, for this argument. */
  label: (arg: Arg) => string;
  /** Why it cannot run now, or null when it can. */
  blocked?: (arg: Arg) => string | null;
  run: (arg: Arg) => void;
}

export type PressResult = { ok: true } | { ok: false; reason: string };

const registry = new Map<string, NamedAction>();

export function registerActions(actions: readonly NamedAction[]): () => void {
  for (const action of actions) registry.set(action.name, action);
  return () => {
    for (const action of actions) {
      if (registry.get(action.name) === action) registry.delete(action.name);
    }
  };
}

export function listActions(): string[] {
  return [...registry.keys()].sort();
}

export function pressAction(name: string, arg = ''): PressResult {
  const action = registry.get(name);
  if (!action) return { ok: false, reason: `"${name}" is not on this screen` };
  const reason = action.blocked?.(arg) ?? null;
  if (reason) return { ok: false, reason };
  action.run(arg);
  return { ok: true };
}
