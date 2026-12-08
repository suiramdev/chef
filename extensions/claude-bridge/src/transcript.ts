import { randomUUID } from "node:crypto";

import type { SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

import { claudeToolName } from "./mcp";
import type { AnthropicBlock, AnthropicMessage } from "./request";

const claudeCodeVersion = "2.1.332";

const ToolUse = z.looseObject({ type: z.literal("tool_use"), name: z.string() });

const isToolResult = (block: AnthropicBlock) => block.type === "tool_result";

function renamed(block: AnthropicBlock): AnthropicBlock {
  const call = ToolUse.safeParse(block);

  return call.success ? { ...call.data, name: claudeToolName(call.data.name) } : block;
}

interface Part {
  readonly role: AnthropicMessage["role"];
  readonly content: ReadonlyArray<AnthropicBlock>;
}

function claudeBlocks(message: AnthropicMessage): ReadonlyArray<AnthropicBlock> {
  const blocks = Array.isArray(message.content)
    ? message.content
    : [{ type: "text", text: message.content }];

  return message.role === "assistant" ? blocks.map(renamed) : blocks;
}

function userParts(
  blocks: ReadonlyArray<AnthropicBlock>,
): ReadonlyArray<ReadonlyArray<AnthropicBlock>> {
  const results = blocks.filter(isToolResult);
  const rest = blocks.filter((block) => !isToolResult(block));

  return [results, rest].filter((part) => part.length > 0);
}

export function transcript(
  sessionId: string,
  cwd: string,
  model: string,
  messages: ReadonlyArray<AnthropicMessage>,
): SessionStoreEntry[] {
  const parts = messages.flatMap((message): ReadonlyArray<Part> =>
    message.role === "user"
      ? userParts(claudeBlocks(message)).map((content) => ({ role: message.role, content }))
      : [{ role: message.role, content: claudeBlocks(message) }],
  );

  const start = Date.now() - parts.length * 1000;
  let parentUuid: string | null = null;

  return parts.map((part, index): SessionStoreEntry => {
    const uuid = randomUUID();
    const base = {
      uuid,
      parentUuid,
      sessionId,
      timestamp: new Date(start + index * 1000).toISOString(),
      isSidechain: false,
      cwd,
      userType: "external",
      version: claudeCodeVersion,
      gitBranch: "HEAD",
      entrypoint: "sdk-ts",
    };

    parentUuid = uuid;

    if (part.role === "user")
      return { type: "user", ...base, message: { role: "user", content: part.content } };

    const id = uuid.replaceAll("-", "");

    return {
      type: "assistant",
      ...base,
      requestId: `req_${id}`,
      message: {
        id: `msg_${id}`,
        type: "message",
        role: "assistant",
        model,
        content: part.content,
        stop_reason: part.content.some((block) => block.type === "tool_use")
          ? "tool_use"
          : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    };
  });
}

export function transcriptStore(
  sessionId: string,
  entries: ReadonlyArray<SessionStoreEntry>,
): SessionStore {
  return {
    append: async () => undefined,
    load: async (key) => (key.sessionId === sessionId ? [...entries] : null),
  };
}
