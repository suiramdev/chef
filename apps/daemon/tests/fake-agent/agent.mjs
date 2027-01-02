#!/usr/bin/env node
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const modelUrl = process.env.FAKE_MODEL_URL;
const store = join(process.env.HOME, "fake-agent-sessions");
const permissions = JSON.parse(process.env.OPENCODE_PERMISSION ?? "{}");
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}");

const builtins = ["read", "edit", "write", "bash", "grep", "glob"]
  .filter((name) => permissions[name === "write" ? "edit" : name] !== "deny")
  .map((name) => ({ name, description: name }));

const readOnly = permissions.edit === "deny";
const sessionLog = process.env.FAKE_AGENT_LOG;
const holdFile = process.env.FAKE_AGENT_HOLD;
const logs = sessionLog !== undefined && !readOnly;
const processId = randomUUID();
let workspace;

const record = (event) => {
  if (logs) appendFileSync(sessionLog, `${event} ${processId}\n`);
};

const sessions = new Map();
const waiting = new Map();
let requests = 0;

const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

const notify = (sessionId, update) =>
  send({ method: "session/update", params: { sessionId, update } });

const ask = (method, params) => {
  const id = `agent-${++requests}`;
  const answer = Promise.withResolvers();

  waiting.set(id, answer);
  send({ id, method, params });

  return answer.promise;
};

const post = async (url, body, signal) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });

  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .at(-1);

  return JSON.parse(data ? data.slice(6) : text);
};

const mcp = async ({ url }, method, params, signal) =>
  (await post(url, { jsonrpc: "2.0", id: 1, method, params }, signal)).result;

const { models } = await post(modelUrl, { type: "models" });

const optionsOf = (session) => {
  const efforts = models.find(({ id }) => id === session.model)?.efforts ?? [];

  return [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: session.model,
      options: models.map(({ id, name }) => ({ value: id, name })),
    },
    ...(efforts.length > 0
      ? [
          {
            id: "effort",
            name: "Effort",
            category: "thought_level",
            type: "select",
            currentValue: session.effort ?? efforts[0],
            options: efforts.map((value) => ({ value, name: value })),
          },
        ]
      : []),
  ];
};

const fileOf = (id) => join(store, `${id}.json`);

const save = ({ id, messages }) => {
  mkdirSync(store, { recursive: true });
  writeFileSync(fileOf(id), JSON.stringify(messages));
};

const open = async (id, messages, params) => {
  if (logs && holdFile && existsSync(holdFile)) {
    record("held");

    while (existsSync(holdFile)) await delay(20);
  }

  if (workspace === undefined) {
    workspace = params.cwd;
    record(`start ${workspace}`);
  }

  const chef = config.mcp?.chef;
  const session = {
    id,
    messages,
    cwd: params.cwd,
    chef,
    system: [
      params.systemPrompt?.content.map(({ text }) => text).join("\n") ?? "",
      existsSync(join(params.cwd, "AGENTS.md")) && !readOnly
        ? readFileSync(join(params.cwd, "AGENTS.md"), "utf8")
        : "",
    ].join("\n"),
    model: models[0].id,
    effort: undefined,
    steering: [],
    running: undefined,
  };

  for (const { configId, value } of params.configOptions ?? [])
    if (configId === "model") session.model = value;

  sessions.set(id, session);

  return { sessionId: id, configOptions: optionsOf(session) };
};

const kinds = {
  bash: "execute",
  read: "read",
  edit: "edit",
  write: "edit",
  grep: "search",
  find: "search",
  ls: "search",
};

const run = (command, cwd, signal) =>
  new Promise((done) => {
    execFile("/bin/sh", ["-c", command], { cwd, signal }, (error, stdout, stderr) =>
      done({ text: `${stdout}${stderr}`, isError: error !== null }),
    );
  });

