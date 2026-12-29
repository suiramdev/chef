import type { OwnerChange } from "@chef/client-runtime/thread-projection";
import { defaultAgentName } from "@chef/domain";
import { Match } from "effect";
import { memo } from "react";

import { useDesktopState } from "../../../shared/api";
import { OwnerChangeRowView } from "./OwnerChangeRowView";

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

  const { lead, trail } = ownerChangeParts(change);

  return (
    <OwnerChangeRowView
      lead={lead}
      name={inMission ? "this mission" : (mission?.name ?? "a deleted mission")}
      missionId={mission?.id}
      trail={trail}
      note={change.note}
    />
  );
});
