import type { Bot, Mission } from "@chef/domain";

export function missionOwner<B extends Pick<Bot, "id" | "archivedAt">>(
  mission: Pick<Mission, "ownerBotId">,
  bots: ReadonlyArray<B>,
): B | undefined {
  return mission.ownerBotId === null
    ? undefined
    : bots.find((bot) => bot.id === mission.ownerBotId && bot.archivedAt === null);
}
