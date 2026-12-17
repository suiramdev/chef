import type { Bot } from "@chef/domain";

export const noOwnerKey = "none";

export const ownerKey = (botId: string | null) => botId ?? noOwnerKey;

export function availableOwner(
  ownerBotId: string | null,
  bots: ReadonlyArray<Pick<Bot, "id">>,
): string | null {
  return bots.some((bot) => bot.id === ownerBotId) ? ownerBotId : null;
}
