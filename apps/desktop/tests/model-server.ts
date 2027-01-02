import { once } from "node:events";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { Match, Schema } from "effect";

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

export interface ModelToolCall {
  name: string;
  arguments: { readonly [key: string]: Json };
  id?: string;
}

export type ModelChunk =
  | string
  | { readonly reasoning: string }
  | { readonly tool: ModelToolCall }
  | { readonly hold: string }
  | { readonly compaction: "in_progress" | "completed" }
  | { readonly delayMs: number };

export interface ModelUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

export type ModelUnretriedStatus = 400 | 401 | 403 | 404 | 409 | 422;

export type ModelStreamEnd =
  | "finish"
  | "hangUntilAborted"
  | { readonly failTurnAfterPartial: string };

export interface ModelReply {
  readonly text?: string;
  readonly reasoning?: string;
  readonly chunks?: readonly ModelChunk[];
  readonly toolCall?: ModelToolCall;
  readonly toolCalls?: readonly ModelToolCall[];
  readonly usage?: ModelUsage;
  readonly end?: ModelStreamEnd;
}

export interface ModelHttpFailure {
  readonly httpFailure: {
    readonly status: number;
    readonly body: string;
    readonly resetsAt?: string;
  };
}

export type ModelTurn = ModelReply | ModelHttpFailure;

export interface ModelShownFailure {
  readonly turn: ModelTurn;
  readonly shown: string;
}

export type ModelRequestKind =
  | "conversation"
  | "child"
  | "title"
  | "commit-message"
  | "draft"
  | "rephrase"
  | "suggestion"
  | "judgement";

export type ModelGenerationKind = Extract<
  ModelRequestKind,
  "title" | "commit-message" | "draft" | "rephrase" | "suggestion" | "judgement"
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

const ChatRequest = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.String,
    messages: Schema.Array(ChatMessage),
    tools: Schema.Array(Schema.String),
    effort: Schema.NullOr(Schema.String),
  }),
);

export type ModelChatMessage = typeof ChatMessage.Type;

export interface ModelRequest {
  readonly model: string;
  readonly messages: readonly ModelChatMessage[];
  readonly tools: readonly string[];
  readonly authorization: string | null;
  readonly kind: ModelRequestKind;
  readonly reasoningEffort: string | null;
  status: number;
  aborted: boolean;
}

export type ModelMatch = string | RegExp | ((request: ModelRequest) => boolean);

export type ModelScript = (request: ModelRequest, step: number) => ModelTurn | undefined;

export interface ModelScriptHandle {
  readonly requests: readonly ModelRequest[];
}

export interface ModelDefinition {
  readonly id: string;
  readonly name: string;
  readonly reasoning?: boolean;
  readonly cost?: { readonly input: number; readonly output: number };
  readonly contextWindow?: number;
}

export interface ModelQuotaMeter {
  readonly meterId: string;
  readonly label: string;
  readonly usedPercent?: number;
  readonly resetsAt?: string;
  readonly status?: "ok" | "warning" | "exceeded";
}

export interface ModelServer {
  url: string;
  requests: readonly ModelRequest[];
  conversationRequests(): ModelRequest[];
  script(match: ModelMatch, script: ModelScript): ModelScriptHandle;
  generate(kind: ModelGenerationKind, answer: (request: ModelRequest) => ModelTurn): void;
  enqueue(...turns: ModelTurn[]): void;
  pending(): number;
  release(name: string): void;
  waiting(name: string): Promise<void>;
  installAgent(dataDirectory: string, models: readonly ModelDefinition[]): Promise<void>;
  decide(choose: (choices: readonly string[]) => string): void;
  close(): Promise<void>;
}

export interface ModelServerOptions {
  requireApiKey?: string;
  respond?: (request: ModelRequest, step: number) => ModelTurn;
  quota?: (authorization: string | null) => readonly ModelQuotaMeter[];
}

const titleMarkers = ["CHEF_TITLE_REQUEST", "You name software conversations"];
const judgementMarker = "\n\nThe levels are:\n";
const resultTool = "submit_result";
const defaultUsage: ModelUsage = { input: 11, output: 7 };

