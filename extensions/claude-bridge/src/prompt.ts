import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ImageContent, Message, TextContent } from "@earendil-works/pi-ai";

type Conversation = ReadonlyArray<Exclude<Message, { role: "system" }>>;

const mediaTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

type MediaType = (typeof mediaTypes)[number];

const isMediaType = (value: string): value is MediaType =>
  mediaTypes.some((type) => type === value);

const resultLimit = 4000;

const text = (content: string | Array<TextContent | ImageContent>) =>
  Array.isArray(content)
    ? content.map((block) => (block.type === "text" ? block.text : "[image]")).join("\n")
    : content;

const clip = (value: string) =>
  value.length > resultLimit ? `${value.slice(0, resultLimit)}… [truncated]` : value;

function line(message: Conversation[number]): string {
  switch (message.role) {
    case "user":
      return `User: ${text(message.content)}`;
    case "assistant":
      return message.content
        .flatMap((block) =>
          block.type === "text"
            ? [`Assistant: ${block.text}`]
            : block.type === "toolCall"
              ? [`Assistant called ${block.name} with ${JSON.stringify(block.arguments)}`]
              : [],
        )
        .join("\n");
    case "toolResult":
      return `${message.isError ? "Error from" : "Result of"} ${message.toolName}: ${clip(text(message.content))}`;
  }
}

export function turnStart(messages: Conversation): number {
  return messages.findLastIndex((message) => message.role === "assistant") + 1;
}

export function prompt(
  messages: Conversation,
  resumed: boolean,
): string | AsyncIterable<SDKUserMessage> {
  const start = turnStart(messages);
  const tail = messages.slice(start);
  const history = resumed ? [] : messages.slice(0, start);
  const request = tail.map((message) =>
    message.role === "user" ? text(message.content) : line(message),
  );

  const body = [
    ...(history.length > 0
      ? [
          `<conversation_so_far>\n${history.map(line).filter(Boolean).join("\n\n")}\n</conversation_so_far>`,
        ]
      : []),
    ...(request.length > 0 ? request : ["Continue."]),
  ].join("\n\n");

  const images = tail.flatMap((message) =>
    message.role === "user" && Array.isArray(message.content)
      ? message.content.flatMap((block) =>
          block.type === "image" && isMediaType(block.mimeType)
            ? [
                {
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: block.mimeType, data: block.data },
                },
              ]
            : [],
        )
      : [],
  );

  if (images.length === 0) return body;

  return (async function* () {
    yield {
      type: "user",
      parent_tool_use_id: null,
      message: { role: "user", content: [{ type: "text", text: body }, ...images] },
    } satisfies SDKUserMessage;
  })();
}
