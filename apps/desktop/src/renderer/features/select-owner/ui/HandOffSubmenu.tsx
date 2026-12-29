import { missionOwner } from "@chef/client-runtime/mission-owner";
import { botAvailableIn, botAvatar, type Bot, type Mission } from "@chef/domain";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { HandOffOptionView, HandOffSubmenuView, type HandOffMenuParts } from "./HandOffSubmenuView";

type HandOffMission = Pick<Mission, "id" | "name" | "projectId" | "ownerBotId">;

export function HandOffSubmenu({
  mission,
  parts,
}: {
  mission: HandOffMission;
  parts: HandOffMenuParts;
}) {
  const { view } = useDesktopState();

  return (
    <MissionsHandOffSubmenu
      missions={[mission]}
      bots={view.status === "ready" ? view.snapshot.bots : []}
      label="Hand off"
      parts={parts}
    />
  );
}

export function MissionsHandOffSubmenu({
  missions,
  bots,
  label,
  parts,
}: {
  missions: ReadonlyArray<HandOffMission>;
  bots: ReadonlyArray<Bot>;
  label: string;
  parts: HandOffMenuParts;
}) {
  const owners = new Map(
    missions.map((mission) => [mission.id, missionOwner(mission, bots)?.id ?? null]),
  );

  const [shared = null, ...others] = new Set(owners.values());
  const commonOwner = others.length === 0 ? shared : null;
  const options = bots.filter(
    (bot) =>
      bot.archivedAt === null &&
      missions.every(
        (mission) => owners.get(mission.id) === bot.id || botAvailableIn(bot, mission.projectId),
      ),
  );

  if (options.length === 0) return null;

  function handOff(botId: string) {
    for (const mission of missions) {
      if (owners.get(mission.id) === botId) continue;

      void desktop
        .request({ type: "hand-off-mission", missionId: mission.id, ownerBotId: botId })
        .catch((failure) =>
          toast.error(`Couldn't hand off ${mission.name}`, { description: userMessage(failure) }),
        );
    }
  }

  return (
    <HandOffSubmenuView label={label} value={commonOwner} onValueChange={handOff} parts={parts}>
      {options.map((option) => (
        <HandOffOptionView
          key={option.id}
          value={option.id}
          name={option.name}
          title={option.title}
          avatar={botAvatar(option)}
          RadioItem={parts.RadioItem}
        />
      ))}
    </HandOffSubmenuView>
  );
}
