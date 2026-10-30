#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import readline from "node:readline";

import { Schema, SchemaTransformation } from "effect";

if (process.argv.includes("--version")) {
  console.log("2.1.228 (Claude Code controlled CLI)");
  process.exit(0);
}

const JsonValue = Schema.suspend(() =>
  Schema.Union([
    Schema.String,
    Schema.Number,
    Schema.Boolean,
    Schema.Null,
    Schema.Array(JsonValue),
    Schema.Record(Schema.String, JsonValue),
  ]),
);

const JsonObject = Schema.Record(Schema.String, JsonValue);

const WireStep = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("control_request"),
    request_id: Schema.String,
    request: JsonObject,
  }),
  Schema.StructWithRest(
    Schema.Struct({
      type: Schema.Literals(["stream_event", "assistant", "user", "tool_progress", "system"]),
    }),
    [JsonObject],
  ),
]);

const Scenario = Schema.Struct({
  steps: Schema.Array(WireStep),
  holdOpen: Schema.optional(Schema.Boolean),
  decision: Schema.optional(Schema.Literals(["allow", "deny"])),
  concurrent: Schema.optional(Schema.Boolean),
  result: Schema.optional(JsonObject),
  later: Schema.optional(Schema.Array(WireStep)),
});

const Prompt = Schema.Struct({ prompt: Schema.String });

const PromptContent = Schema.Union([
  Schema.String.pipe(
    Schema.decodeTo(
      Prompt,
      SchemaTransformation.transform({
        decode: (prompt) => ({ prompt }),
        encode: ({ prompt }) => prompt,
      }),
    ),
  ),
  Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })).pipe(
    Schema.decodeTo(
      Prompt,
      SchemaTransformation.transform({
        decode: (blocks) => ({
          prompt: blocks
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("\n"),
        }),
        encode: ({ prompt }) => [{ type: "text", text: prompt }],
      }),
    ),
  ),
]);

const IncomingMessage = Schema.Union([
  Schema.Struct({ type: Schema.Literal("control_request"), request_id: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("control_response"),
    response: Schema.Struct({
      subtype: Schema.Literals(["success", "error"]),
      request_id: Schema.String,
      response: Schema.optional(
        Schema.Struct({ behavior: Schema.optional(Schema.Literals(["allow", "deny"])) }),
      ),
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("user"),
    message: Schema.Struct({ content: PromptContent }),
  }),
  Schema.Struct({
    type: Schema.Literals(["keep_alive", "control_cancel_request", "update_environment_variables"]),
  }),
]);

const resumed = process.argv.find((argument) => argument.startsWith("--resume="));
const forkedAt = process.argv.find((argument) => argument.startsWith("--resume-session-at="));

if (process.argv.includes("--fork-session") && (!resumed || !forkedAt)) {
  process.stderr.write("A forked session must resume at a checkpoint.\n");
  process.exit(1);
}

const sessionId =
  resumed && !process.argv.includes("--fork-session")
    ? resumed.slice("--resume=".length)
    : randomUUID();

const pending = new Map();

const output = (message) =>
  process.stdout.write(
    JSON.stringify({ uuid: randomUUID(), session_id: sessionId, ...message }) + "\n",
  );

function complete(structured_output, result = {}) {
  output({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "Controlled CLI turn finished.",
    structured_output,
    duration_ms: 1,
    duration_api_ms: 0,
    num_turns: 1,
    stop_reason: "end_turn",
    total_cost_usd: 0,
    usage: { input_tokens: 0, output_tokens: 0 },
    modelUsage: {},
    permission_denials: [],
    ...result,
  });
}

async function run(message) {
  const prompt = message.message.content.prompt;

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

  if (prompt.includes("CHEF_TITLE_REQUEST\n")) {
    complete({ title: "Controlled conversation", branch: "controlled-change" });

    return;
  }

  const scenario = Schema.decodeUnknownSync(Schema.fromJsonString(Scenario))(
    prompt.split(/\n\n(?:User prompt|Delegated task):\n/).at(-1),
  );

  const expectDecision = (response) => {
    if (response.subtype !== "success" || response.response?.behavior !== scenario.decision)
      throw new Error("The official SDK returned an unexpected permission decision.");
  };

  const play = async (steps) => {
    const answers = [];

    for (const step of steps) {
      if (step.type === "control_request") {
        const answer = new Promise((resolve) => pending.set(step.request_id, resolve));

        output(step);

        if (step.request.subtype !== "can_use_tool") await answer;
        else if (scenario.concurrent) answers.push(answer);
        else expectDecision(await answer);
      } else output(step);
    }

    for (const response of await Promise.all(answers)) expectDecision(response);
  };

  await play(scenario.steps);

  if (scenario.holdOpen) return;
  complete(undefined, scenario.result);

  if (scenario.later) {
    await play(scenario.later);
    complete();
  }
}

const input = readline.createInterface({ input: process.stdin });

input.on("line", (line) => {
  if (!line.trim()) return;

  const message = Schema.decodeUnknownSync(Schema.fromJsonString(IncomingMessage))(line);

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
