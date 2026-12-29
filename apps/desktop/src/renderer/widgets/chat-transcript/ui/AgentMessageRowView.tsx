import type { AgentAvatarId } from "@chef/domain";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { AgentAvatar } from "../../../shared/ui/agent-avatar";

export function AgentLinkView({
  name,
  agentId,
  avatar,
}: {
  name: string;
  agentId?: string;
  avatar?: AgentAvatarId;
}) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      {avatar && <AgentAvatar avatar={avatar} className="size-3.5 shrink-0 self-center" />}
      {agentId === undefined ? (
        name
      ) : (
        <Link to="/agents/$agentId" params={{ agentId }}>
          {name}
        </Link>
      )}
    </span>
  );
}

export function MissionLinkView({
  name,
  missionId,
  deletedLabel,
}: {
  name: string | null;
  missionId: string;
  deletedLabel: string;
}) {
  return name === null ? (
    <span>{deletedLabel}</span>
  ) : (
    <Link to="/missions/$missionId" params={{ missionId }}>
      {name}
    </Link>
  );
}

export function AgentMessageRowView({
  sender,
  verb,
  target,
  reason,
}: {
  sender: string;
  verb: "messaging" | "posting in";
  target: ReactNode;
  reason: string;
}) {
  return (
    <Marker role="status" data-slot="agent-message-stopped">
      <MarkerIcon>
        <IconWarning />
      </MarkerIcon>
      <MarkerContent>
        Chef stopped {sender} {verb} {target}: {reason}. A message from you starts fresh.
      </MarkerContent>
    </Marker>
  );
}
