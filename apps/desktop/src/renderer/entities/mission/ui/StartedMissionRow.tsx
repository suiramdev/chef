import { type Bot, botAvatar, type Mission } from "@chef/domain";
import { IconProgress } from "@pixilui/icons/react/progress";
import { Link } from "@tanstack/react-router";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { missionStatus, MissionStatusIcon } from "./MissionStatusIcon";

export function StartedMissionRow({
  mission,
  owner,
  working,
}: {
  mission: Pick<Mission, "id" | "name"> | undefined;
  owner: Pick<Bot, "id" | "name" | "avatar"> | undefined;
  working: boolean;
}) {
  if (!mission)
    return (
      <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
        <IconProgress aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">A mission that was deleted</span>
      </span>
    );

  const ownerLabel = owner ? `${owner.name} owns this mission` : undefined;
  const status = missionStatus(working);

  return (
    <span className="flex min-w-0 items-center gap-2.5" data-slot="started-mission">
      {owner ? (
        <AgentAvatarBadge avatar={botAvatar(owner)} label={ownerLabel} className="size-4" />
      ) : (
        <IconProgress aria-hidden="true" className="size-4 shrink-0" />
      )}
      <Link
        to="/missions/$missionId"
        params={{ missionId: mission.id }}
        title={ownerLabel}
        className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
      >
        {mission.name}
      </Link>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        <MissionStatusIcon status={status} />
        {status}
      </span>
    </span>
  );
}
