import type { Mission } from "@chef/domain";
import { router } from "expo-router";

import { toast } from "../ui/toast";
import { toastError } from "../ui/toast";
import { environments } from "./environments";
import { messageOf } from "./remote";

export type MissionTarget = { readonly key: string; readonly mission: Mission };

const attempt = async (work: () => Promise<object | null | void>): Promise<boolean> => {
  try {
    await work();

    return true;
  } catch (cause) {
    toastError(messageOf(cause));

    return false;
  }
};

const plural = (count: number) => (count === 1 ? "Mission" : `${count} missions`);

export function setArchived(
  targets: ReadonlyArray<MissionTarget>,
  archived: boolean,
): Promise<boolean> {
  return attempt(async () => {
    for (const { key, mission } of targets)
      await environments.call(
        key,
        { type: "set-mission-archived", missionId: mission.id, archived },
        "snapshot",
      );

    toast(`${plural(targets.length)} ${archived ? "archived" : "restored"}`, {
      icon: "archive",
      action: { label: "Undo", onPress: () => void setArchived(targets, !archived) },
    });
  });
}

export function setRead(targets: ReadonlyArray<MissionTarget>, read: boolean): Promise<boolean> {
  return attempt(() =>
    Promise.all(
      targets.map(({ key, mission }) =>
        environments.call(key, { type: "set-mission-read", missionId: mission.id, read }, "ack"),
      ),
    ),
  );
}

export function deleteMissions(targets: ReadonlyArray<MissionTarget>): Promise<boolean> {
  return attempt(async () => {
    for (const { key, mission } of targets)
      await environments.call(
        key,
        { type: "delete-mission", missionId: mission.id },
        "snapshot",
        60_000,
      );

    toast(`${plural(targets.length)} deleted`, { icon: "delete" });
  });
}

export function renameMission({ key, mission }: MissionTarget, name: string): Promise<boolean> {
  return attempt(() =>
    environments.call(key, { type: "rename-mission", missionId: mission.id, name }, "snapshot"),
  );
}

export function handOff(
  targets: ReadonlyArray<MissionTarget>,
  ownerBotId: string | null,
): Promise<boolean> {
  return attempt(async () => {
    for (const { key, mission } of targets)
      await environments.call(
        key,
        { type: "hand-off-mission", missionId: mission.id, ownerBotId },
        "snapshot",
      );
  });
}

export const openMission = (environmentId: string, missionId: string): void =>
  router.push({
    pathname: "/env/[environmentId]/mission/[missionId]",
    params: { environmentId, missionId },
  });
