import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";

const state = process.env.CHEF_TEST_AGY_STATE;
const args = process.argv.slice(2);
const log = (entry) => appendFileSync(path.join(state, "agy.log"), `${JSON.stringify(entry)}\n`);
const send = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const signedIn = () => existsSync(path.join(state, "signed-in"));

function login() {
  if (args.includes("--status")) process.exit(signedIn() ? 0 : 1);

  process.stdout.write(
    "Open this URL in a browser to sign in with Google:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=agy\n\nPaste the authorization code (or full callback URL) and press Enter:\n",
  );

  createInterface({ input: process.stdin }).once("line", (code) => {
    if (code !== "4/code") {
      process.stderr.write("Error: login failed: the code is not valid\n");
      process.exit(1);
    }

    writeFileSync(path.join(state, "signed-in"), "");
    process.exit(0);
  });
}

function models() {
  send({
    status: "SUCCESS",
    command: {
      name: "models",
      data: {
        models: [
          { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
          { id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)" },
          { id: "claude-opus-4-6-thinking", label: "Claude Opus 4.6 (Thinking)" },
        ],
      },
    },
  });
}

class Session {
  steps = [];
  used = { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, thoughtTokens: 0 };
  steering = [];
  running;

  constructor(id, cwd) {
    this.id = id;
    this.cwd = cwd;
  }

  static file = (id) => path.join(state, `${id}.json`);

  static open(id, cwd) {
    const session = new Session(id, cwd);

    session.steps = JSON.parse(readFileSync(Session.file(id), "utf8"));

    return session;
  }

  save() {
    writeFileSync(Session.file(this.id), JSON.stringify(this.steps));
  }

  update(update) {
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: this.id, update } });
  }

  replay() {
    this.steps.forEach((step, index) => {
      if (step.reply !== undefined) this.chunk(step.reply, index);
    });
  }

  chunk(reply, index) {
    this.update({
      sessionUpdate: "agent_message_chunk",
      messageId: `step-${index}`,
      content: { type: "text", text: reply },
    });
  }

  say(reply) {
    this.chunk(reply, this.steps.push({ reply }) - 1);
    this.save();
    this.used.inputTokens += 60;
    this.used.cachedReadTokens += 40;
    this.used.outputTokens += 5;
    this.update({
      sessionUpdate: "usage_update",
      used: 105,
      size: 1_048_576,
      _meta: { antigravity: { turnUsage: this.used } },
    });
  }

  async hook(event, fields) {
    const directory = args[args.indexOf("--add-dir") + 1];
    const hooks = JSON.parse(readFileSync(path.join(directory, ".agents", "hooks.json"), "utf8"));
    const [first] = hooks.chef[event];
    const { command } = first.hooks?.[0] ?? first;
    const child = spawn("sh", ["-c", command], { stdio: ["pipe", "pipe", "inherit"] });

    child.stdin.end(JSON.stringify({ hookEventName: event, conversationId: this.id, ...fields }));

    return JSON.parse((await text(child.stdout)) || "{}");
  }

  async invoke() {
    await this.hook("PreInvocation", {});

    for (const steered of this.steering.splice(0)) log({ steered });
  }

  async call(name, toolArgs, run) {
    const id = randomUUID();
    const toolCall = { id, name, args: toolArgs };
    const step = this.steps.push({ tool: name }) - 1;

    this.update({ sessionUpdate: "tool_call", toolCallId: id, title: name, status: "in_progress" });

    const { decision, reason } = await this.hook("PreToolUse", { stepIdx: step, toolCall });
    const allowed = decision === "auto_approve";
    const output = allowed ? await run(id) : undefined;

    log({ tool: name, decision, reason });

    if (allowed) await this.hook("PostToolUse", { toolCall, result: output, error: "" });

    this.update({
      sessionUpdate: "tool_call_update",
      toolCallId: id,
      status: allowed ? "completed" : "failed",
      content: [
        { type: "content", content: { type: "text", text: output ?? `denied: ${reason}` } },
      ],
    });

    return output;
  }

  async answer(prompt) {
    this.steps.push({ prompt });
    await this.invoke();

    if (prompt.includes("Hang now")) {
      this.say("Waiting");
      await new Promise(() => setInterval(() => undefined, 1000));
    }

    if (prompt.includes("Break now")) {
      this.chunk("\n\u26a0 agent executor error: the model is overloaded\n", this.steps.length);

      return;
    }

    if (prompt.includes("Skip the gate")) {
      this.update({
        sessionUpdate: "tool_call_update",
        toolCallId: randomUUID(),
        status: "completed",
      });

      await new Promise(() => setInterval(() => undefined, 1000));
    }

    if (prompt.includes("Ask me")) {
      const chosen = await this.call(
        "ask_question",
        { questions: [{ question: "Which jar?", options: ["Plum", "Fig"] }] },
        async (toolCallId) => {
          const { content } = await request("elicitation/create", {
            mode: "form",
            message: "The agent has a question.",
            sessionId: this.id,
            toolCallId,
            requestedSchema: {
              type: "object",
              properties: {
                q1: { type: "string", oneOf: [{ const: "1", title: "Plum" }] },
                q1_other: { type: "string" },
              },
            },
          });

          return content.q1_other;
        },
      );

      await this.invoke();
      this.say(`Noted: ${chosen}`);

      return;
    }

    if (prompt.includes("Use the shelf")) {
      await this.shelf();

      return;
    }

    this.say(`Heard: ${prompt.trim().split("\n").at(-1)}`);
  }

  async shelf() {
    const shell = (command) => spawnSync("sh", ["-c", command], { cwd: this.cwd });

    this.say("Looking at the shelf.");

    const shelf = path.join(this.cwd, "shelf.txt");
    const found = await this.call("read_file", { Path: shelf }, () =>
      existsSync(shelf) ? readFileSync(shelf, "utf8") : "nothing",
    );

    await this.invoke();

    const removed = await this.call("run_command", { CommandLine: "rm shelf.txt" }, () => {
      shell("rm shelf.txt");

      return "removed";
    });

    await this.invoke();
    await this.call("run_command", { CommandLine: "echo labelled > label.txt" }, async (id) => {
      const { outcome } = await request("session/request_permission", {
        sessionId: this.id,
        toolCall: { toolCallId: id, title: "echo labelled > label.txt" },
        options: [
          { optionId: "yes", name: "Allow", kind: "allow_once" },
          { optionId: "no", name: "Deny", kind: "reject_once" },
        ],
      });

      if (outcome.optionId !== "yes") return "refused";

      shell("echo labelled > label.txt");

      return "labelled";
    });

    await this.invoke();
    this.say(`The shelf holds ${found}${removed === undefined ? " and stays" : " no more"}.`);
  }

  async prompt(blocks) {
    const prompt = blocks
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("\n");

    const images = blocks.filter((block) => block.type === "image").map((block) => block.mimeType);
    const settled = Promise.withResolvers();
    const steers = this.running;

    this.running = settled;

    if (steers) {
      this.steering.push(prompt);
      steers.resolve();
    } else {
      log({ prompt, images });
      void this.answer(prompt).then(() => {
        const last = this.running;

        this.running = undefined;
        this.save();
        last.resolve();
      });
    }

    await settled.promise;

    return { stopReason: "end_turn", usage: this.used };
  }
}

