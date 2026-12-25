import { missionOwner } from "@chef/client-runtime/mission-owner";
import { missionActivityStatuses, type Bot, type Mission } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";

export type ItemMission = { mission: Mission; owner: Bot | undefined; working: boolean };

export function useItemMissions(): (
  missionIds: ReadonlyArray<string>,
) => ReadonlyArray<ItemMission> {
  const { view } = useDesktopState();

  if (view.status !== "ready") return () => [];
  const { missions, bots, activity } = view.snapshot;
  const active = missionActivityStatuses(activity);
  const byId = new Map(missions.map((mission) => [mission.id, mission]));

  return (missionIds) =>
    missionIds.flatMap((missionId) => {
      const mission = byId.get(missionId);

      return mission
        ? [{ mission, owner: missionOwner(mission, bots), working: active.has(missionId) }]
        : [];
    });
}

export function workingLabel({ owner, working }: ItemMission): string {
  if (!working) return "Completed";

  return owner ? `${owner.name} is working` : "Working";
}

export function useMissionsKey(): string {
  const { view } = useDesktopState();

  if (view.status !== "ready") return "";

  return view.snapshot.missions
    .map(
      ({ id, archivedAt, workspaces }) =>
        `${id}:${archivedAt === null}:${workspaces.map(({ branch }) => branch ?? "").join(",")}`,
    )
    .join(";");
}
