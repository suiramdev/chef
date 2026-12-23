import { type ReactNode, useMemo } from "react";

import {
  desktop,
  DesktopStateContext,
  type DesktopState,
  type ServerView,
  useDesktopState,
} from "../api";

function scopedState(state: DesktopState, server: ServerView): DesktopState {
  return {
    ...state,
    view: server.snapshot ? { status: "ready", snapshot: server.snapshot } : { status: "loading" },
    connectionLost: server.info.status !== "connected",
    refresh: () => desktop.retryServer(server.info.id),
    server: server.info,
  };
}

export function ServerScope({
  server,
  children,
}: {
  server: ServerView | null;
  children: ReactNode;
}) {
  const state = useDesktopState();
  const scoped = useMemo(() => (server ? scopedState(state, server) : state), [state, server]);

  return <DesktopStateContext.Provider value={scoped}>{children}</DesktopStateContext.Provider>;
}
