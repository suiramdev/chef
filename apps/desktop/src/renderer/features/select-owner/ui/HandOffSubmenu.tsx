import { IconArrowShareRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareRight";
import { botAvailableIn, type Bot, type Mission } from "@chef/domain";
import type { ComponentType, ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { missionOwner } from "../model/owner";
import { OwnerIcon } from "./OwnerIcon";

export type HandOffMenuParts = {
  Sub: ComponentType<{ children?: ReactNode }>;
  SubTrigger: ComponentType<{ children?: ReactNode }>;
  SubContent: ComponentType<{ className?: string; children?: ReactNode }>;
  RadioGroup: ComponentType<{
    value?: unknown;
    onValueChange?: (value: string) => void;
    children?: ReactNode;
  }>;
  RadioItem: ComponentType<{ value: string; closeOnClick?: boolean; children?: ReactNode }>;
};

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
  parts: { Sub, SubTrigger, SubContent, RadioGroup, RadioItem },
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
    <Sub>
      <SubTrigger>
        <IconArrowShareRight aria-hidden="true" />
        {label}
      </SubTrigger>
      <SubContent className="w-60">
        <RadioGroup value={commonOwner} onValueChange={handOff}>
          {options.map((option) => (
            <RadioItem key={option.id} value={option.id} closeOnClick>
              <OwnerIcon owner={option} className="size-6" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{option.name}</span>
                <span className="truncate text-xs text-muted-foreground">{option.title}</span>
              </span>
            </RadioItem>
          ))}
        </RadioGroup>
      </SubContent>
    </Sub>
  );
}
