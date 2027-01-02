import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { Schema } from "effect";

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

export interface PiToolCall {
  name: string;
  arguments: { readonly [key: string]: Json };
  id?: string;
  // SAFETY: streams the arguments' JSON in this many pieces, as real providers do, instead of one chunk.
  streamed?: {
    readonly pieces: number;
    readonly delayMs: number;
    // SAFETY: waits for release(name) once this many pieces are sent, holding the call mid-stream.
    readonly hold?: { readonly after: number; readonly name: string };
  };
}

export type PiChunk =
  | string
  | { readonly reasoning: string }
  | { readonly tool: PiToolCall }
  | { readonly hold: string }
  | { readonly delayMs: number };

export interface PiUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

export type PiUnretriedStatus = 400 | 401 | 403 | 404 | 409 | 422;

export type PiStreamEnd = "finish" | "hangUntilAborted" | { readonly failTurnAfterPartial: string };

export interface PiReply {
  readonly text?: string;
  readonly reasoning?: string;
  readonly chunks?: readonly PiChunk[];
  readonly toolCall?: PiToolCall;
  readonly toolCalls?: readonly PiToolCall[];
  readonly usage?: PiUsage;
  readonly end?: PiStreamEnd;
}

export interface PiHttpFailure {
  readonly httpFailure: {
    readonly status: number;
    readonly body: string;
    readonly headers?: Readonly<Record<string, string>>;
  };
}

export type PiTurn = PiReply | PiHttpFailure;

export interface PiShownFailure {
  readonly turn: PiTurn;
  readonly shown: string;
}

export type PiRequestKind =
  | "conversation"
  | "child"
  | "title"
  | "commit-message"
  | "draft"
  | "rephrase"
  | "suggestion"
  | "compaction";

export type PiGenerationKind = Extract<
  PiRequestKind,
  "title" | "commit-message" | "draft" | "rephrase" | "suggestion" | "compaction"
>;

const ContentPart = Schema.Struct({
  type: Schema.String,
  text: Schema.optional(Schema.String),
  image_url: Schema.optional(Schema.Struct({ url: Schema.String })),
});

const ChatMessage = Schema.Struct({
  role: Schema.String,
  content: Schema.optional(Schema.NullOr(Schema.Union([Schema.String, Schema.Array(ContentPart)]))),
  tool_call_id: Schema.optional(Schema.String),
  tool_calls: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        function: Schema.Struct({ name: Schema.String, arguments: Schema.String }),
      }),
    ),
  ),
});

const DecisionsRequest = Schema.fromJsonString(
  Schema.Struct({
    questions: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        type: Schema.String,
        choices: Schema.optional(Schema.Array(Schema.Struct({ value: Schema.String }))),
      }),
    ),
  }),
);

const ChatRequest = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.String,
    messages: Schema.Array(ChatMessage),
    tools: Schema.optional(
      Schema.Array(Schema.Struct({ function: Schema.Struct({ name: Schema.String }) })),
    ),
    reasoning_effort: Schema.optional(Schema.String),
  }),
);

export type PiChatMessage = typeof ChatMessage.Type;

export interface PiModelRequest {
  readonly model: string;
  readonly messages: readonly PiChatMessage[];
  readonly tools: readonly string[];
  readonly authorization: string | null;
  readonly kind: PiRequestKind;
  readonly reasoningEffort: string | null;
  status: number;
  aborted: boolean;
}

export type PiMatch = string | RegExp | ((request: PiModelRequest) => boolean);

export type PiScript = (request: PiModelRequest, step: number) => PiTurn | undefined;

export interface PiScriptHandle {
  readonly requests: readonly PiModelRequest[];
}

