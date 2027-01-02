import { chmod, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import { Predicate, type Schema } from "effect";

import source from "./agent.mjs" with { type: "text" };

export interface TextPart {
  readonly type: "text";
  readonly text: string;
}

export interface ThinkingPart {
  readonly type: "thinking";
  readonly thinking: string;
}

export interface ImagePart {
  readonly type: "image";
  readonly data: string;
  readonly mimeType: string;
}

export interface ToolCall {
  readonly type: "toolCall";
  readonly id: string;
  readonly name: string;
  readonly arguments: Schema.JsonObject;
}

export interface UserMessage {
  readonly role: "user";
  readonly content: ReadonlyArray<TextPart | ImagePart>;
}

export interface AssistantMessage {
  readonly role: "assistant";
  readonly content: ReadonlyArray<TextPart | ThinkingPart | ToolCall>;
  readonly stopReason: "stop" | "toolUse" | "error";
  readonly errorMessage?: string;
  readonly resetsAt?: string;
  readonly usage?: { readonly input: number; readonly output: number };
}

export interface ToolResultMessage {
  readonly role: "toolResult";
  readonly toolCallId: string;
  readonly toolName: string;
  readonly content: ReadonlyArray<TextPart>;
  readonly isError: boolean;
}

export interface SystemMessage {
  readonly role: "system";
  readonly sections: Readonly<Record<string, string>>;
  readonly toolsAdded: ModelContext["tools"];
}

export type Message = SystemMessage | UserMessage | AssistantMessage | ToolResultMessage;

export interface ModelContext {
  readonly systemPrompt: string;
  readonly messages: ReadonlyArray<Message>;
  readonly tools: ReadonlyArray<{ readonly name: string; readonly description: string }>;
}

export interface ModelOptions {
  readonly signal: AbortSignal;
  readonly reasoning: string | undefined;
  readonly sessionId: string;
  readonly apiKey: string | undefined;
}

export type ModelAnswer = (
  context: ModelContext,
  options: ModelOptions,
  state: { readonly callCount: number },
  model: { readonly id: string; readonly provider: string },
) => AssistantMessage | Promise<AssistantMessage>;

export type ModelStep = AssistantMessage | ModelAnswer;

type ModelReply =
  | { readonly models: ReadonlyArray<object> }
  | {
      readonly failure: {
        readonly message: string;
        readonly code: number;
        readonly data?: object | undefined;
      };
    }
  | (AssistantMessage & { readonly chunk: number });

let calls = 0;

export const toolCall = (
  name: string,
  args: Schema.JsonObject,
  options: { readonly id?: string } = {},
): ToolCall => ({ type: "toolCall", id: options.id ?? `call-${++calls}`, name, arguments: args });

export const text = (value: string): TextPart => ({ type: "text", text: value });

export const thinking = (value: string): ThinkingPart => ({ type: "thinking", thinking: value });

export function assistantMessage(
  content: string | ReadonlyArray<AssistantMessage["content"][number]> | ToolCall,
  options: Partial<
    Pick<AssistantMessage, "stopReason" | "errorMessage" | "resetsAt" | "usage">
  > = {},
): AssistantMessage {
  const parts = Predicate.isString(content)
    ? [text(content)]
    : Predicate.hasProperty(content, "type")
      ? [content]
      : content;

  return { role: "assistant", content: parts, stopReason: "stop", ...options };
}

export const contentText = (content: string | ReadonlyArray<object>): string =>
  Predicate.isString(content)
    ? content
    : content
        .flatMap((part) => (Predicate.hasProperty(part, "text") ? [String(part.text)] : []))
        .join("\n");

export const getSystemMessageText = (message: SystemMessage): string =>
  Object.values(message.sections).join("\n");

export interface FakeModel {
  readonly id: string;
  readonly name?: string;
  readonly reasoning?: boolean;
}

interface ModelRequest extends ModelContext {
  readonly type: "models" | "respond";
  readonly sessionId: string;
  readonly model: string;
  readonly effort?: string;
  readonly apiKey?: string;
}

const contextOf = (messages: ReadonlyArray<Message>): string =>
  messages
    .flatMap((message) => (message.role === "user" ? [contentText(message.content)] : []))
    .flatMap((prompt) => /<chef_context>\n([\s\S]*?)\n<\/chef_context>/.exec(prompt)?.[1] ?? [])
    .at(-1) ?? "";

const codeOf = (message: string): number => {
  if (/usage limit|rate.?limit|quota/i.test(message)) return -32_003;

  return /sign(?:ed)? (?:in|out)|unauthorized/i.test(message) ? -32_000 : -32_603;
};

export async function startFakeAgent(
  directory: string,
  models: ReadonlyArray<FakeModel>,
  respond: ModelAnswer,
  chunk = 100_000,
): Promise<Readonly<Record<string, string>>> {
  let callCount = 0;

  const server = createServer(async (request, response) => {
    const body: ModelRequest = JSON.parse((await buffer(request)).toString("utf8"));
    const answer = (value: ModelReply) => {
      if (!response.destroyed)
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    };

    if (body.type === "models") {
      answer({
        models: models.map(({ id, name = id, reasoning = false }) => ({
          id,
          name,
          efforts: reasoning ? ["default", "low", "medium", "high", "xhigh"] : [],
        })),
      });

      return;
    }

    const controller = new AbortController();

    response.on("close", () => {
      if (!response.writableFinished) controller.abort();
    });

    callCount += 1;

    const reply = async () => {
      const message = await respond(
        {
          ...body,
          messages: [
            {
              role: "system",
              sections: { prompt: body.systemPrompt, context: contextOf(body.messages) },
              toolsAdded: body.tools,
            },
            ...body.messages,
          ],
        },
        {
          signal: controller.signal,
          reasoning: body.effort,
          sessionId: body.sessionId,
          apiKey: body.apiKey,
        },
        { callCount },
        { id: body.model, provider: "opencode" },
      );

      answer(
        message.stopReason === "error"
          ? {
              failure: {
                message: message.errorMessage ?? "The model failed.",
                code: codeOf(message.errorMessage ?? ""),
                data: message.resetsAt ? { resetsAt: message.resetsAt } : undefined,
              },
            }
          : { ...message, chunk },
      );
    };

    await reply().catch((cause: unknown) => {
      const reason = cause instanceof Error ? cause.message : String(cause);

      answer({ failure: { message: reason, code: -32_603 } });
    });
  });

  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  server.unref();

  const address = server.address();
  const port = address === null || Predicate.isString(address) ? 0 : address.port;
  const binary = path.join(directory, "fake-agent.mjs");

  await mkdir(directory, { recursive: true });
  await writeFile(binary, String(source).replace("/usr/bin/env node", process.execPath));
  await chmod(binary, 0o755);

  return {
    CHEF_OPENCODE_PATH: binary,
    CHEF_CLAUDE_PATH: path.join(directory, "missing-claude"),
    CHEF_AGENTS: "claude,codex,opencode,antigravity",
    CHEF_CODEX_PATH: path.join(directory, "missing-codex"),
    CHEF_ANTIGRAVITY_PATH: path.join(directory, "missing-antigravity"),
    FAKE_MODEL_URL: `http://127.0.0.1:${port}/`,
  };
}
