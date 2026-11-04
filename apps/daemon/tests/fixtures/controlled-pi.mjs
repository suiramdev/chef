#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

if (process.argv.includes("--version")) {
  console.log(process.env.CHEF_PI_VERSION ?? "1.3.0");
  process.exit(0);
}

if (process.env.CHEF_PI_RPC === "refuse") {
  console.error("Unknown option: --mode");
  process.exit(1);
}

const reportedVersion = process.env.CHEF_PI_VERSION ?? "1.3.0";
const versionMatch = /(\d+)\.(\d+)\.(\d+)/.exec(reportedVersion);
const major = versionMatch ? Number(versionMatch[1]) : 1;
const minor = versionMatch ? Number(versionMatch[2]) : 3;
const supportsNoApprove = major >= 1 || (major === 0 && minor >= 79);

if (process.argv.includes("--no-approve") && !supportsNoApprove) {
  console.error("Unknown option: --no-approve");
  process.exit(1);
}

const log = (entry) => {
  if (process.env.CHEF_PI_LOG)
    appendFileSync(process.env.CHEF_PI_LOG, `${JSON.stringify(entry)}\n`);
};

log({ argv: process.argv.slice(2), cwd: process.cwd(), pid: process.pid });

const write = (record) => process.stdout.write(`${JSON.stringify(record)}\n`);

const session = {
  file: `${process.cwd()}/controlled-pi-session.jsonl`,
  id: "controlled-session",
  model: { provider: "controlled", id: "model" },
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
};

const models = [
  {
    id: "model",
    name: "Controlled Model",
    provider: "controlled",
    reasoning: true,
    input: ["text", "image"],
    thinkingLevelMap: { xhigh: "xhigh", minimal: null },
  },
  { id: "plain", provider: "other", reasoning: false, input: ["text"] },
];

const silent = new Set((process.env.CHEF_PI_SILENT ?? "").split(",").filter(Boolean));
const statsDelayMs = Number(process.env.CHEF_PI_STATS_DELAY_MS ?? 0);
const waiting = new Map();
let running = false;

const until = (key) => new Promise((resolve) => waiting.set(key, resolve));

const wake = (key, value) => {
  const resume = waiting.get(key);

  waiting.delete(key);
  resume?.(value);
};

async function run(scenario) {
  running = true;

  for (const step of scenario.steps ?? []) {
    if (step.await === "extension_ui_response") {
      const response = await until(`ui:${step.id}`);

      write({
        type: "message_update",
        assistantMessageEvent: {
          type: "text_delta",
          contentIndex: 0,
          delta: `extension answered ${JSON.stringify(response)}`,
        },
      });
    } else if (step.await === "abort") {
      await until("abort");

      if (step.delayMs) await new Promise((resolve) => setTimeout(resolve, step.delayMs));

      write({
        type: "message_end",
        message: {
          role: "assistant",
          provider: "controlled",
          model: "model",
          stopReason: "aborted",
        },
      });

      write({ type: "agent_end", messages: [], willRetry: false });
      write({ type: "agent_settled", aborted: true });
      running = false;
      wake("settled");

      return;
    } else if (step.exit !== undefined) {
      process.stderr.write(step.stderr ?? "");
      process.exit(step.exit);
    } else write(step);
  }

  for (const [key, value] of Object.entries(scenario.usage ?? {})) session.usage[key] += value;

  if (scenario.settle !== false) {
    write({ type: "agent_end", messages: [], willRetry: false });
    write({ type: "agent_settled", aborted: false });
  }

  running = false;
}

const handlers = {
  get_state: () => ({
    sessionId: session.id,
    sessionFile: session.file,
    model: { ...session.model, name: "Controlled Model" },
    thinkingLevel: "off",
    isStreaming: running,
  }),
  get_available_models: () => ({ models }),
  get_session_stats: () => ({
    sessionFile: session.file,
    sessionId: session.id,
    tokens: {
      input: session.usage.input,
      output: session.usage.output,
      cacheRead: session.usage.cacheRead,
      cacheWrite: session.usage.cacheWrite,
      total: session.usage.input + session.usage.output,
    },
    cost: session.usage.cost,
  }),
  switch_session: (command) => {
    if (command.sessionPath.endsWith("missing.jsonl"))
      throw new Error("Session cwd does not exist");

    session.file = command.sessionPath;
    session.id = `resumed-${command.sessionPath.split("/").at(-1)}`;

    return { cancelled: command.sessionPath.endsWith("cancelled.jsonl") };
  },
  set_model: (command) => {
    const model = models.find(
      (entry) => entry.provider === command.provider && entry.id === command.modelId,
    );

    if (!model) throw new Error(`Model not found: ${command.provider}/${command.modelId}`);
    session.model = { provider: model.provider, id: model.id };

    return model;
  },
  set_thinking_level: () => undefined,
  steer: () => ({ disposition: "queued" }),
  follow_up: () => ({ disposition: "queued" }),
};

async function handle(command) {
  log(command);

  if (silent.has(command.type)) return;

  if (command.type === "get_session_stats" && statsDelayMs > 0)
    await new Promise((resolve) => setTimeout(resolve, statsDelayMs));

  if (command.type === "extension_ui_response") return wake(`ui:${command.id}`, command);

  if (command.type === "abort") {
    if (running) {
      const settled = until("settled");

      wake("abort");
      await settled;
    }

    return write({ id: command.id, type: "response", command: "abort", success: true });
  }

  if (command.type === "prompt") {
    const scenario = JSON.parse(
      command.message.split(/\n\n(?:User prompt|Delegated mission):\n/).at(-1),
    );

    if (scenario.promptError)
      return write({
        id: command.id,
        type: "response",
        command: "prompt",
        success: false,
        error: scenario.promptError,
      });

    write({
      id: command.id,
      type: "response",
      command: "prompt",
      success: true,
      data: { disposition: scenario.disposition ?? "started" },
    });

    if (scenario.disposition !== "handled") await run(scenario);

    return;
  }

  const handler = handlers[command.type];

  if (!handler)
    return write({
      id: command.id,
      type: "response",
      command: command.type,
      success: false,
      error: `Unknown command: ${command.type}`,
    });

  try {
    const data = handler(command);
    const response = { id: command.id, type: "response", command: command.type, success: true };

    if (data !== undefined) response.data = data;
    write(response);
  } catch (error) {
    write({
      id: command.id,
      type: "response",
      command: command.type,
      success: false,
      error: error.message,
    });
  }
}

const decoder = new StringDecoder("utf8");
let buffer = "";

process.stdin.on("data", (chunk) => {
  buffer += decoder.write(chunk);

  for (let newline = buffer.indexOf("\n"); newline !== -1; newline = buffer.indexOf("\n")) {
    const line = buffer.slice(0, newline);

    buffer = buffer.slice(newline + 1);

    if (line.trim()) void handle(JSON.parse(line));
  }
});

process.stdin.on("end", () => process.exit(0));