export interface PiModelCost {
  readonly input: number;
  readonly output: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

export interface PiModelDefinition {
  readonly id: string;
  readonly name: string;
  readonly reasoning?: boolean;
  readonly input?: readonly ("text" | "image")[];
  readonly cost?: PiModelCost;
  readonly contextWindow?: number;
}

export interface PiModelsJson {
  provider: string;
  name?: string;
  apiKey?: string;
  classifier?: boolean;
  models: readonly PiModelDefinition[];
}

export interface PiModelServer {
  port: number;
  baseUrl: string;
  requests: readonly PiModelRequest[];
  conversationRequests(): PiModelRequest[];
  script(match: PiMatch, script: PiScript): PiScriptHandle;
  generate(kind: PiGenerationKind, answer: (request: PiModelRequest) => PiTurn): void;
  enqueue(...turns: PiTurn[]): void;
  pending(): number;
  release(name: string): void;
  waiting(name: string): Promise<void>;
  writeModelsJson(dataDirectory: string, config: PiModelsJson): Promise<void>;
  decide(choose: (choices: readonly string[]) => string): void;
  close(): Promise<void>;
}

export interface PiModelServerOptions {
  requireApiKey?: string;
  respond?: (request: PiModelRequest, step: number) => PiTurn;
  headers?: Readonly<Record<string, string>>;
}

interface ToolCallDelta {
  index: number;
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface Delta {
  role?: "assistant";
  content?: string;
  reasoning_content?: string;
  tool_calls?: ToolCallDelta[];
}

interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  prompt_tokens_details: { cached_tokens: number; cache_write_tokens: number };
}

interface Chunk {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: { index: number; delta: Delta; finish_reason: "stop" | "tool_calls" | null }[];
  usage?: Usage;
}

const titleMarkers = ["CHEF_TITLE_REQUEST", "You name software conversations"];
const compactionMarker = "You are a context summarization assistant";
const resultTool = "submit_result";
const defaultUsage: PiUsage = { input: 11, output: 7 };

export function messageText(message: PiChatMessage | undefined): string {
  const content = message?.content;

  if (content === undefined || content === null) return "";

  if (Schema.is(Schema.String)(content)) return content;

  return content.map((part) => part.text ?? "").join("");
}

export function systemText(request: PiModelRequest): string {
  return request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");
}

export function firstUserText(request: PiModelRequest): string {
  return messageText(request.messages.find((message) => message.role === "user"));
}

export function lastUserText(request: PiModelRequest): string {
  return messageText(request.messages.findLast((message) => message.role === "user"));
}

const lastUserIndex = (request: PiModelRequest) =>
  request.messages.findLastIndex((message) => message.role === "user");

export function stepOf(request: PiModelRequest): number {
  return request.messages
    .slice(lastUserIndex(request) + 1)
    .filter((message) => message.role === "assistant").length;
}

export function isResumed(request: PiModelRequest): boolean {
  const last = lastUserIndex(request);

  return request.messages.some(
    (message, index) => index < last && (message.role === "user" || message.role === "assistant"),
  );
}

export function toolResults(request: PiModelRequest): string[] {
  const after = request.messages.slice(lastUserIndex(request) + 1);
  const lastAssistant = after.findLastIndex((message) => message.role === "assistant");

  return after
    .slice(lastAssistant + 1)
    .filter((message) => message.role === "tool")
    .map(messageText);
}

export function lastToolResult(request: PiModelRequest): string | undefined {
  return toolResults(request).at(-1);
}

export function images(request: PiModelRequest): string[] {
  const content = request.messages.findLast((message) => message.role === "user")?.content;

  if (content === undefined || content === null || Schema.is(Schema.String)(content)) return [];

  return content.flatMap((part) => (part.image_url ? [part.image_url.url] : []));
}

export function tagged(request: PiModelRequest, tag: string): string {
  const text = firstUserText(request);
  const start = text.indexOf(`\n<${tag}>\n`);
  const end = text.indexOf(`\n</${tag}>`, start);

  return start === -1 || end === -1 ? "" : text.slice(start + tag.length + 4, end);
}

export function steps(...turns: readonly PiTurn[]): PiScript {
  return (_request, step) => turns[step];
}

export function submit(result: { readonly [key: string]: Json }, reply: PiReply = {}): PiReply {
  return { ...reply, toolCall: { name: resultTool, arguments: result } };
}

export function failBeforeStream(
  rawError: string,
  status: PiUnretriedStatus = 400,
): PiShownFailure {
  return {
    turn: { httpFailure: { status, body: rawError } },
    shown: `${status} ${rawError}`,
  };
}

export function failAfterPartial(partial: readonly PiChunk[], rawError: string): PiShownFailure {
  return {
    turn: { chunks: partial, end: { failTurnAfterPartial: rawError } },
    shown: rawError,
  };
}

export const echo = (request: PiModelRequest): PiTurn =>
  request.messages.at(-1)?.role === "tool"
    ? { text: "Tool finished." }
    : { text: `Echo: ${lastUserText(request)}` };

function requestKind(messages: readonly PiChatMessage[]): PiRequestKind {
  const first = messageText(messages.find((message) => message.role === "user"));

  if (messages.some((message) => messageText(message).startsWith(compactionMarker)))
    return "compaction";

  if (
    messages.some((message) => titleMarkers.some((marker) => messageText(message).includes(marker)))
  )
    return "title";

  if (first.includes("\n<conversation>\n")) return "suggestion";

  if (first.includes("\n<changes>\n")) return "commit-message";

  if (first.includes("\n<draft>\n")) return "draft";

  if (first.includes("\n<prompt>\n")) return "rephrase";

  if (first.includes("\nDelegated mission:\n")) return "child";

  return "conversation";
}

const generationDefaults: Record<PiGenerationKind, (request: PiModelRequest) => PiTurn> = {
  title: () => submit({ title: "Pi conversation", type: "feat", branch: "pi-conversation" }),
  "commit-message": () => submit({ subject: "Pi commit", body: "" }),
  draft: (request) => submit({ markdown: tagged(request, "draft") || "Pi draft" }),
  rephrase: (request) => submit({ prompt: tagged(request, "prompt") || "Pi prompt" }),
  suggestion: () => submit({ prompt: "" }, { usage: { input: 0, output: 0 } }),
  compaction: () => ({ text: "Earlier messages, summarized." }),
};

function named(map: Map<string, PromiseWithResolvers<void>>, name: string) {
  const existing = map.get(name);

  if (existing) return existing;
  const created = Promise.withResolvers<void>();

  map.set(name, created);

  return created;
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const part of request) chunks.push(Buffer.from(part));

