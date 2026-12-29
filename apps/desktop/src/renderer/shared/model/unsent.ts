import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

import { usePageTab } from "./page-tab";

const unsent = new Map<string, unknown>();

export function useUnsent<Value>(
  name: string,
  initial: Value,
): [Value, Dispatch<SetStateAction<Value>>] {
  const key = `${usePageTab() ?? "window"}:${name}`;
  // SAFETY: a key is only ever written by the hook that reads it, with the same type.
  const [value, setValue] = useState(() => (unsent.get(key) ?? initial) as Value);

  useEffect(() => {
    if (value === initial) unsent.delete(key);
    else unsent.set(key, value);
  }, [key, value, initial]);

  return [value, setValue];
}
