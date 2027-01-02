import type { Snapshot } from "@chef/protocol";
import { createContext, useContext } from "react";

import type { ServerInfo } from "./servers";

export type DesktopView =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; snapshot: Snapshot };

export type ServerView = { readonly info: ServerInfo; readonly snapshot: Snapshot | null };

export type DesktopState = {
  view: DesktopView;
  local: { readonly view: DesktopView; readonly connectionLost: boolean };
  connectionLost: boolean;
  refresh(): Promise<void>;
  servers: ReadonlyArray<ServerView>;
  server: ServerInfo | null;
};

export const DesktopStateContext = createContext<DesktopState | null>(null);

export function useDesktopState() {
  const state = useContext(DesktopStateContext);

  if (!state) throw new Error("Desktop state is unavailable outside the application layout");
  return state;
}

export function busyMissionIds(
  snapshots: ReadonlyArray<Pick<Snapshot, "activity" | "sessions">>,
): ReadonlySet<string> {
  return new Set(
    snapshots.flatMap(({ activity, sessions }) => [
      ...activity.map((entry) => entry.missionId),
      ...sessions.flatMap((session) =>
        session.kind === "terminal" && session.status === "running" ? [session.missionId] : [],
      ),
    ]),
  );
}

export function useBusyMissionIds(): ReadonlySet<string> {
  const { view } = useDesktopState();

  return busyMissionIds(view.status === "ready" ? [view.snapshot] : []);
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