export function messageText(message: ModelChatMessage | undefined): string {
  const content = message?.content;

  if (content === undefined || content === null) return "";

  if (Schema.is(Schema.String)(content)) return content;

  return content.map((part) => part.text ?? "").join("");
}

export function systemText(request: ModelRequest): string {
  return request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");
}

export function firstUserText(request: ModelRequest): string {
  return messageText(request.messages.find((message) => message.role === "user"));
}

export function lastUserText(request: ModelRequest): string {
  return messageText(request.messages.findLast((message) => message.role === "user"));
}

const lastUserIndex = (request: ModelRequest) =>
  request.messages.findLastIndex((message) => message.role === "user");

export function stepOf(request: ModelRequest): number {
  return request.messages
    .slice(lastUserIndex(request) + 1)
    .filter((message) => message.role === "assistant").length;
}

export function isResumed(request: ModelRequest): boolean {
  const last = lastUserIndex(request);

  return request.messages.some(
    (message, index) => index < last && (message.role === "user" || message.role === "assistant"),
  );
}

export function toolResults(request: ModelRequest): string[] {
  const after = request.messages.slice(lastUserIndex(request) + 1);
  const lastAssistant = after.findLastIndex((message) => message.role === "assistant");

  return after
    .slice(lastAssistant + 1)
    .filter((message) => message.role === "tool")
    .map(messageText);
}

export function lastToolResult(request: ModelRequest): string | undefined {
  return toolResults(request).at(-1);
}

export function images(request: ModelRequest): string[] {
  const content = request.messages.findLast((message) => message.role === "user")?.content;

  if (content === undefined || content === null || Schema.is(Schema.String)(content)) return [];

  return content.flatMap((part) => (part.image_url ? [part.image_url.url] : []));
}

export function tagged(request: ModelRequest, tag: string): string {
  const text = firstUserText(request);
  const start = text.indexOf(`\n<${tag}>\n`);
  const end = text.indexOf(`\n</${tag}>`, start);

  return start === -1 || end === -1 ? "" : text.slice(start + tag.length + 4, end);
}

export function steps(...turns: readonly ModelTurn[]): ModelScript {
  return (_request, step) => turns[step];
}

export function submit(
  result: { readonly [key: string]: Json },
  reply: ModelReply = {},
): ModelReply {
  return { ...reply, toolCall: { name: resultTool, arguments: result } };
}

export function failBeforeStream(
  rawError: string,
  status: ModelUnretriedStatus = 400,
): ModelShownFailure {
  return {
    turn: { httpFailure: { status, body: rawError } },
    shown: `${status} ${rawError}`,
  };
}

export function failAfterPartial(
  partial: readonly ModelChunk[],
  rawError: string,
): ModelShownFailure {
  return {
    turn: { chunks: partial, end: { failTurnAfterPartial: rawError } },
    shown: rawError,
  };
}

export const echo = (request: ModelRequest): ModelTurn =>
  request.messages.at(-1)?.role === "tool"
    ? { text: "Tool finished." }
    : { text: `Echo: ${lastUserText(request)}` };

