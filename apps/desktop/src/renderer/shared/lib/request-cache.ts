type Entry<A> = { readAt: number | null; value: Promise<A> };

// SAFETY: a read still in flight is joined and one that succeeded within maxAge is reused; a failed read is dropped so the next call asks again.
export function requestCache<A>() {
  const entries = new Map<string, Entry<A>>();

  return {
    fresh(key: string, maxAge: number): boolean {
      const readAt = entries.get(key)?.readAt;

      return readAt !== undefined && readAt !== null && Date.now() - readAt < maxAge;
    },
    read(key: string, maxAge: number, load: () => Promise<A>): Promise<A> {
      const current = entries.get(key);

      if (current && (current.readAt === null || this.fresh(key, maxAge))) return current.value;

      const entry: Entry<A> = { readAt: null, value: load() };

      entries.set(key, entry);
      entry.value.then(
        () => {
          entry.readAt = Date.now();
        },
        () => {
          if (entries.get(key) === entry) entries.delete(key);
        },
      );

      return entry.value;
    },
    keys: () => entries.keys(),
    delete: (key: string) => entries.delete(key),
    clear: () => entries.clear(),
  };
}
