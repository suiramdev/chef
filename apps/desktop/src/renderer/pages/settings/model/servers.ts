import { useEffect, useState } from "react";

import { desktop, type ServerInfo, userMessage } from "../../../shared/api";

export type ServersLoad =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly servers: ReadonlyArray<ServerInfo> };

export function useServers(): ServersLoad {
  const [load, setLoad] = useState<ServersLoad>({ status: "loading" });

  useEffect(() => {
    let active = true;
    const unsubscribe = desktop.onServersChange((servers) => {
      if (active) setLoad({ status: "ready", servers });
    });

    void desktop.servers().then(
      (servers) => {
        if (active) setLoad({ status: "ready", servers });
      },
      (cause: unknown) => {
        if (active) setLoad({ status: "failed", message: userMessage(cause) });
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return load;
}

export function serverTone(server: ServerInfo): "online" | "offline" | "warning" {
  if (server.status === "connected") return server.outdated ? "warning" : "online";

  return server.status === "incompatible" || server.status === "refused" ? "warning" : "offline";
}

export function serverFailed(server: ServerInfo): boolean {
  return (
    server.status === "offline" || server.status === "incompatible" || server.status === "refused"
  );
}

export function versionLabel(server: ServerInfo): string | null {
  if (server.daemonVersion === null) return null;

  return server.protocolVersion === null
    ? `Chef daemon ${server.daemonVersion}`
    : `Chef daemon ${server.daemonVersion}, protocol ${server.protocolVersion}`;
}
