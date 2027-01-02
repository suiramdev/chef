import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { buffer, text } from "node:stream/consumers";

import { Option, Schema } from "effect";
import { log } from "evlog";

import type { Redactor } from "../../shared/redaction";
import type { ChefTool, ToolResult, JsonInput } from "./tools/tool";
import { endsTurn } from "./tools/tool-reply";

const keepAliveMs = 15_000;
const protocolVersion = "2025-06-18";

const SentHook = Schema.Struct({
  hook_event_name: Schema.optional(Schema.String),
  event: Schema.optional(Schema.String),
  tool_name: Schema.optional(Schema.String),
  toolName: Schema.optional(Schema.String),
  tool_input: Schema.optional(Schema.Json),
  toolArgs: Schema.optional(Schema.Json),
  tool_response: Schema.optional(Schema.Unknown),
  tool_use_id: Schema.optional(Schema.String),
  tool_call_id: Schema.optional(Schema.String),
  toolCallId: Schema.optional(Schema.String),
});

export interface HookEvent {
  readonly type: "before" | "after";
  readonly tool_name: string;
  readonly tool_input: Schema.Json | undefined;
  readonly tool_response: unknown;
  readonly tool_use_id: string | undefined;
}

export type HookAnswer = { readonly [key: string]: Schema.Json };

export type HookResult =
  | { readonly type: "answer"; readonly answer: Schema.Json }
  | { readonly type: "allowed" }
  | { readonly type: "refused"; readonly reason: string };

const decodeHook = Schema.decodeUnknownSync(Schema.fromJsonString(SentHook));

const hookEvent = (text: string): HookEvent => {
  const sent = decodeHook(text);
  const name = sent.tool_name ?? sent.toolName;

  if (name === undefined) throw new Error("The agent's hook named no tool.");

  return {
    type: /^post/i.test(sent.hook_event_name ?? sent.event ?? "") ? "after" : "before",
    tool_name: name,
    tool_input: sent.tool_input ?? sent.toolArgs,
    tool_response: sent.tool_response,
    tool_use_id: sent.tool_use_id ?? sent.tool_call_id ?? sent.toolCallId,
  };
};

const Call = Schema.Struct({
  jsonrpc: Schema.Literal("2.0"),
  id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  method: Schema.String,
  params: Schema.optional(Schema.Unknown),
});

const decodeCall = Schema.decodeUnknownSync(Schema.fromJsonString(Call));

const decodeToolCall = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    arguments: Schema.optional(Schema.Json),
    _meta: Schema.optional(
      Schema.NullOr(Schema.Struct({ "claudecode/toolUseId": Schema.optional(Schema.String) })),
    ),
  }),
);

export interface SecretCommand {
  readonly command: string;
  readonly environment: Readonly<Record<string, string>>;
}

export interface RemoteServer {
  readonly url: string;
  readonly oauth: boolean;
  readonly headers: (rejected?: boolean) => Promise<Readonly<Record<string, string>>>;
}

export interface GatewayHandlers {
  readonly hook: (event: HookEvent, signal: AbortSignal) => Promise<HookResult>;
  readonly tools: () => readonly ChefTool[];
  readonly call: (
    tool: ChefTool,
    callId: string,
    params: Schema.Json,
    signal: AbortSignal,
  ) => Promise<ToolResult>;
  readonly redactor: () => Promise<Redactor | undefined>;
  readonly remote: (name: string) => RemoteServer | undefined;
}

export interface Gateway {
  readonly url: string;
  readonly secretCommand: (command: SecretCommand) => string;
  readonly close: () => void;
}

const json = (response: ServerResponse, status: number, value: JsonInput) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
};

const closing = (request: IncomingMessage, response: ServerResponse): AbortSignal => {
  const controller = new AbortController();

  response.on("close", () => {
    if (!response.writableFinished) controller.abort(new Error("The agent stopped waiting."));
  });

  request.on("error", () => controller.abort(new Error("The agent disconnected.")));

  return controller.signal;
};

