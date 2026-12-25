/** Times of the first and last line the log shows. Apart from the store: it changes with every scroll. */
export type SeenTime = { from: number; to: number } | null;

export function createSeen() {
  let value: SeenTime = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: SeenTime) {
      if (next?.from === value?.from && next?.to === value?.to) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Seen = ReturnType<typeof createSeen>;
