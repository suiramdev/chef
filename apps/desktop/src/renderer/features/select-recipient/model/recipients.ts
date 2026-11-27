import { defaultAgentName, type Bot, type MentionTarget, type Recipient } from "@chef/domain";
import { useState } from "react";

export const piRecipient: Recipient = { type: "pi" };

export const recipientKey = (recipient: Recipient) =>
  recipient.type === "pi" ? "pi" : `bot:${recipient.botId}`;

export function uniqueRecipients(recipients: ReadonlyArray<Recipient>): Recipient[] {
  const seen = new Set<string>();

  return recipients.filter((recipient) => {
    const key = recipientKey(recipient);

    if (seen.has(key)) return false;
    seen.add(key);

    return true;
  });
}

export function mentionedRecipients(
  mentions: ReadonlyArray<{ readonly target: MentionTarget }>,
): Recipient[] {
  return uniqueRecipients(
    mentions.flatMap(({ target }): Recipient[] =>
      target.type === "pi"
        ? [piRecipient]
        : target.type === "bot"
          ? [{ type: "bot", botId: target.botId }]
          : [],
    ),
  );
}

// SAFETY: a recipient whose agent was deleted or isn't available here falls back to the default agent, so the picker never addresses an agent that can't answer.
export function availableRecipient(
  recipient: Recipient,
  bots: ReadonlyArray<Pick<Bot, "id">>,
): Recipient {
  return recipient.type === "pi" || bots.some((bot) => bot.id === recipient.botId)
    ? recipient
    : piRecipient;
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

export function newlyMentioned(
  previous: ReadonlyArray<Recipient>,
  next: ReadonlyArray<Recipient>,
): Recipient | undefined {
  const known = new Set(previous.map(recipientKey));

  return next.findLast((recipient) => !known.has(recipientKey(recipient)));
}

// SAFETY: the picker holds one agent, so @mentioning an agent in the prompt moves it to that agent while removing a mention keeps the current pick; the prompt's mentions still address every agent they name.
export function useMentionedRecipient(
  mentions: ReadonlyArray<{ readonly target: MentionTarget }>,
  choose: (recipient: Recipient) => void,
) {
  const mentioned = mentionedRecipients(mentions);
  const key = mentioned.map(recipientKey).join(",");
  const [followed, setFollowed] = useState({ key, mentioned });

  if (followed.key !== key) {
    setFollowed({ key, mentioned });
    const latest = newlyMentioned(followed.mentioned, mentioned);

    if (latest) choose(latest);
  }
}