const builtin = async (name, args, { cwd }, signal) => {
  const path = resolve(cwd, args.path ?? ".");

  switch (name) {
    case "bash":
      return run(args.command, cwd, signal);
    case "read":
      return { text: readFileSync(path, "utf8"), isError: false };
    case "write":
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, args.content);

      return { text: `Wrote ${args.path}`, isError: false };
    case "edit": {
      let text = readFileSync(path, "utf8");

      for (const { oldText, newText } of args.edits) {
        if (!text.includes(oldText)) throw new Error(`${args.path} doesn't contain that text.`);
        text = text.replace(oldText, () => newText);
      }

      writeFileSync(path, text);

      return { text: `Edited ${args.path}`, isError: false };
    }
    case "grep":
      return run(`grep -rn -- '${args.pattern}' '${path}'`, cwd, signal);
    case "find":
    case "ls":
      return run(`find '${path}'`, cwd, signal);
    default:
      return { text: `There is no tool named ${name}.`, isError: true };
  }
};

const callTool = async (session, tools, { id, name, arguments: args }, signal) => {
  const own = tools.some((tool) => tool.name === name);
  const shown = own ? `chef_${name}` : name;
  const activity = { toolCallId: id, title: shown, kind: kinds[name] ?? "other", rawInput: args };

  notify(session.id, { sessionUpdate: "tool_call", ...activity, status: "pending" });

  let result;

  try {
    if (own) {
      notify(session.id, {
        sessionUpdate: "tool_call_update",
        ...activity,
        status: "in_progress",
      });

      const answered = await mcp(
        session.chef,
        "tools/call",
        { name, arguments: args, _meta: { "claudecode/toolUseId": id } },
        signal,
      );

      result = {
        text: answered.content.map(({ text }) => text).join("\n"),
        isError: answered.isError,
        ends: answered._meta?.["chef/endsTurn"] === true,
      };
    } else {
      const { outcome } = await ask("session/request_permission", {
        sessionId: session.id,
        toolCall: activity,
        options: [
          { optionId: "once", name: "Allow", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      });

      if (signal.aborted) return undefined;

      if (outcome.optionId === "once") {
        notify(session.id, {
          sessionUpdate: "tool_call_update",
          ...activity,
          status: "in_progress",
        });

        result = await builtin(name, args, session, signal);
      } else result = { text: "The user refused this tool call.", isError: true, refused: true };
    }
  } catch (cause) {
    result = { text: cause.message, isError: true };
  }

  notify(session.id, {
    sessionUpdate: "tool_call_update",
    ...activity,
    status: result.isError ? "failed" : "completed",
    content: [{ type: "content", content: { type: "text", text: result.text } }],
  });

  session.messages.push({
    role: "toolResult",
    toolCallId: id,
    toolName: name,
    content: [{ type: "text", text: result.text }],
    isError: result.isError === true,
  });

  return result;
};

const userMessage = (prompt) => ({
  role: "user",
  content: prompt.map((part) =>
    part.type === "image"
      ? { type: "image", data: part.data, mimeType: part.mimeType }
      : { type: "text", text: part.text ?? "" },
  ),
});

const turn = async (session, prompt, signal) => {
  const usage = { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 };

  session.messages.push(userMessage(prompt));

  const { tools = [] } = session.chef
    ? await mcp(session.chef, "tools/list", {}, signal)
    : { tools: [] };

  for (;;) {
    session.messages.push(...session.steering.splice(0, 1).map(userMessage));

    const message = await post(
      modelUrl,
      {
        type: "respond",
        sessionId: session.id,
        systemPrompt: session.system,
        messages: session.messages,
        tools: [...builtins, ...tools],
        model: session.model,
        effort: session.effort === "default" ? undefined : session.effort,
        apiKey: process.env.OPENROUTER_API_KEY,
      },
      signal,
    );

    if (message.failure)
      throw Object.assign(new Error(message.failure.message), {
        code: message.failure.code,
        data: message.failure.data,
      });

    usage.inputTokens += message.usage?.input ?? 10;
    usage.outputTokens += message.usage?.output ?? 5;
    session.messages.push({ role: "assistant", content: message.content });

    const messageId = randomUUID();
    const calls = [];

    for (const part of message.content) {
      if (part.type === "toolCall") calls.push(part);
      else {
        const thinking = part.type === "thinking";
        const text = thinking ? part.thinking : part.text;

        for (let at = 0; at < text.length; at += message.chunk)
          notify(session.id, {
            sessionUpdate: thinking ? "agent_thought_chunk" : "agent_message_chunk",
            messageId,
            content: { type: "text", text: text.slice(at, at + message.chunk) },
          });
      }
    }

    let ended = false;

    const delegates = calls.length > 1 && calls.every(({ name }) => name === "run_subagents");

    if (delegates) await Promise.all(calls.map((call) => callTool(session, tools, call, signal)));
    else
      for (const call of calls) {
        const result = await callTool(session, tools, call, signal);

        if (signal.aborted) break;

        if (result?.refused) {
          save(session);

          return { stopReason: "cancelled", usage };
        }

        ended ||= result?.ends === true;
      }

    save(session);

    if (signal.aborted) return { stopReason: "cancelled", usage };

    if (ended || (calls.length === 0 && session.steering.length === 0)) {
      notify(session.id, {
        sessionUpdate: "cursor_update",
        cursorId: `after:${session.messages.length}`,
        capabilities: { fork: {} },
      });

      return { stopReason: "end_turn", usage };
    }
  }
};

const handlers = {
  initialize: () => ({
    protocolVersion: 1,
    agentInfo: { name: "fake", version: "1" },
    authMethods: [],
    agentCapabilities: {
      loadSession: false,
      mcpCapabilities: { http: true },
      promptCapabilities: { image: true },
      sessionCapabilities: { fork: {}, resume: {}, systemPrompt: {}, options: {} },
    },
    _meta: { steering: { supported: true } },
  }),
  "session/new": (params) => open(randomUUID(), [], params),
  "session/resume": (params) => {
    if (!existsSync(fileOf(params.sessionId))) throw new Error("This session no longer exists.");

    return open(
      params.sessionId,
      JSON.parse(readFileSync(fileOf(params.sessionId), "utf8")),
      params,
    );
  },
  "session/fork": (params) => {
    const messages = JSON.parse(readFileSync(fileOf(params.sessionId), "utf8"));

    return open(
      randomUUID(),
      messages.slice(0, Number(params.cursorId?.slice("after:".length) ?? messages.length)),
      params,
    );
  },
  "session/set_config_option": ({ sessionId, configId, value }) => {
    const session = sessions.get(sessionId);

    if (configId === "model") session.model = value;
    else session.effort = value;

    return { configOptions: optionsOf(session) };
  },
  "session/prompt": async ({ sessionId, prompt }) => {
    const session = sessions.get(sessionId);
    const controller = new AbortController();

    session.running = controller;

    try {
      return await turn(session, prompt, controller.signal);
    } catch (cause) {
      if (controller.signal.aborted) return { stopReason: "cancelled" };

      throw cause;
    } finally {
      save(session);
      session.running = undefined;
    }
  },
  "_session/steering": ({ sessionId, prompt }) => {
    const session = sessions.get(sessionId);

    if (!session.running) return { outcome: "promptRequired" };
    session.steering.push(prompt);

    return { outcome: "injected" };
  },
};

createInterface({ input: process.stdin }).on("line", async (line) => {
  const message = JSON.parse(line);

  if (message.method === undefined) {
    const answer = waiting.get(message.id);

    waiting.delete(message.id);

    if (message.error) answer?.reject(new Error(message.error.message));
    else answer?.resolve(message.result);

    return;
  }

  if (message.method === "session/cancel") {
    sessions.get(message.params.sessionId)?.running?.abort();

    return;
  }

  if (message.id === undefined) return;

  try {
    const handler = handlers[message.method];

    if (!handler)
      throw Object.assign(new Error(`No method named ${message.method}`), { code: -32601 });

    send({ id: message.id, result: await handler(message.params ?? {}) });
  } catch (cause) {
    send({
      id: message.id,
      error: { code: cause.code ?? -32603, message: cause.message, data: cause.data },
    });
  }
});

const shutDown = () => {
  if (workspace !== undefined) {
    record("shutdown");

    if (!existsSync(workspace)) record("orphaned");
  }

  process.exit(0);
};

process.stdin.on("end", shutDown);

process.on("SIGTERM", shutDown);
