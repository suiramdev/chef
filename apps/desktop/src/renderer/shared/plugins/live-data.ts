import type { Mission } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import type { ChefApp, Mission as PluginMission } from "@usechef/plugin-sdk/app";
import { type PluginData, pluginData, pluginMission } from "@usechef/plugin-sdk/stable";
import { useContext, useMemo } from "react";

import { desktop, DesktopStateContext, localServerId, serverOf, useDesktopState } from "../api";

function useSnapshot() {
  const view = useContext(DesktopStateContext)?.view;

  return view?.status === "ready" ? view.snapshot : null;
}

function useServerSnapshots() {
  const state = useContext(DesktopStateContext);
  const local = state?.local.view;
  const servers = state?.servers;

  return useMemo(
    () => [
      ...(local?.status === "ready" ? [{ serverId: localServerId, snapshot: local.snapshot }] : []),
      ...(servers ?? []).flatMap(({ info, snapshot }) =>
        snapshot ? [{ serverId: info.id, snapshot }] : [],
      ),
    ],
    [local, servers],
  );
}

function useSnapshots() {
  const found = useServerSnapshots();

  return useMemo(() => found.map(({ snapshot }) => snapshot), [found]);
}

const known = new WeakMap<Snapshot, PluginData>();

function dataOf(serverId: string, snapshot: Snapshot): PluginData {
  const data = known.get(snapshot) ?? pluginData(serverId, snapshot);

  known.set(snapshot, data);

  return data;
}

function useData<Part extends keyof PluginData>(part: Part) {
  const found = useServerSnapshots();

  return useMemo(
    () =>
      found.flatMap(
        ({ serverId, snapshot }): ReadonlyArray<PluginData[Part][number]> =>
          dataOf(serverId, snapshot)[part],
      ),
    [found, part],
  );
}

function useServers() {
  const state = useContext(DesktopStateContext);
  const local = state?.local.view;
  const lost = state?.local.connectionLost;
  const servers = state?.servers;

  return useMemo(
    () => [
      {
        id: localServerId,
        name: local?.status === "ready" ? local.snapshot.machine.name : "This computer",
        connected: local?.status === "ready" && !lost,
      },
      ...(servers ?? []).map(({ info }) => ({
        id: info.id,
        name: info.name,
        connected: info.status === "connected",
      })),
    ],
    [local, lost, servers],
  );
}

const nothingActive = { activity: [], threads: [] };

const missionsById = new WeakMap<PluginData, ReadonlyMap<string, PluginMission>>();

function listedMissions(serverId: string, snapshot: Snapshot): ReadonlyMap<string, PluginMission> {
  const data = dataOf(serverId, snapshot);
  const missions = missionsById.get(data) ?? new Map(data.missions.map((item) => [item.id, item]));

  missionsById.set(data, missions);

  return missions;
}

export function usePluginMission(mission: Mission): PluginMission {
  const { view, server } = useDesktopState();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const shownServerId = server?.id ?? localServerId;

  return useMemo(() => {
    const serverId = serverOf(mission.id);
    const listed =
      snapshot && serverId === shownServerId
        ? listedMissions(serverId, snapshot).get(mission.id)
        : undefined;

    return listed ?? pluginMission(serverId, mission, snapshot ?? nothingActive);
  }, [mission, snapshot, shownServerId]);
}

export const liveData = {
  useMissions: () => useData("missions"),
  useProjects: () => useData("projects"),
  useAgents: () => useData("agents"),
  useServers,
  useSnapshot,
  useSnapshots,
  request: (command) => desktop.command(command),
} satisfies Partial<ChefApp>;
