// Shared test helpers for the rpc suite.

/**
 * Drain one microtask cycle. Lets `queueMicrotask`-deferred work in
 * MemoryTransport propagate before the test asserts.
 */
export function tick(): Promise<void> {
  return new Promise<void>((resolve) => { queueMicrotask(() => resolve()); });
}

/** A `localStorage` of its own, for a settings store. */
export function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}
