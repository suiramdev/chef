#!/usr/bin/env node
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const [logFile, label = "echo-fixture"] = process.argv.slice(2);

const record = (entry) => {
  if (logFile) appendFileSync(logFile, `${JSON.stringify({ ...entry, pid: process.pid })}\n`);
};

const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

const tools = [
  {
    name: "echo",
    description: "Repeats the text, followed by the secret this server was started with.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
  },
];

// SAFETY: opt-in hooks for tests that need a deterministic connection order. MCP_WAIT_FOR="<when>:<until>" holds initialize until the file <until> exists, but only if the file <when> exists then; MCP_LISTED_FILE is created once tools/list was answered; MCP_INSTRUCTIONS becomes the server's instructions.
const [waitWhen, waitUntil] = (process.env.MCP_WAIT_FOR ?? "").split(":");

const waitForFile = async (file) => {
  while (!existsSync(file)) await delay(10);
};

const handlers = new Map([
  [
    "initialize",
    async (params) => {
      if (waitWhen && waitUntil && existsSync(waitWhen)) await waitForFile(waitUntil);

      const result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: label, version: "1.0.0" },
      };

      if (process.env.MCP_INSTRUCTIONS) result.instructions = process.env.MCP_INSTRUCTIONS;

      return result;
    },
  ],
  ["ping", () => ({})],
  ["tools/list", () => ({ tools })],
  [
    "tools/call",
    (params) => {
      record({ event: "call", tool: params.name, arguments: params.arguments ?? {} });

      return {
        content: [
          {
            type: "text",
            text: `echo:${params.arguments?.text ?? ""} secret:${process.env.MCP_SECRET ?? "(unset)"}`,
          },
        ],
      };
    },
  ],
]);

record({ event: "start" });

const lines = createInterface({ input: process.stdin });

lines.on("line", async (line) => {
  if (!line.trim()) return;

  const message = JSON.parse(line);

  if (message.id === undefined || message.id === null) return;

  const handler = handlers.get(message.method);

  send(
    handler
      ? { id: message.id, result: await handler(message.params ?? {}) }
      : { id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } },
  );

  if (message.method === "tools/list" && process.env.MCP_LISTED_FILE)
    writeFileSync(process.env.MCP_LISTED_FILE, String(process.pid));
});

lines.on("close", () => process.exit(0));
