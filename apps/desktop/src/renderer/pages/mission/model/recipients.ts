import {
  defaultAgentName,
  type Bot,
  type MentionTarget,
  type MessageAuthor,
  type MessageContext,
  type Recipient,
} from "@chef/domain";

export const piRecipient: Recipient = { type: "pi" };

export const recipientKey = (recipient: Recipient) =>
  recipient.type === "pi" ? "pi" : `bot:${recipient.botId}`;

export function sameRecipients(
  left: ReadonlyArray<Recipient>,
  right: ReadonlyArray<Recipient>,
): boolean {
  return (
    left.length === right.length &&
    left.every((recipient, index) => recipientKey(recipient) === recipientKey(right[index]!))
  );
}

function unique(recipients: ReadonlyArray<Recipient>): Recipient[] {
  const seen = new Set<string>();

  return recipients.filter((recipient) => {
    const key = recipientKey(recipient);

    if (seen.has(key)) return false;
    seen.add(key);

    return true;
  });
}

// SAFETY: the agents a set of mentions names, in the order they were written; empty when it names none.
export function mentionedRecipients(
  mentions: ReadonlyArray<{ readonly target: MentionTarget }>,
): Recipient[] {
  return unique(
    mentions.flatMap(({ target }): Recipient[] =>
      target.type === "pi"
        ? [piRecipient]
        : target.type === "bot"
          ? [{ type: "bot", botId: target.botId }]
          : [],
    ),
  );
}

// SAFETY: who a sent message was for: its recipients, else the agents it mentioned, else Pi.
export function messageRecipients(context: MessageContext | null): Recipient[] {
  if (context?.recipients?.length) return unique(context.recipients);

  const mentioned = mentionedRecipients(context?.mentions ?? []);

  return mentioned.length ? mentioned : [piRecipient];
}

// SAFETY: replying to an agent's message continues the conversation with that agent; a person's message leaves the recipients alone.
export function replyRecipients(author: MessageAuthor): Recipient[] | null {
  if (author.type === "pi") return [piRecipient];
  if (author.type === "bot") return [{ type: "bot", botId: author.botId }];

  return null;
}

// SAFETY: a bot deleted or made unavailable since it was chosen drops out; with nobody left the message goes to Pi.
export function availableRecipients(
  recipients: ReadonlyArray<Recipient>,
  bots: ReadonlyArray<Pick<Bot, "id">>,
): Recipient[] {
  const kept = recipients.filter(
    (recipient) => recipient.type === "pi" || bots.some((bot) => bot.id === recipient.botId),
  );

  return kept.length ? kept : [piRecipient];
}

export function recipientNames(
  recipients: ReadonlyArray<Recipient>,
  bots: ReadonlyArray<Pick<Bot, "id" | "name">>,
): string[] {
  return recipients.map((recipient) =>
    recipient.type === "pi"
      ? defaultAgentName
      : (bots.find((bot) => bot.id === recipient.botId)?.name ?? "a deleted agent"),
  );
}

export function nameList(names: ReadonlyArray<string>): string {
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
}
