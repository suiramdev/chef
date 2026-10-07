#!/usr/bin/env node
// A credential-free CLI transport fixture, not a real Claude generation or authentication smoke.
import { randomUUID } from "node:crypto";
import readline from "node:readline";

import { Schema } from "effect";

const JsonValue = Schema.suspend(() =>
  Schema.Union(
    Schema.String,
    Schema.Number,
    Schema.Boolean,
    Schema.Null,
    Schema.Array(JsonValue),
    Schema.Record({ key: Schema.String, value: JsonValue }),
  ),
);

const JsonObject = Schema.Record({ key: Schema.String, value: JsonValue });

const WireStep = Schema.Union(
  Schema.Struct({
    type: Schema.Literal("control_request"),
    request_id: Schema.String,
    request: JsonObject,
  }),
  Schema.Struct({
    type: Schema.Literal("stream_event", "assistant", "user", "tool_progress", "rate_limit_event"),
  }).pipe(Schema.extend(JsonObject)),
);

const Scenario = Schema.Struct({
  steps: Schema.Array(WireStep),
  holdOpen: Schema.optional(Schema.Boolean),
  decision: Schema.optional(Schema.Literal("allow", "deny")),
  failure: Schema.optional(Schema.NonEmptyString),
});

const Prompt = Schema.Struct({ prompt: Schema.String });

const PromptContent = Schema.Union(
  Schema.String.pipe(
    Schema.transform(Prompt, {
      strict: true,
      decode: (prompt) => ({ prompt }),
      encode: ({ prompt }) => prompt,
    }),
  ),
  Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })).pipe(
    Schema.transform(Prompt, {
      strict: true,
      decode: (blocks) => ({
        prompt: blocks
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("\n"),
      }),
      encode: ({ prompt }) => [{ type: "text", text: prompt }],
    }),
  ),
);

const IncomingMessage = Schema.Union(
  Schema.Struct({ type: Schema.Literal("control_request"), request_id: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("control_response"),
    response: Schema.Struct({
      subtype: Schema.Literal("success", "error"),
      request_id: Schema.String,
      response: Schema.optional(Schema.Struct({ behavior: Schema.Literal("allow", "deny") })),
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("user"),
    message: Schema.Struct({ content: PromptContent }),
  }),
  Schema.Struct({
    type: Schema.Literal("keep_alive", "control_cancel_request", "update_environment_variables"),
  }),
);

const sessionId = randomUUID();
const pending = new Map();

const output = (message) =>
  process.stdout.write(
    JSON.stringify({ uuid: randomUUID(), session_id: sessionId, ...message }) + "\n",
  );

function complete(failure) {
  output({
    type: "result",
    subtype: failure ? "error_during_execution" : "success",
    is_error: Boolean(failure),
    ...(failure ? { errors: [failure] } : { result: "Controlled CLI turn finished." }),
    duration_ms: 1,
    duration_api_ms: 0,
    num_turns: 1,
    stop_reason: "end_turn",
    total_cost_usd: 0,
    usage: { input_tokens: 0, output_tokens: 0 },
    modelUsage: {},
    permission_denials: [],
  });
}

async function run(message) {
  const scenario = Schema.decodeUnknownSync(Schema.parseJson(Scenario))(
    message.message.content.prompt,
  );

  output({
    type: "system",
    subtype: "init",
    cwd: process.cwd(),
    tools: [],
    mcp_servers: [],
    model: "controlled-cli",
    permissionMode: "default",
    slash_commands: [],
    apiKeySource: "none",
    claude_code_version: "controlled-cli",
    output_style: "default",
    agents: [],
    skills: [],
    plugins: [],
  });

  for (const step of scenario.steps) {
    if (step.type === "control_request") {
      // Install the waiter before publishing the request; SDK responses may be immediate.
      const answer = new Promise((resolve) => pending.set(step.request_id, resolve));

      output(step);

      const response = await answer;

      if (response.subtype !== "success" || response.response?.behavior !== scenario.decision)
        throw new Error("The official SDK returned an unexpected permission decision.");
    } else output(step);
  }

  if (!scenario.holdOpen) complete(scenario.failure);
}

const input = readline.createInterface({ input: process.stdin });

input.on("line", (line) => {
  if (!line.trim()) return;

  const message = Schema.decodeUnknownSync(Schema.parseJson(IncomingMessage))(line);

  if (message.type === "control_request") {
    output({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: message.request_id,
        response: {
          commands: [],
          output_style: "default",
          available_output_styles: ["default"],
          models: [],
          account: {},
        },
      },
    });
  } else if (message.type === "control_response") {
    const resolve = pending.get(message.response.request_id);

    pending.delete(message.response.request_id);
    resolve?.(message.response);
  } else if (message.type === "user") {
    void run(message).catch((error) => {
      process.stderr.write(String(error) + "\n");
      process.exitCode = 1;
      input.close();
      process.stdin.destroy();
    });
  }
});
