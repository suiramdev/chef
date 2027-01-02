import { type InboxItem, inboxItems, inboxTitle } from "@chef/client-runtime/inbox";
import { missionOwner } from "@chef/client-runtime/mission-owner";
import { type AgentAvatarId, type Bot, botAvatar, type Mission } from "@chef/domain";
import { useMemo } from "react";

import {
  type DesktopState,
  listedServers,
  localServerId,
  useDesktopState,
} from "../../../shared/api";

export function useInbox(): ReadonlyArray<InboxItem> {
  const { view, servers } = useDesktopState();

  return useMemo(
    () =>
      inboxItems(
        view.status === "ready" ? { id: localServerId, snapshot: view.snapshot } : null,
        listedServers(servers).flatMap(({ info, snapshot }) =>
          snapshot ? [{ id: info.id, snapshot }] : [],
        ),
      ),
    [view, servers],
  );
}

export type InboxEntry = {
  item: InboxItem;
  name: string | null;
  avatar: AgentAvatarId | null;
  title: string;
  place: string;
  mission: Mission | undefined;
  agent: Bot | undefined;
};

export function inboxEntry(
  item: InboxItem,
  { view, servers }: Pick<DesktopState, "view" | "servers">,
): InboxEntry {
  const { place } = item;
  const snapshot =
    item.serverId === localServerId
      ? view.status === "ready"
        ? view.snapshot
        : undefined
      : servers.find(({ info }) => info.id === item.serverId)?.snapshot;

  const mission =
    place.type === "mission"
      ? snapshot?.missions.find(({ id }) => id === place.missionId)
      : undefined;

  const bots = snapshot?.bots ?? [];
  const agent =
    place.type === "chat"
      ? bots.find(({ id }) => id === place.botId)
      : mission && missionOwner(mission, bots);

  const name = agent?.name ?? null;

  return {
    item,
    name,
    avatar: agent ? botAvatar(agent) : null,
    title: inboxTitle(name, item),
    place: place.type === "chat" ? "Chat" : (mission?.name ?? "Mission"),
    mission,
    agent,
  };
}
