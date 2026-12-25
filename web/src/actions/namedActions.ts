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
  /** False when it changes only this window. Anything else asks for a second Enter in the command line. */
  outside?: boolean;
}

export interface ActionDescription {
  label: string;
  blocked: string | null;
  /** Undefined when the action does not say: the command line then treats it as reaching outside. */
  outside?: boolean;
}

export type PressResult = { ok: true } | { ok: false; reason: string };

/** Two parts of a screen can give the same name. The one that came last answers; when it goes, the other is back. */
const registry = new Map<string, NamedAction[]>();
const current = (name: string) => registry.get(name)?.at(-1);

export function registerActions(actions: readonly NamedAction[]): () => void {
  for (const action of actions) registry.set(action.name, [...(registry.get(action.name) ?? []), action]);
  return () => {
    for (const action of actions) {
      const left = (registry.get(action.name) ?? []).filter((item) => item !== action);
      if (left.length) registry.set(action.name, left);
      else registry.delete(action.name);
    }
  };
}

export function listActions(): string[] {
  return [...registry.keys()].sort();
}

/** What the action would do now, without doing it. Null when it is not on this screen. */
export function describeAction(name: string, arg = ''): ActionDescription | null {
  const action = current(name);
  if (!action) return null;
  return { label: action.label(arg), blocked: action.blocked?.(arg) ?? null, outside: action.outside };
}

export function pressAction(name: string, arg = ''): PressResult {
  const action = current(name);
  if (!action) return { ok: false, reason: `"${name}" is not on this screen` };
  const reason = action.blocked?.(arg) ?? null;
  if (reason) return { ok: false, reason };
  action.run(arg);
  return { ok: true };
}