  return Buffer.concat(chunks).toString();
}

function chunk(model: string, delta: Delta, finish: "stop" | "tool_calls" | null): Chunk {
  return {
    id: "chatcmpl-chef-e2e",
    object: "chat.completion.chunk",
    created: 0,
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function usage(value: PiUsage): Usage {
  const cacheRead = value.cacheRead ?? 0;
  const cacheWrite = value.cacheWrite ?? 0;
  const prompt = value.input + cacheRead + cacheWrite;

  return {
    prompt_tokens: prompt,
    completion_tokens: value.output,
    total_tokens: prompt + value.output,
    prompt_tokens_details: { cached_tokens: cacheRead, cache_write_tokens: cacheWrite },
  };
}

const HoldChunk = Schema.Struct({ hold: Schema.String });
const ReasoningChunk = Schema.Struct({ reasoning: Schema.String });
const DelayChunk = Schema.Struct({ delayMs: Schema.Number });

const HttpFailure = Schema.Struct({
  httpFailure: Schema.Struct({
    status: Schema.Number,
    body: Schema.String,
    headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  }),
});

const isText = Schema.is(Schema.String);

function matches(match: PiMatch, request: PiModelRequest): boolean {
  if (!isText(match) && !(match instanceof RegExp)) return match(request);

  if (request.kind !== "conversation" && request.kind !== "child") return false;

  const text = lastUserText(request);

  return isText(match) ? text.includes(match) : match.test(text);
}

export async function startPiModelServer(
  options: PiModelServerOptions = {},
): Promise<PiModelServer> {
  const requests: PiModelRequest[] = [];
  const queue: PiTurn[] = [];
  const scripts: { match: PiMatch; script: PiScript; requests: PiModelRequest[] }[] = [];
  const generations = new Map<PiGenerationKind, (request: PiModelRequest) => PiTurn>();
  const released = new Map<string, PromiseWithResolvers<void>>();
  const reached = new Map<string, PromiseWithResolvers<void>>();
  const respond = options.respond ?? echo;
  let decide: (choices: readonly string[]) => string = (choices) => choices[0] ?? "";

  const answer = (recorded: PiModelRequest): PiTurn => {
    const step = stepOf(recorded);

    for (const entry of recorded.kind === "suggestion" ? [] : scripts) {
      if (!matches(entry.match, recorded)) continue;

      const turn = entry.script(recorded, step);

      if (turn === undefined) continue;
      entry.requests.push(recorded);

      return turn;
    }

    if (recorded.kind !== "conversation" && recorded.kind !== "child")
      return (generations.get(recorded.kind) ?? generationDefaults[recorded.kind])(recorded);

    return queue.shift() ?? respond(recorded, step);
  };

  const stream = async (response: ServerResponse, recorded: PiModelRequest, reply: PiReply) => {
    const sequence = requests.length;
    const closed = Promise.withResolvers<void>();

    response.once("close", () => {
      if (!response.writableEnded) recorded.aborted = true;
      closed.resolve();
    });

    const send = (value: Chunk) => {
      if (!response.destroyed) response.write(`data: ${JSON.stringify(value)}\n\n`);
    };

    let calls = 0;
    const call = async (tool: PiToolCall) => {
      const index = calls++;
      const json = JSON.stringify(tool.arguments);
      const pieces = tool.streamed?.pieces ?? 1;
      const size = Math.ceil(json.length / pieces);

      for (let offset = 0, piece = 0; offset < json.length; offset += size, piece += 1) {
        if (recorded.aborted) return;

        const hold = tool.streamed?.hold;

        if (hold && piece === hold.after) {
          named(reached, hold.name).resolve();
          await Promise.race([named(released, hold.name).promise, closed.promise]);
        } else if (offset > 0 && tool.streamed)
          await Promise.race([sleep(tool.streamed.delayMs), closed.promise]);

        if (recorded.aborted) return;

        send(
          chunk(
            recorded.model,
            {
              tool_calls: [
                {
                  index,
                  id: tool.id ?? `call_${sequence}_${index}`,
                  type: "function",
                  function: { name: tool.name, arguments: json.slice(offset, offset + size) },
                },
              ],
            },
            null,
          ),
        );
      }
    };

    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...options.headers,
    });

    send(chunk(recorded.model, { role: "assistant", content: "" }, null));

    if (reply.reasoning) send(chunk(recorded.model, { reasoning_content: reply.reasoning }, null));

    if (reply.text) send(chunk(recorded.model, { content: reply.text }, null));

    for (const part of reply.chunks ?? []) {
      if (recorded.aborted) return;

      if (isText(part)) send(chunk(recorded.model, { content: part }, null));
      else if (Schema.is(ReasoningChunk)(part))
        send(chunk(recorded.model, { reasoning_content: part.reasoning }, null));
      else if (Schema.is(HoldChunk)(part)) {
        named(reached, part.hold).resolve();
        await Promise.race([named(released, part.hold).promise, closed.promise]);
      } else if (Schema.is(DelayChunk)(part))
        await Promise.race([sleep(part.delayMs), closed.promise]);
      else await call(part.tool);
    }

    if (recorded.aborted) return;

    for (const tool of [...(reply.toolCall ? [reply.toolCall] : []), ...(reply.toolCalls ?? [])])
      await call(tool);

    const end = reply.end ?? "finish";

    if (end === "hangUntilAborted") return closed.promise;

    if (end === "finish") {
      send({
        ...chunk(recorded.model, {}, calls > 0 ? "tool_calls" : "stop"),
        usage: usage(reply.usage ?? defaultUsage),
      });

      response.end("data: [DONE]\n\n");

      return;
    }

    response.end(`data: ${JSON.stringify({ error: { message: end.failTurnAfterPartial } })}\n\n`);
  };

  const server = createServer((request, response) => {
    void readBody(request).then((body) => {
      if (request.method === "POST" && request.url === "/v1/decisions") {
        const { questions } = Schema.decodeUnknownSync(DecisionsRequest)(body);

        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            answers: questions.map((question) => {
              const choices = (question.choices ?? []).map((choice) => choice.value);
              const choice = decide(choices);

              return question.type === "choice"
                ? {
                    name: question.name,
                    type: "choice",
                    choice,
                    probabilities: choices.map((value) => ({
                      value,
                      probability: value === choice ? 1 : 0,
                    })),
                    confidence: 1,
                  }
                : { name: question.name, type: "predicate", probability: 1 };
            }),
          }),
        );

        return;
      }

      if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
        response.writeHead(404, { "content-type": "text/plain" });
        response.end(`No route for ${request.method} ${request.url}`);

        return;
      }

      const parsed = Schema.decodeUnknownSync(ChatRequest)(body);
      const authorization = request.headers.authorization ?? null;
      const recorded: PiModelRequest = {
        model: parsed.model,
        messages: parsed.messages,
        tools: (parsed.tools ?? []).map((tool) => tool.function.name),
        authorization,
        kind: requestKind(parsed.messages),
        reasoningEffort: parsed.reasoning_effort ?? null,
        status: 200,
        aborted: false,
      };

      requests.push(recorded);

      const turn: PiTurn =
        options.requireApiKey !== undefined && authorization !== `Bearer ${options.requireApiKey}`
          ? failBeforeStream("Incorrect API key provided.", 401).turn
          : answer(recorded);

      if (Schema.is(HttpFailure)(turn)) {
        recorded.status = turn.httpFailure.status;
        response.writeHead(turn.httpFailure.status, {
          "content-type": "text/plain",
          ...turn.httpFailure.headers,
        });

        response.end(turn.httpFailure.body);

        return;
      }

      return stream(response, recorded, turn);
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // SAFETY: a TCP server listening on 127.0.0.1 reports an AddressInfo, never a pipe name.
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  return {
    port,
    baseUrl,
    requests,
    conversationRequests: () => requests.filter((request) => request.kind === "conversation"),
    script: (match, script) => {
      const entry = { match, script, requests: [] };

      scripts.push(entry);

      return { requests: entry.requests };
    },
    generate: (kind, reply) => {
      generations.set(kind, reply);
    },
    enqueue: (...turns) => {
      queue.push(...turns);
    },
    pending: () => queue.length,
    release: (name) => named(released, name).resolve(),
    waiting: (name) => named(reached, name).promise,
    writeModelsJson: async (dataDirectory, config) => {
      const directory = path.join(dataDirectory, "pi");

      await mkdir(directory, { recursive: true });
      const fixture = {
        name: config.name,
        baseUrl,
        api: "openai-completions",
        apiKey: config.apiKey,
        models: config.models.map((model) => ({
          id: model.id,
          name: model.name,
          reasoning: model.reasoning ?? false,
          input: model.input ?? ["text", "image"],
          contextWindow: model.contextWindow,
          cost: model.cost && {
            input: model.cost.input,
            output: model.cost.output,
            cacheRead: model.cost.cacheRead ?? 0,
            cacheWrite: model.cost.cacheWrite ?? 0,
          },
        })),
      };

      const providers = config.classifier
        ? { [config.provider]: fixture, openai: { baseUrl, apiKey: "sk-fixture" } }
        : { [config.provider]: fixture };

      await writeFile(path.join(directory, "models.json"), JSON.stringify({ providers }, null, 2));
    },
    decide: (choose) => {
      decide = choose;
    },
    close: async () => {
      server.closeAllConnections();
      const closed = once(server, "close");

      server.close();
      await closed;
    },
  };
}
