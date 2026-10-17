import type { ForgeItems } from "@chef/domain";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

const freshFor = 60_000;

export type ForgeItemsLoad = {
  loading: boolean;
  forgeItems?: ForgeItems;
  loadedAt?: number;
  error?: string;
};

export function useForgeItems() {
  const [load, setLoad] = useState<ForgeItemsLoad>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const forced = useRef(false);
  const loadedAt = load.loadedAt;

  useEffect(() => {
    if (!forced.current && loadedAt !== undefined && Date.now() - loadedAt < freshFor) return;
    forced.current = false;

    const request = ++latest.current;
    setLoad((previous) => ({ ...previous, loading: true }));
    desktop.forgeItems().then(
      (forgeItems) => {
        if (request === latest.current)
          setLoad({ loading: false, forgeItems, loadedAt: Date.now() });
      },
      (failure) => {
        if (request === latest.current)
          setLoad((previous) => ({ ...previous, loading: false, error: userMessage(failure) }));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return {
    load,
    refresh() {
      forced.current = true;
      setAttempt((value) => value + 1);
    },
  };
}
