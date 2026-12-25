import { rememberForgeItems } from "@chef/client-runtime/forge-item-summaries";
import type { ForgeItemAction, ForgeItemDetail, ForgeItemTarget } from "@chef/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { forgeItemsChanged } from "./use-forge-items";
import { useMissionsKey } from "./use-item-missions";

const freshFor = 60_000;
const pollEvery = 30_000;

export type ForgeItemLoad = {
  loading: boolean;
  detail?: ForgeItemDetail;
  error?: string;
};

export function useForgeItem(target: ForgeItemTarget) {
  const [load, setLoad] = useState<ForgeItemLoad>({ loading: true });
  const latest = useRef(0);
  const readAt = useRef(0);
  const missionsKey = useMissionsKey();
  const readMissions = useRef("");

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    setLoad((current) => ({ ...current, loading: true }));

    try {
      const detail = await desktop.forgeItem(target);

      if (request !== latest.current) return;
      readAt.current = Date.now();
      rememberForgeItems([{ ...detail, draft: detail.pullRequest?.state === "draft" }]);
      setLoad({ loading: false, detail });
    } catch (failure) {
      if (request !== latest.current) return;
      setLoad((current) => ({ ...current, loading: false, error: userMessage(failure) }));
    }
  }, [target]);

  const act = useCallback(
    async (action: ForgeItemAction) => {
      await desktop.actOnForgeItem(target, action);
      forgeItemsChanged();
      await refresh();
    },
    [target, refresh],
  );

  useEffect(() => {
    const revalidate = () => {
      if (Date.now() - readAt.current < freshFor && readMissions.current === missionsKey) return;
      readMissions.current = missionsKey;
      void refresh();
    };

    revalidate();
    window.addEventListener("focus", revalidate);

    return () => window.removeEventListener("focus", revalidate);
  }, [refresh, missionsKey]);

  const polling =
    load.detail?.state === "open" &&
    (load.detail.pullRequest?.checks.some((check) => check.state === "pending") ?? false);

  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(() => void refresh(), pollEvery);

    return () => window.clearInterval(timer);
  }, [polling, refresh]);

  return { load, refresh, act };
}

export type ItemAct = ReturnType<typeof useForgeItem>["act"];
