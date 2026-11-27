import { addressedAgents, type Author, type MessageContext, type Recipient } from "@chef/domain";

import { mentionedRecipients, piRecipient } from "../../../features/select-recipient";

export function pickedRecipient(context: MessageContext | null): Recipient {
  return context?.recipients?.[0] ?? mentionedRecipients(context?.mentions ?? [])[0] ?? piRecipient;
}

// SAFETY: mirrors the daemon's addressedAgents, so the sent prompt names every agent that answers it: the picked recipients plus every @mentioned agent.
export function addressedRecipients(context: MessageContext | null): Recipient[] {
  if (!context) return [piRecipient];
  const { pi, botIds } = addressedAgents(context);

  return [
    ...(pi ? [piRecipient] : []),
    ...botIds.map((botId): Recipient => ({ type: "bot", botId })),
  ];
}

export function replyRecipient(author: Author): Recipient | null {
  if (author.type === "pi") return piRecipient;
  if (author.type === "bot") return { type: "bot", botId: author.botId };

  return null;
}