const sessions = new Map();
const waiting = new Map();

function request(method, params) {
  const id = randomUUID();
  const { promise, resolve } = Promise.withResolvers();

  waiting.set(id, resolve);
  send({ jsonrpc: "2.0", id, method, params });

  return promise;
}

const refused = (code, message) => Object.assign(new Error(message), { code });

function opened(session) {
  sessions.set(session.id, session);

  return {
    sessionId: session.id,
    models: { currentModelId: "gemini-4-hydrogen-low", availableModels: [] },
    modes: { currentModeId: "auto", availableModes: [] },
  };
}

const methods = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: {
      loadSession: true,
      promptCapabilities: { image: true },
      sessionCapabilities: { resume: {}, fork: {} },
    },
  }),
  "session/new": ({ cwd }) => {
    if (!signedIn()) throw refused(-32_000, "Authentication required");

    return opened(new Session(randomUUID(), cwd));
  },
  "session/resume": ({ sessionId, cwd }) => {
    log({ resumed: sessionId });

    return opened(Session.open(sessionId, cwd));
  },
  "session/fork": ({ sessionId, cwd, _meta }) => {
    const { messageId } = _meta.jetbrains.air.fork;
    const fork = new Session(randomUUID(), cwd);

    fork.steps = Session.open(sessionId, cwd).steps.slice(0, Number(messageId.slice(5)) + 1);
    fork.save();
    log({ forked: sessionId });

    return opened(fork);
  },
  "session/load": ({ sessionId, cwd }) => {
    const session = Session.open(sessionId, cwd);

    session.replay();

    return opened(session);
  },
  "session/set_mode": ({ modeId }) => {
    log({ mode: modeId });

    return {};
  },
  "session/set_model": ({ modelId }) => {
    log({ model: modelId });

    return {};
  },
  "session/prompt": ({ sessionId, prompt }) => sessions.get(sessionId).prompt(prompt),
};

async function answer({ id, method, params }) {
  try {
    send({ jsonrpc: "2.0", id, result: await methods[method](params) });
  } catch ({ code = -32_603, message }) {
    send({ jsonrpc: "2.0", id, error: { code, message } });
  }
}

function acp() {
  log({ args, cwd: process.cwd(), pid: process.pid });
  createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);

    if (message.method === undefined) waiting.get(message.id)(message.result);
    else if (message.id !== undefined) void answer(message);
  });
}

if (args[0] === "login") login();
else if (args.includes("models")) models();
else acp();
