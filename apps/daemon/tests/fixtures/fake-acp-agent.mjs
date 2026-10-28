#!/usr/bin/env node
import { appendFileSync } from "node:fs";

const [subcommand, ...argvFlags] = process.argv.slice(2);

if (subcommand === "--version") {
  if (process.env.FAKE_ACP_NO_VERSION) process.exit(1);

  process.stdout.write("fake-acp 1.0.0\n");
  process.exit(0);
}

if (subcommand !== "acp") {
  process.stderr.write(`fake-acp-agent: expected the acp subcommand, got ${subcommand}\n`);
  process.exit(64);
}

const flags = [...argvFlags, ...(process.env.CHEF_TEST_ACP_FLAGS ?? "").split(" ").filter(Boolean)];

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

const modelChoices = [
  { value: "fake/alpha", name: "Alpha", description: "Fake provider" },
  { value: "fake/beta", name: "Beta" },
];

let currentModel = "fake/alpha";

const modelOption = () => ({
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: currentModel,
  options: modelChoices,
});

const sessionModels = () => {
  if (flag("models-config"))
    return {
      configOptions: [
        {
          id: "mode",
          name: "Mode",
          category: "mode",
          type: "select",
          currentValue: "default",
          options: [{ value: "default", name: "Default" }],
        },
        modelOption(),
      ],
    };

  if (flag("models-legacy"))
    return {
      models: {
        currentModelId: currentModel,
        availableModels: modelChoices.map(({ value, name, description }) => ({
          modelId: value,
          name,
          description,
        })),
      },
    };

  return {};
};

const unknownModel = (id, value) => ({
  jsonrpc: "2.0",
  id,
  error: { code: -32602, message: `Unknown model: ${value}` },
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
  const prompted = blocks.find((block) => block.type === "text").text;
  const steps = prompted.startsWith("[")
    ? JSON.parse(prompted)
    : process.env.FAKE_ACP_LEAK_ON_PROMPT
      ? [{ leakEnv: "FAKE_ACP_SECRET" }]
      : process.env.FAKE_ACP_REPLY_ENV
        ? [{ echoEnv: process.env.FAKE_ACP_REPLY_ENV }]
        : [
            {
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: "fake-acp reply" },
              },
            },
          ];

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

    if (step.echoEnv) send(text(sessionId, `${step.echoEnv}=${process.env[step.echoEnv]}`));

    if (step.leakEnv) {
      process.stderr.write(`dumping ${process.env[step.leakEnv]}\n`);
      process.exit(5);
    }

    if (step.errorLeakingEnv)
      return send({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: `Bad key ${process.env[step.errorLeakingEnv]}` },
      });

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

      if (flag("leak-env")) {
        process.stderr.write(`no ACP for ${process.env.FAKE_ACP_SECRET}\n`);
        process.exit(3);
      }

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
      if (flag("silent-session")) return;

      if (flag("auth-required"))
        return send({
          jsonrpc: "2.0",
          id,
          error: { code: -32000, message: "Authentication required" },
        });

      return send(
        respond(id, { sessionId: "fake-session-1", ...sessionModels() }),
        update("fake-session-1", {
          sessionUpdate: "available_commands_update",
          availableCommands: [],
        }),
      );
    case "session/load":
      if (flag("silent-session")) return;

      return send(
        update(params.sessionId, {
          sessionUpdate: "user_message_chunk",
          content: { type: "text", text: "earlier prompt" },
        }),
        text(params.sessionId, "replayed history"),
        respond(id, sessionModels()),
      );
    case "session/set_config_option":
      if (!modelChoices.some((choice) => choice.value === params.value))
        return send(unknownModel(id, params.value));

      currentModel = params.value;

      return send(respond(id, { configOptions: [modelOption()] }));
    case "session/set_model":
      if (!modelChoices.some((choice) => choice.value === params.modelId))
        return send(unknownModel(id, params.modelId));

      currentModel = params.modelId;

      return send(respond(id, {}));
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
