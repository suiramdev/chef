/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Schema } from "effect";

import {
  type Gateway,
  type GatewayHandlers,
  type HookAnswer,
  openGateway,
} from "../src/engines/adapter/gateway";
import { type HookScripts, writeHookScripts } from "../src/engines/adapter/hook-scripts";
import type { ChefTool } from "../src/engines/adapter/tools/tool";
import { Redactor } from "../src/shared/redaction";

let directory: string;
let scripts: HookScripts;
let cleanups: Array<() => void> = [];

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-agent-gateway-"));
  scripts = await writeHookScripts(directory);
});

afterEach(async () => {
  for (const cleanup of cleanups) cleanup();

  cleanups = [];
  await rm(directory, { recursive: true, force: true });
});

const allow: HookAnswer = {
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
};

async function open(handlers: Partial<GatewayHandlers> = {}): Promise<Gateway> {
  const gateway = await openGateway({
    hook: async () => ({ type: "answer", answer: allow }),
    tools: () => [],
    call: (tool, callId, params, signal) =>
      tool.execute(callId, params, signal, { abort: () => undefined }),
    redactor: async () => undefined,
    remote: () => undefined,
    ...handlers,
  });

  cleanups.push(gateway.close);

  return gateway;
}

const script = (file: string, gateway: string | undefined, ...args: ReadonlyArray<string>) =>
  spawn("node", [file, ...args], {
    env: {
      PATH: process.env["PATH"],
      HOME: directory,
      SHELL: "/bin/sh",
      ...(gateway === undefined ? undefined : { CHEF_GATEWAY: gateway }),
    },
  });

async function ran(child: ReturnType<typeof script>, input = "") {
  child.stdin.end(input);

  const [output, error, [code]] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, "close"),
  ]);

  return { output, error, code };
}

const event = JSON.stringify({
  hook_event_name: "PreToolUse",
  tool_name: "Bash",
  tool_input: { command: "ls" },
  tool_use_id: "call-1",
});

test("The tool hook passes Chef's answer to the agent", async () => {
  const seen: unknown[] = [];

  const deny: HookAnswer = {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny" },
  };

  const answers = [allow, deny];

  const gateway = await open({
    hook: async (received) => {
      seen.push(received);

      return { type: "answer", answer: answers.shift() ?? {} };
    },
  });

  for (const answer of [allow, deny]) {
    const { output, code } = await ran(script(scripts.gate, gateway.url), event);

    expect(JSON.parse(output)).toEqual(answer);
    expect(code).toBe(0);
  }

  const received = {
    type: "before",
    tool_name: "Bash",
    tool_input: { command: "ls" },
    tool_response: undefined,
    tool_use_id: "call-1",
  };

  expect(seen).toEqual([received, received]);
});

test("The tool hook reads other agents' events, and answers with its exit code", async () => {
  const seen: unknown[] = [];

  const gateway = await open({
    hook: async (received) => {
      seen.push(received);

      return received.tool_name === "view"
        ? { type: "allowed" }
        : { type: "refused", reason: "Not in this kitchen." };
    },
  });

  const copilot = (toolName: string) =>
    JSON.stringify({ toolCallId: "call-2", toolName, toolArgs: { path: "menu.txt" } });

  expect(await ran(script(scripts.gate, gateway.url), copilot("view"))).toEqual({
    output: "",
    error: "",
    code: 0,
  });

  expect(await ran(script(scripts.gate, gateway.url), copilot("create"))).toEqual({
    output: "",
    error: "Not in this kitchen.",
    code: 2,
  });

  expect(seen[0]).toMatchObject({
    type: "before",
    tool_name: "view",
    tool_input: { path: "menu.txt" },
    tool_use_id: "call-2",
  });
});

