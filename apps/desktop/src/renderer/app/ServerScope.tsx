import type { ReactNode } from "react";

import { localServerId, serverOf, type ServerView, useDesktopState } from "../shared/api";
import { ServerScope } from "../shared/ui/server-scope";

export function useServerOf(id: string): ServerView | null | undefined {
  const { servers } = useDesktopState();
  const serverId = serverOf(id);

  return serverId === localServerId ? null : servers.find((server) => server.info.id === serverId);
}

export function InServer({ id, children }: { id: string; children: ReactNode }) {
  const server = useServerOf(id);

  return server ? <ServerScope server={server}>{children}</ServerScope> : children;
}

export function listedServers(servers: ReadonlyArray<ServerView>): ReadonlyArray<ServerView> {
  return servers.filter(
    (server) =>
      server.snapshot !== null &&
      (server.info.status === "connected" ||
        server.info.status === "connecting" ||
        server.info.status === "offline"),
  );
}
