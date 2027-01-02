import type { AgentAvatarId } from "@chef/domain";
import { IconProgress } from "@pixilui/icons/react/progress";
import { Link } from "@tanstack/react-router";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { MissionStatusIcon, type MissionStatus } from "./MissionStatusIcon";

export function StartedMissionRowView({
  missionId,
  name,
  status,
  ownerAvatar,
  ownerLabel,
}: {
  missionId: string;
  name: string;
  status: MissionStatus;
  ownerAvatar?: AgentAvatarId;
  ownerLabel?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5" data-slot="started-mission">
      {ownerAvatar ? (
        <AgentAvatarBadge avatar={ownerAvatar} label={ownerLabel} className="size-4" />
      ) : (
        <IconProgress aria-hidden="true" className="size-4 shrink-0" />
      )}
      <Link
        to="/missions/$missionId"
        params={{ missionId }}
        title={ownerLabel}
        className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
      >
        {name}
      </Link>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
        <MissionStatusIcon status={status} />
        {status}
      </span>
    </span>
  );
}

export function DeletedMissionRowView() {
  return (
    <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
      <IconProgress aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">A mission that was deleted</span>
    </span>
  );
}