test("The tool hook blocks the call whenever Chef can't answer", async () => {
  const blocked = {
    output: "",
    error: "Chef could not approve this tool call.",
    code: 2,
  };

  const failing = await open({
    hook: async () => {
      throw new Error("The approval failed.");
    },
  });

  const closed = await open();

  closed.close();

  expect(await ran(script(scripts.gate, undefined), event)).toEqual(blocked);
  expect(await ran(script(scripts.gate, closed.url), event)).toEqual(blocked);
  expect(await ran(script(scripts.gate, failing.url), event)).toEqual(blocked);
  expect(await ran(script(scripts.gate, failing.url), "not json")).toEqual(blocked);
  expect(await ran(script(scripts.gate, new URL("/guess", failing.url).href), event)).toEqual(
    blocked,
  );
});

test("An approval ends when the agent stops waiting for it", async () => {
  const asked = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();

  const gateway = await open({
    hook: (_event, signal) => {
      signal.addEventListener("abort", () => ended.resolve());
      asked.resolve();

      return ended.promise.then(() => ({}));
    },
  });

  const waiting = script(scripts.gate, gateway.url);

  waiting.stdin.end(event);
  await asked.promise;
  waiting.kill();
  await ended.promise;
});

const echo: ChefTool = {
  name: "echo",
  label: "Echo",
  description: "Repeats the text.",
  parameters: { type: "object", properties: { text: { type: "string" } } },
  execute: async (callId, params) => ({
    content: [{ type: "text", text: `${callId} ${JSON.stringify(params)}` }],
    details: { endsTurn: true },
  }),
};

const broken: ChefTool = {
  ...echo,
  name: "broken",
  execute: async () => {
    throw new Error("The stove is off.");
  },
};

test("An MCP client lists and calls Chef's tools", async () => {
  const gateway = await open({ tools: () => [echo, broken] });
  const client = new Client({ name: "test", version: "1" });

  await client.connect(new StreamableHTTPClientTransport(new URL(`${gateway.url}/mcp`)));
  cleanups.push(() => void client.close());

  const { tools } = await client.listTools();

  expect(tools.map(({ name, title }) => ({ name, title }))).toEqual([
    { name: "echo", title: "Echo" },
    { name: "broken", title: "Echo" },
  ]);

  expect(
    await client.callTool({
      name: "echo",
      arguments: { text: "hi" },
      _meta: { "claudecode/toolUseId": "call-7" },
    }),
  ).toEqual({
    content: [{ type: "text", text: 'call-7 {"text":"hi"}' }],
    isError: false,
    _meta: { "chef/endsTurn": true },
  });

  expect(await client.callTool({ name: "broken" })).toEqual({
    content: [{ type: "text", text: "The stove is off." }],
    isError: true,
  });

  await expect(client.callTool({ name: "missing" })).rejects.toThrow("Chef has no such tool.");
});

test("Only an agent that knows the secret address reaches the gateway", async () => {
  const gateway = await open({ tools: () => [echo] });
  const { origin } = new URL(gateway.url);
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const status = async (url: string) => (await fetch(url, { method: "POST", body })).status;

  expect(await status(`${gateway.url}/mcp`)).toBe(200);

  for (const address of [
    `${origin}/mcp`,
    `${origin}/${crypto.randomUUID()}/mcp`,
    `${gateway.url}x/mcp`,
    `${gateway.url}/unknown`,
  ])
    expect(await status(address)).toBe(404);
});

async function upstream(answer: (headers: IncomingHttpHeaders) => number) {
  const requests: Array<{ readonly headers: IncomingHttpHeaders; readonly body: string }> = [];

  const server = createServer(async (request, response) => {
    requests.push({ headers: request.headers, body: await text(request) });
    response
      .writeHead(answer(request.headers), {
        "content-type": "application/json",
        "mcp-session-id": "session-1",
        "x-internal": "hidden",
      })
      .end('{"ok":true}');
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanups.push(() => server.close());

  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  return { url: `http://127.0.0.1:${port}/mcp`, requests };
}

const ask = (url: string) =>
  fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "mcp-session-id": "session-1",
      authorization: "Bearer agent",
      cookie: "agent=1",
    },
    body: '{"ask":1}',
  });