function requestKind(messages: readonly ModelChatMessage[]): ModelRequestKind {
  const first = messageText(messages.find((message) => message.role === "user"));

  if (messages.some((message) => messageText(message).includes(judgementMarker)))
    return "judgement";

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

const levels = (request: ModelRequest): string[] =>
  [...(systemText(request).split(judgementMarker)[1] ?? "").matchAll(/^- ([a-z]+): /gm)].flatMap(
    ([, level]) => level ?? [],
  );

const failureCode = (status: number): number =>
  Match.value(status).pipe(
    Match.when(429, () => -32_003),
    Match.when(401, () => -32_000),
    Match.orElse(() => -32_603),
  );

const failureOf = ({ status, body, resetsAt }: ModelHttpFailure["httpFailure"]) => ({
  message: `${status} ${body}`,
  code: failureCode(status),
  data: resetsAt === undefined ? undefined : { resetsAt },
});

const contextPattern = /<chef_context>\n([\s\S]*?)\n<\/chef_context>\n*/g;

function withContextAsSystem(messages: readonly ModelChatMessage[]): ModelChatMessage[] {
  const contexts: string[] = [];

  const told = messages.map((message) => {
    if (message.role !== "user" || !Array.isArray(message.content)) return message;

    return {
      ...message,
      content: message.content.map((part) => ({
        ...part,
        text: part.text?.replaceAll(contextPattern, (_block: string, context: string) => {
          contexts.push(context);

          return "";
        }),
      })),
    };
  });

  const context = contexts.at(-1);

  return context === undefined ? told : [{ role: "system", content: context }, ...told];
}

const generationDefaults: Record<ModelGenerationKind, (request: ModelRequest) => ModelTurn> = {
  title: () =>
    submit({ title: "Fixture conversation", type: "feat", branch: "fixture-conversation" }),
  "commit-message": () => submit({ subject: "Fixture commit", body: "" }),
  draft: (request) => submit({ markdown: tagged(request, "draft") || "Fixture draft" }),
  rephrase: (request) => submit({ prompt: tagged(request, "prompt") || "Fixture prompt" }),
  suggestion: () => submit({ prompt: "" }, { usage: { input: 0, output: 0 } }),
  judgement: (request) => submit({ choice: levels(request)[0] ?? "" }),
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

const HoldChunk = Schema.Struct({ hold: Schema.String });
const ReasoningChunk = Schema.Struct({ reasoning: Schema.String });

const CompactionChunk = Schema.Struct({
  compaction: Schema.Literals(["in_progress", "completed"]),
});

const DelayChunk = Schema.Struct({ delayMs: Schema.Number });

const HttpFailure = Schema.Struct({
  httpFailure: Schema.Struct({
    status: Schema.Number,
    body: Schema.String,
    resetsAt: Schema.optional(Schema.String),
  }),
});

const isText = Schema.is(Schema.String);

function matches(match: ModelMatch, request: ModelRequest): boolean {
  if (!isText(match) && !(match instanceof RegExp)) return match(request);

  if (request.kind !== "conversation" && request.kind !== "child") return false;

  const text = lastUserText(request);

  return isText(match) ? text.includes(match) : match.test(text);
}

const agentSource = path.join(__dirname, "fixtures", "fake-agent.mjs");

const efforts = ["default", "none", "minimal", "low", "medium", "high"];

const agentDirectory = (dataDirectory: string) => path.join(dataDirectory, "fake-agent");

export const fixtureAgentPath = (dataDirectory: string) =>
  path.join(agentDirectory(dataDirectory), "opencode.mjs");

export const agentEnvironment = (dataDirectory: string) => ({
  CHEF_AGENTS: "claude,codex,opencode,antigravity,sous-chef",
  CHEF_OPENCODE_PATH: fixtureAgentPath(dataDirectory),
  CHEF_CLAUDE_PATH: path.join(agentDirectory(dataDirectory), "missing-claude"),
  CHEF_CODEX_PATH: path.join(agentDirectory(dataDirectory), "missing-codex"),
  CHEF_ANTIGRAVITY_PATH: path.join(agentDirectory(dataDirectory), "missing-antigravity"),
});

export async function startModelServer(options: ModelServerOptions = {}): Promise<ModelServer> {
  const requests: ModelRequest[] = [];
  const queue: ModelTurn[] = [];
  const scripts: { match: ModelMatch; script: ModelScript; requests: ModelRequest[] }[] = [];
  const generations = new Map<ModelGenerationKind, (request: ModelRequest) => ModelTurn>();
  const released = new Map<string, PromiseWithResolvers<void>>();
  const reached = new Map<string, PromiseWithResolvers<void>>();
  const respond = options.respond ?? echo;
  const answer = (recorded: ModelRequest): ModelTurn => {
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

  const stream = async (response: ServerResponse, recorded: ModelRequest, reply: ModelReply) => {
    const sequence = requests.length;
    const closed = Promise.withResolvers<void>();

    response.once("close", () => {
      if (!response.writableEnded) recorded.aborted = true;
      closed.resolve();
    });

    const send = (value: Schema.Json) => {
      if (!response.destroyed) response.write(`${JSON.stringify(value)}\n`);
    };

    let calls = 0;
    const call = (tool: ModelToolCall) =>
      send({
        tool: {
          id: tool.id ?? `call_${sequence}_${calls++}`,
          name: tool.name,
          arguments: tool.arguments,
        },
      });

    response.writeHead(200, { "content-type": "application/x-ndjson" });
    response.flushHeaders();

    if (reply.reasoning) send({ reasoning: reply.reasoning });

    if (reply.text) send({ text: reply.text });

    for (const part of reply.chunks ?? []) {
      if (recorded.aborted) return;

      if (isText(part)) send({ text: part });
      else if (Schema.is(HoldChunk)(part)) {
        named(reached, part.hold).resolve();
        await Promise.race([named(released, part.hold).promise, closed.promise]);
      } else if (Schema.is(DelayChunk)(part))
        await Promise.race([sleep(part.delayMs), closed.promise]);
      else if (Schema.is(ReasoningChunk)(part) || Schema.is(CompactionChunk)(part)) send(part);
      else call(part.tool);
    }

    if (recorded.aborted) return;

    for (const tool of [...(reply.toolCall ? [reply.toolCall] : []), ...(reply.toolCalls ?? [])])
      call(tool);

    const end = reply.end ?? "finish";

    if (end === "hangUntilAborted") return closed.promise;

    if (end === "finish")
      send({ usage: { cacheRead: 0, cacheWrite: 0, ...(reply.usage ?? defaultUsage) } });
    else send({ failure: { message: end.failTurnAfterPartial, code: -32_603 } });

    response.end();
  };

  const server = createServer((request, response) => {
    void readBody(request).then((body) => {
      const authorization = request.headers.authorization ?? null;

      if (request.url === "/quota") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ pools: [{ poolId: "plan", meters: options.quota?.(authorization) }] }),
        );

        return;
      }

      const parsed = Schema.decodeUnknownSync(ChatRequest)(body);
      const messages = withContextAsSystem(parsed.messages);
      const recorded: ModelRequest = {
        model: parsed.model,
        messages,
        tools: parsed.tools,
        authorization,
        kind: requestKind(messages),
        reasoningEffort: parsed.effort,
        status: 200,
        aborted: false,
      };

      requests.push(recorded);

      const turn: ModelTurn =
        options.requireApiKey !== undefined && authorization !== `Bearer ${options.requireApiKey}`
          ? failBeforeStream("Incorrect API key provided.", 401).turn
          : answer(recorded);

      if (Schema.is(HttpFailure)(turn)) {
        recorded.status = turn.httpFailure.status;
        response.end(`${JSON.stringify({ failure: failureOf(turn.httpFailure) })}\n`);

        return;
      }

      return stream(response, recorded, turn);
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // SAFETY: a TCP server listening on 127.0.0.1 reports an AddressInfo, never a pipe name.
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;

  return {
    url,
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
    installAgent: async (dataDirectory, models) => {
      const agent = fixtureAgentPath(dataDirectory);

      await mkdir(path.dirname(agent), { recursive: true });
      await writeFile(
        path.join(path.dirname(agent), "models.json"),
        JSON.stringify({
          url,
          quota: options.quota !== undefined,
          models: models.map(({ id, name, reasoning = false, contextWindow, cost }) => ({
            id,
            name,
            contextWindow,
            cost,
            efforts: reasoning ? efforts : [],
          })),
        }),
      );

      await writeFile(
        agent,
        (await readFile(agentSource, "utf8")).replace("/usr/bin/env node", process.execPath),
      );

      await chmod(agent, 0o755);
    },
    decide: (choose) => {
      generations.set("judgement", (request) => submit({ choice: choose(levels(request)) }));
    },
    close: async () => {
      server.closeAllConnections();
      const closed = once(server, "close");

      server.close();
      await closed;
    },
  };
}
