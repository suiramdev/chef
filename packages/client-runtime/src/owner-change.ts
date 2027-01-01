import type { Author } from "@chef/domain";
import { Match } from "effect";

import { agentLine } from "./agent-line";
import type { OwnerChange } from "./thread-projection";

const nameOf = (author: Author): string | null =>
  Match.value(author).pipe(
    Match.discriminatorsExhaustive("type")({
      person: (person) => person.name ?? "You",
      assistant: () => null,
      bot: (bot) => bot.name,
      chef: () => "Chef",
    }),
  );

export function ownerChangeParts({
  author,
  from,
  to,
}: Pick<OwnerChange, "author" | "from" | "to">): { lead: string; trail: string } {
  const lead = (verb: string) => agentLine(nameOf(author), verb);
  const fromOwner = from ? ` from ${from.name}` : "";
  const bot = author.type === "bot" ? author.botId : null;

  if (to === null)
    return bot !== null && bot === from?.botId
      ? { lead: lead("handed back"), trail: "" }
      : { lead: lead("took back"), trail: fromOwner };

  return bot === to.botId
    ? { lead: lead("took over"), trail: fromOwner }
    : { lead: lead("handed"), trail: ` to ${to.name}` };
}
