export type Plain =
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlyArray<Plain>
  | { readonly [key: string]: Plain };

type PlainRecord = { readonly [key: string]: Plain };

const isRecord = (value: Plain): value is PlainRecord =>
  value instanceof Object && Object.getPrototypeOf(value) === Object.prototype;

function reuseArray(previous: ReadonlyArray<Plain>, next: ReadonlyArray<Plain>): Plain {
  let shared: Plain[] | undefined = previous.length === next.length ? undefined : [];
  let byId: Map<Plain, Plain> | undefined;

  for (const [index, item] of next.entries()) {
    let candidate = previous[index];

    if (
      isRecord(item) &&
      item.id !== undefined &&
      !(isRecord(candidate) && candidate.id === item.id)
    ) {
      byId ??= new Map(previous.flatMap((entry) => (isRecord(entry) ? [[entry.id, entry]] : [])));
      candidate = byId.get(item.id);
    }

    const reused = reuseEqual(candidate, item);

    if (!shared && reused !== previous[index]) shared = previous.slice(0, index);
    shared?.push(reused);
  }

  return shared ?? previous;
}

function reuseRecord(previous: PlainRecord, next: PlainRecord): Plain {
  const keys = Object.keys(next);
  let shared: { [key: string]: Plain } | undefined =
    Object.keys(previous).length === keys.length ? undefined : {};

  for (const [index, key] of keys.entries()) {
    const reused = reuseEqual(previous[key], next[key]);

    if (!shared && !(Object.hasOwn(previous, key) && reused === previous[key])) {
      shared = {};

      for (const earlier of keys.slice(0, index)) shared[earlier] = previous[earlier];
    }

    if (shared) shared[key] = reused;
  }

  return shared ?? previous;
}

export function reuseEqual<T extends Plain>(previous: Plain, next: T): T {
  if (previous === next) return next;

  const reused =
    Array.isArray(previous) && Array.isArray(next)
      ? reuseArray(previous, next)
      : isRecord(previous) && isRecord(next)
        ? reuseRecord(previous, next)
        : next;

  // SAFETY: the result is structurally equal to `next`; only identities equal to `previous` are swapped in, so it has `next`'s type.
  return reused as T;
}