export async function openGateway(handlers: GatewayHandlers): Promise<Gateway> {
  const token = `/${randomUUID()}`;
  const commands = new Map<string, SecretCommand>();

  const hook = async (request: IncomingMessage, response: ServerResponse) => {
    const signal = closing(request, response);

    const result = await handlers.hook(hookEvent(await text(request)), signal);

    if (result.type === "answer") json(response, 200, result.answer);
    else if (result.type === "allowed") response.writeHead(204).end();
    else response.writeHead(403, { "content-type": "text/plain" }).end(result.reason);
  };

  const mcp = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== "POST") {
      response.writeHead(405).end();

      return;
    }

    const signal = closing(request, response);
    const { id, method, params } = decodeCall(await text(request));

    if (id === undefined) {
      response.writeHead(202).end();

      return;
    }

    const reply = (result: JsonInput) => json(response, 200, { jsonrpc: "2.0", id, result });

    const refuse = (code: number, message: string) =>
      json(response, 200, { jsonrpc: "2.0", id, error: { code, message } });

    if (method === "initialize")
      return reply({
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "chef", title: "Chef", version: "1" },
      });

    if (method === "ping") return reply({});

    if (method === "tools/list")
      return reply({
        tools: handlers.tools().map(({ name, label, description, parameters }) => ({
          name,
          title: label,
          description,
          inputSchema: parameters,
          _meta: { "anthropic/alwaysLoad": true },
        })),
      });

    if (method !== "tools/call") return refuse(-32_601, "Chef doesn't support this method.");

    const call = Option.getOrUndefined(decodeToolCall(params));
    const tool = handlers.tools().find(({ name }) => name === call?.name);

    if (!call || !tool) return refuse(-32_602, "Chef has no such tool.");

    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    });

    response.write(": waiting\n\n");

    const alive = setInterval(() => response.write(": waiting\n\n"), keepAliveMs);

    const result = await handlers
      .call(
        tool,
        call._meta?.["claudecode/toolUseId"] ?? randomUUID(),
        call.arguments ?? {},
        signal,
      )
      .catch((cause: unknown): ToolResult => ({
        content: [{ type: "text", text: cause instanceof Error ? cause.message : String(cause) }],
        isError: true,
      }))
      .finally(() => clearInterval(alive));

    const message = {
      jsonrpc: "2.0",
      id,
      result: {
        content: result.content,
        isError: result.isError ?? false,
        ...(endsTurn(result.details) ? { _meta: { "chef/endsTurn": true } } : undefined),
      },
    };

    response.end(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
  };

  const command = (id: string, response: ServerResponse) => {
    const prepared = commands.get(id);

    commands.delete(id);

    if (!prepared) {
      response.writeHead(404).end();

      return;
    }

    json(response, 200, { ...prepared, filter: id });
  };

  const redact = async (request: IncomingMessage, response: ServerResponse) => {
    const redactor = await handlers.redactor();

    response.writeHead(200, { "content-type": "application/octet-stream" });

    const output = redactor?.stream((data) => response.write(data));

    for await (const chunk of request) {
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));

      if (output) output.write(data);
      else response.write(data);
    }

    output?.end();
    response.end();
  };

  const remote = async (name: string, request: IncomingMessage, response: ServerResponse) => {
    const server = handlers.remote(name);

    if (!server) {
      response.writeHead(404).end();

      return;
    }

    const controller = new AbortController();

    response.on("close", () => controller.abort());

    const forwarded = new Headers();

    for (const header of [
      "accept",
      "content-type",
      "mcp-session-id",
      "mcp-protocol-version",
      "last-event-id",
    ]) {
      const value = request.headers[header];

      if (value !== undefined && !Array.isArray(value)) forwarded.set(header, value);
    }

    const body = request.method === "POST" ? await buffer(request) : undefined;

    const send = async (rejected: boolean) => {
      for (const [header, value] of Object.entries(await server.headers(rejected)))
        forwarded.set(header, value);

      return fetch(server.url, {
        method: request.method ?? "POST",
        headers: forwarded,
        body: body && new Uint8Array(body),
        signal: controller.signal,
      });
    };

    const first = await send(false);
    const answered = first.status === 401 && server.oauth ? await send(true) : first;

    const headers: Record<string, string> = {};

    for (const header of ["content-type", "mcp-session-id"]) {
      const value = answered.headers.get(header);

      if (value !== null) headers[header] = value;
    }

    response.writeHead(answered.status, headers);

    if (answered.body) for await (const chunk of answered.body) response.write(chunk);

    response.end();
  };

  const route = async (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url ?? "";

    if (!path.startsWith(`${token}/`)) {
      response.writeHead(404).end();

      return;
    }

    const [area, name = ""] = path.slice(token.length + 1).split("/");

    if (area === "hook") return hook(request, response);
    if (area === "mcp") return mcp(request, response);
    if (area === "command") return command(name, response);
    if (area === "redact") return redact(request, response);
    if (area === "remote") return remote(decodeURIComponent(name), request, response);

    response.writeHead(404).end();
  };

  const server = createServer((request, response) => {
    route(request, response).catch((cause: unknown) => {
      log.warn({ action: "agent_gateway_failed", error: String(cause) });

      if (response.headersSent) response.destroy();
      else response.writeHead(502).end();
    });
  });

  server.requestTimeout = 0;

  const listening = Promise.withResolvers<void>();

  server.once("error", listening.reject);
  server.listen(0, "127.0.0.1", () => listening.resolve());
  await listening.promise;

  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  return {
    url: `http://127.0.0.1:${port}${token}`,
    secretCommand: (prepared) => {
      const id = randomUUID();

      commands.set(id, prepared);

      return id;
    },
    close: () => {
      commands.clear();
      server.close();
      server.closeAllConnections();
    },
  };
}
