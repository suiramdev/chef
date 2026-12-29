import type { ThreadEvent } from "@chef/domain";

type Limits = { readonly count: number; readonly characters: number };

const defaultLimits: Limits = { count: 12, characters: 8_000_000 };

const charactersOf = (event: ThreadEvent): number => {
  switch (event.type) {
    case "tool-activity":
      return (event.input?.length ?? 0) + (event.output?.length ?? 0);
    case "message-delta":
    case "thinking-delta":
    case "interface-delta":
      return event.text.length;
    case "interface":
      return event.program.length;
    default:
      return 0;
  }
};

export function rememberedHistories<Value>(
  eventsOf: (value: Value) => ReadonlyArray<ThreadEvent>,
  limits: Limits = defaultLimits,
) {
  const entries = new Map<string, { value: Value; characters: number }>();

  return {
    has: (key: string): boolean => entries.has(key),
    get: (key: string): Value | undefined => entries.get(key)?.value,
    delete: (key: string): boolean => entries.delete(key),
    remember(key: string, value: Value): void {
      const characters = eventsOf(value).reduce((total, event) => total + charactersOf(event), 0);

      entries.delete(key);
      entries.set(key, { value, characters });

      let held = entries.values().reduce((total, entry) => total + entry.characters, 0);

      for (const [oldest, entry] of entries) {
        if (oldest === key) break;
        if (entries.size <= limits.count && held <= limits.characters) break;
        entries.delete(oldest);
        held -= entry.characters;
      }
    },
  };
}
