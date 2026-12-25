import type { OwnerChange } from "@chef/client-runtime/thread-projection";
import { defaultAgentName } from "@chef/domain";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { Link } from "@tanstack/react-router";
import { Match } from "effect";
import { memo, type ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";

export function ownerChangeParts(change: OwnerChange): { lead: string; trail: string } {
  const who = Match.value(change.author).pipe(
    Match.discriminatorsExhaustive("type")({
      person: (person) => person.name ?? "You",
      pi: () => defaultAgentName,
      bot: (bot) => bot.name,
      chef: () => "Chef",
    }),
  );

  return change.author.type === "bot" && change.author.botId === change.to?.botId
    ? { lead: `${who} took over`, trail: change.from ? ` from ${change.from.name}` : "" }
    : { lead: `${who} handed`, trail: ` to ${change.to?.name ?? defaultAgentName}` };
}

export const OwnerChangeRow = memo(function OwnerChangeRow({
  change,
  inMission,
}: {
  change: OwnerChange;
  inMission: boolean;
}) {
  const { view } = useDesktopState();
  const mission =
    inMission || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === change.missionId);

  const name = inMission ? "this mission" : (mission?.name ?? "a deleted mission");
  const { lead, trail } = ownerChangeParts(change);
  const target: ReactNode = mission ? (
    <Link to="/missions/$missionId" params={{ missionId: mission.id }}>
      {mission.name}
    </Link>
  ) : (
    name
  );

  return (
    <Marker role="note">
      <MarkerIcon>
        <IconHandoff />
      </MarkerIcon>
      <MarkerContent className="whitespace-pre-wrap">
        {lead} {target}
        {trail}
        {change.note ? `: ${change.note}` : null}
      </MarkerContent>
    </Marker>
  );
});
