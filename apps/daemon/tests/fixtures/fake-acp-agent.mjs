#!/usr/bin/env node
import { appendFileSync } from "node:fs";

const [subcommand, ...flags] = process.argv.slice(2);

if (subcommand !== "acp") {
  process.stderr.write(`fake-acp-agent: expected the acp subcommand, got ${subcommand}\n`);
  process.exit(64);
}

const flag = (name) => flags.includes(`--${name}`);

const log = (entry) => {
  if (process.env.CHEF_TEST_ACP_LOG)
    appendFileSync(process.env.CHEF_TEST_ACP_LOG, `${JSON.stringify(entry)}\n`);
};

log({ pid: process.pid, argv: process.argv.slice(2) });

const send = (...messages) =>
  process.stdout.write(messages.map((message) => `${JSON.stringify(message)}\n`).join(""));

const respond = (id, result) => ({ jsonrpc: "2.0", id, result });

const update = (sessionId, value) => ({
  jsonrpc: "2.0",
  method: "session/update",
  params: { sessionId, update: value },
});

const text = (sessionId, value) =>
  update(sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: value },
  });

const pending = new Map();
let cancelled = Promise.withResolvers();
let requests = 0;

function ask(method, params) {
  const id = `agent-${++requests}`;
  const answer = Promise.withResolvers();

  pending.set(id, answer.resolve);
  send({ jsonrpc: "2.0", id, method, params });

  return answer.promise;
}

async function prompt(id, { sessionId, prompt: blocks }) {
  cancelled = Promise.withResolvers();
  const steps = JSON.parse(blocks.find((block) => block.type === "text").text);
  const images = blocks.filter((block) => block.type === "image").length;

  if (images) send(text(sessionId, `images:${images}`));

  for (const step of steps) {
    if (step.update) send(update(sessionId, step.update));

    if (step.permission) {
      const answer = await ask("session/request_permission", { sessionId, ...step.permission });
      const outcome = answer.result?.outcome;

      send(
        text(
          sessionId,
          `permission:${outcome?.outcome === "selected" ? outcome.optionId : outcome?.outcome}`,
        ),
      );
    }

    if (step.burst)
      return send(
        ...Array.from({ length: step.burst }, (_, index) => text(sessionId, `${index},`)),
        respond(id, { stopReason: "end_turn" }),
      );

    if (step.waitForCancel) {
      await cancelled.promise;

      return send(respond(id, { stopReason: "cancelled" }));
    }

    if (step.ignoreCancel) return new Promise(() => undefined);

    if (step.crash) {
      process.stderr.write(step.crash.stderr);
      process.exit(step.crash.code);
    }

    if (step.error) return send({ jsonrpc: "2.0", id, error: step.error });
    if (step.stop) return send(respond(id, { stopReason: step.stop }));
  }

  send(respond(id, { stopReason: "end_turn" }));
}

function handle(message) {
  log(message);

  if (message.id !== undefined && !message.method) {
    pending.get(message.id)?.(message);
    pending.delete(message.id);

    return;
  }

  const { id, method, params } = message;

  switch (method) {
    case "initialize":
      if (flag("silent")) return;

      return send(
        respond(id, {
          protocolVersion: flag("protocol-2") ? 2 : 1,
          agentInfo: { name: "fake-acp", version: "1.0.0" },
          authMethods: [],
          agentCapabilities: {
            loadSession: flag("load-session"),
            promptCapabilities: { image: flag("images") },
          },
        }),
      );
    case "session/new":
      return send(
        respond(id, { sessionId: "fake-session-1" }),
        update("fake-session-1", {
          sessionUpdate: "available_commands_update",
          availableCommands: [],
        }),
      );
    case "session/load":
      return send(
        update(params.sessionId, {
          sessionUpdate: "user_message_chunk",
          content: { type: "text", text: "earlier prompt" },
        }),
        text(params.sessionId, "replayed history"),
        respond(id, {}),
      );
    case "session/prompt":
      return void prompt(id, params);
    case "session/cancel":
      return cancelled.resolve();
    default:
      if (id !== undefined)
        send({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
  }
}

let buffer = "";

process.stdin.setEncoding("utf8");

process.stdin.on("data", (chunk) => {
  buffer += chunk;

  for (let index = buffer.indexOf("\n"); index >= 0; index = buffer.indexOf("\n")) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);

    if (line.trim()) handle(JSON.parse(line));
  }
});
