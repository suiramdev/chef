import { type Bot, botAvatar, type Mission } from "@chef/domain";

import { missionStatus } from "./MissionStatusIcon";
import { DeletedMissionRowView, StartedMissionRowView } from "./StartedMissionRowView";

export function StartedMissionRow({
  mission,
  owner,
  working,
}: {
  mission: Pick<Mission, "id" | "name"> | undefined;
  owner: Pick<Bot, "id" | "name" | "avatar"> | undefined;
  working: boolean;
}) {
  if (!mission) return <DeletedMissionRowView />;

  return (
    <StartedMissionRowView
      missionId={mission.id}
      name={mission.name}
      status={missionStatus(working)}
      ownerAvatar={owner && botAvatar(owner)}
      ownerLabel={owner ? `${owner.name} owns this mission` : undefined}
    />
  );
}
