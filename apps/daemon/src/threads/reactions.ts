import type { MessageReaction } from "@chef/domain";

import { ThreadError } from "./errors";
import { authorName, type ChatMessage } from "./prompt-assembler";

const excerptLimit = 600;

function whose(message: ChatMessage, answererBotId: string | null): string {
  const { author } = message;

  if (author.type === "person") return "my own";
  if (author.type === "chef") return "Chef's";

  return (author.type === "bot" ? author.botId : null) === answererBotId
    ? "your"
    : `${authorName(author)}'s`;
}

export function reactionPrompt(
  messages: ReadonlyArray<ChatMessage>,
  { messageId, emoji }: MessageReaction,
  answererBotId: string | null,
): string {
  const message = messages.find((item) => item.messageId === messageId && !item.context?.reaction);

  if (!message) throw new ThreadError("This message is no longer part of the conversation.");

  const text = message.text.trim();
  const excerpt = text.length > excerptLimit ? `${text.slice(0, excerptLimit).trimEnd()}…` : text;
  const quote = excerpt
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

  return `I reacted with ${emoji} to ${whose(message, answererBotId)} message:\n\n${quote}`;
}