test("A remote MCP server gets Chef's credentials, never the agent's", async () => {
  const { url, requests } = await upstream(() => 200);

  const gateway = await open({
    remote: (name) =>
      name === "pantry shelf"
        ? { url, oauth: false, headers: async () => ({ "x-api-key": "pantry-key" }) }
        : undefined,
  });

  const response = await ask(`${gateway.url}/remote/pantry%20shelf`);

  expect(response.status).toBe(200);
  expect(response.headers.get("mcp-session-id")).toBe("session-1");
  expect(response.headers.get("x-internal")).toBeNull();
  expect(await response.json()).toEqual({ ok: true });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.body).toBe('{"ask":1}');
  expect(requests[0]?.headers).toMatchObject({
    "x-api-key": "pantry-key",
    "mcp-session-id": "session-1",
  });

  expect(requests[0]?.headers["authorization"]).toBeUndefined();
  expect(requests[0]?.headers["cookie"]).toBeUndefined();
  expect((await ask(`${gateway.url}/remote/cellar`)).status).toBe(404);
});

test("A refused token is refreshed once, and only for a server that signs in", async () => {
  const { url, requests } = await upstream(({ authorization }) =>
    authorization === "Bearer fresh" ? 200 : 401,
  );

  const tokens =
    (fresh: string) =>
    async (rejected = false) => ({ authorization: `Bearer ${rejected ? fresh : "stale"}` });

  const gateway = await open({
    remote: (name) => ({
      url,
      oauth: name !== "static",
      headers: tokens(name === "revoked" ? "stale" : "fresh"),
    }),
  });

  const sent = async (name: string) => {
    requests.length = 0;

    const { status } = await ask(`${gateway.url}/remote/${name}`);

    return { status, tokens: requests.map(({ headers }) => headers["authorization"]) };
  };

  expect(await sent("signed-in")).toEqual({
    status: 200,
    tokens: ["Bearer stale", "Bearer fresh"],
  });

  expect(requests.map(({ body }) => body)).toEqual(['{"ask":1}', '{"ask":1}']);
  expect(await sent("revoked")).toEqual({ status: 401, tokens: ["Bearer stale", "Bearer stale"] });
  expect(await sent("static")).toEqual({ status: 401, tokens: ["Bearer stale"] });
});

const secretCommand = {
  command: 'printf "key=%s" "$PANTRY_KEY"; printf "error=%s" "$PANTRY_KEY" >&2; exit 3',
  environment: { PANTRY_KEY: "pantry-secret-value" },
};

test("A command gets its credentials once, and its output hides them", async () => {
  const gateway = await open({
    redactor: async () => new Redactor([{ name: "PANTRY_KEY", value: "pantry-secret-value" }]),
  });

  const id = gateway.secretCommand(secretCommand);

  expect(await ran(script(scripts.command, gateway.url, id))).toEqual({
    output: "key=[hidden: PANTRY_KEY]",
    error: "error=[hidden: PANTRY_KEY]",
    code: 3,
  });

  const again = await ran(script(scripts.command, gateway.url, id));

  expect(again).toEqual({
    output: "",
    error: "Chef could not prepare this command.\n",
    code: 1,
  });
});

test("A command shows nothing when its output can't be redacted", async () => {
  const gateway = await open({
    redactor: async () => {
      throw new Error("The credentials are locked.");
    },
  });

  expect(
    await ran(script(scripts.command, gateway.url, gateway.secretCommand(secretCommand))),
  ).toEqual({
    output: "",
    error: "Chef could not hide the credentials in this command's output.\n",
    code: 1,
  });
});

test("A large output arrives whole", async () => {
  const gateway = await open({
    redactor: async () => new Redactor([{ name: "PANTRY_KEY", value: "pantry-secret-value" }]),
  });

  const id = gateway.secretCommand({
    command: `node -e 'process.stdout.write("soup ".repeat(200000) + process.env.PANTRY_KEY)'`,
    environment: { PANTRY_KEY: "pantry-secret-value" },
  });

  const { output, code } = await ran(script(scripts.command, gateway.url, id));

  expect(output.length).toBe(1_000_000 + "[hidden: PANTRY_KEY]".length);
  expect(output.endsWith("soup [hidden: PANTRY_KEY]")).toBe(true);
  expect(code).toBe(0);
});
