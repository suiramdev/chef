#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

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

const handlers = new Map([
  [
    "initialize",
    (params) => ({
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: label, version: "1.0.0" },
    }),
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

lines.on("line", (line) => {
  if (!line.trim()) return;

  const message = JSON.parse(line);

  if (message.id === undefined || message.id === null) return;

  const handler = handlers.get(message.method);

  send(
    handler
      ? { id: message.id, result: handler(message.params ?? {}) }
      : { id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } },
  );
});

lines.on("close", () => process.exit(0));
