import type { ChefApp } from "@chef/plugin-sdk/app";
import { useContext, useMemo } from "react";

import { desktop, DesktopStateContext } from "../api";

function useSnapshot() {
  const view = useContext(DesktopStateContext)?.view;

  return view?.status === "ready" ? view.snapshot : null;
}

function useSnapshots() {
  const state = useContext(DesktopStateContext);
  const local = state?.view.status === "ready" ? state.view.snapshot : null;
  const servers = state?.servers;

  return useMemo(
    () =>
      [local, ...(servers ?? []).map(({ snapshot }) => snapshot)].filter((item) => item !== null),
    [local, servers],
  );
}

export const liveData = {
  useSnapshot,
  useSnapshots,
  request: (command) => desktop.command(command),
} satisfies Pick<ChefApp, "useSnapshot" | "useSnapshots" | "request">;
