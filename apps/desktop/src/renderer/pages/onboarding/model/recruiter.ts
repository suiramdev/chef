import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

const recruiterSlug = "dr-eggbot";

type RecruiterLoad =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly agent: MarketplaceAgent };

function recruiterIn({ agents, hosted }: MarketplaceCatalog): RecruiterLoad {
  const agent = agents.find(({ slug }) => slug === recruiterSlug);

  if (agent) return { status: "ready", agent };
  if (hosted === "loading") return { status: "loading" };

  return {
    status: "error",
    message: "Check your internet connection. You can also create an agent yourself.",
  };
}

export function useRecruiter() {
  const { view } = useDesktopState();
  const revision = view.status === "ready" ? view.snapshot.marketplaceRevision : undefined;
  const [load, setLoad] = useState<RecruiterLoad>({ status: "loading" });
  const request = useRef(0);

  const refresh = useCallback(async (retry: boolean) => {
    const current = ++request.current;

    if (retry) setLoad({ status: "loading" });

    const next = await desktop
      .marketplace(retry)
      .then(recruiterIn, (cause: unknown): RecruiterLoad => ({
        status: "error",
        message: userMessage(cause),
      }));

    if (current === request.current) setLoad(next);
  }, []);

  useEffect(() => {
    void refresh(false);

    return () => {
      request.current++;
    };
  }, [refresh, revision]);

  return { load, retry: () => void refresh(true) };
}
