import { rememberForgeItems } from "@chef/client-runtime/forge-item-summaries";
import type { ForgeItems, ForgeItemScope } from "@chef/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { useMissionsKey } from "./use-item-missions";

const freshFor = 60_000;

export type ForgeItemsLoad = {
  loading: boolean;
  forgeItems?: ForgeItems;
  loadedAt?: number;
  error?: string;
};

const pending: ForgeItemsLoad = { loading: true };

let changedAt = 0;

export function forgeItemsChanged(): void {
  changedAt = Date.now();
}

export function useForgeItems({ involving, state }: ForgeItemScope) {
  const key = `${involving}:${state}`;
  const [loads, setLoads] = useState<Partial<Record<string, ForgeItemsLoad>>>({});
  const requests = useRef(new Map<string, number>());
  const loadedAt = useRef(new Map<string, number>());
  const missionsKey = useMissionsKey();
  const readMissions = useRef(new Map<string, string>());

  const refresh = useCallback(() => {
    const request = (requests.current.get(key) ?? 0) + 1;
    const latest = () => requests.current.get(key) === request;
    const update = (change: (current: ForgeItemsLoad) => ForgeItemsLoad) =>
      setLoads((current) => ({ ...current, [key]: change(current[key] ?? pending) }));

    requests.current.set(key, request);
    update((current) => ({ ...current, loading: true }));
    desktop.forgeItems({ involving, state }).then(
      (forgeItems) => {
        if (!latest()) return;
        const now = Date.now();

        loadedAt.current.set(key, now);
        rememberForgeItems(forgeItems.items);
        update(() => ({ loading: false, forgeItems, loadedAt: now }));
      },
      (failure) => {
        if (latest())
          update((current) => ({ ...current, loading: false, error: userMessage(failure) }));
      },
    );
  }, [key, involving, state]);

  useEffect(() => {
    const read = loadedAt.current.get(key);

    if (
      read !== undefined &&
      read > changedAt &&
      Date.now() - read < freshFor &&
      readMissions.current.get(key) === missionsKey
    )
      return;

    readMissions.current.set(key, missionsKey);
    refresh();
  }, [key, refresh, missionsKey]);

  return { load: loads[key] ?? pending, refresh };
}
