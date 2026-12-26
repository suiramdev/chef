import { protocolVersion } from "@chef/protocol";
import { useEffect, useState } from "react";

import { desktop, localServerId, type ServerInfo, userMessage } from "../../../shared/api";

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

export function serverTone(server: ServerInfo): "online" | "offline" | "warning" | "blocked" {
  if (server.status === "connected") return server.outdated ? "warning" : "online";

  return server.status === "incompatible" || server.status === "refused" ? "blocked" : "offline";
}

function newerThanApp(server: ServerInfo): boolean {
  return server.protocolVersion !== null && server.protocolVersion > protocolVersion;
}

export function serverDetail(server: ServerInfo): ReadonlyArray<string | null> {
  switch (server.status) {
    case "connected":
      return [
        server.address ? (URL.parse(server.address)?.host ?? server.address) : null,
        server.outdated ? "Older than this app, some features may be missing" : null,
      ];
    case "offline":
      return ["Chef connects again when it's back"];
    case "refused":
      return [server.detail];
    case "incompatible":
      if (server.id === localServerId) return [server.detail];

      return [
        newerThanApp(server)
          ? "It runs a newer version than this app"
          : "It runs an older version. Update Chef on the server",
      ];
    case "off":
      return ["Still paired"];
    case "connecting":
      return [];
  }
}

export type ServerFix = "retry" | "pair" | "update" | "turn-on";

export function serverFix(server: ServerInfo): ServerFix | null {
  if (server.id === localServerId)
    return server.status === "offline" || server.status === "incompatible" ? "retry" : null;

  switch (server.status) {
    case "offline":
      return "retry";
    case "refused":
      return "pair";
    case "incompatible":
      return newerThanApp(server) ? "update" : "retry";
    case "off":
      return "turn-on";
    case "connected":
    case "connecting":
      return null;
  }
}
