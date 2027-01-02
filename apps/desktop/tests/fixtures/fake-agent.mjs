#!/usr/bin/env node
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const home = dirname(fileURLToPath(import.meta.url));
const store = join(home, "sessions");

const {
  url: modelUrl,
  models,
  quota,
} = JSON.parse(readFileSync(join(home, "models.json"), "utf8"));

const permissions = JSON.parse(process.env.OPENCODE_PERMISSION ?? "{}");

const configured = Object.entries(
  JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}").mcp ?? {},
).map(([name, { url }]) => ({ type: "http", name, url, headers: [] }));

const apiKey = process.env.OPENROUTER_API_KEY;

const builtins = ["bash", "read", "edit", "write", "grep", "glob", "list"].filter(
  (name) => permissions[name === "write" ? "edit" : name] !== "deny",
);

const kinds = {
  bash: "execute",
  read: "read",
  edit: "edit",
  write: "edit",
  grep: "search",
  glob: "search",
  list: "search",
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

const sanitized = (name) => name.replaceAll(/[^a-zA-Z0-9_-]/g, "_");

const connectHttp = ({ url }) => {
  let session;
  let id = 0;

  return async (method, params, signal) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(session ? { "mcp-session-id": session } : undefined),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal,
    });

    session ??= response.headers.get("mcp-session-id") ?? undefined;

    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .at(-1);

    const { result, error } = JSON.parse(data ? data.slice("data: ".length) : text);

    if (error) throw new Error(error.message);

    return result;
  };
};

const connectStdio = ({ command, args, env }) => {
  const answers = new Map();
  let id = 0;

  const child = spawn(command, args, {
    env: { ...process.env, ...Object.fromEntries(env.map(({ name, value }) => [name, value])) },
    stdio: ["pipe", "pipe", "ignore"],
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id: answered, result, error } = JSON.parse(line);

    if (error) answers.get(answered)?.reject(new Error(error.message));
    else answers.get(answered)?.resolve(result);

    answers.delete(answered);
  });

  return (method, params) => {
    const answer = Promise.withResolvers();

    answers.set(++id, answer);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);

    return answer.promise;
  };
};

const connectServer = async (server) => {
  const call = server.type === "http" ? connectHttp(server) : connectStdio(server);

  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fake-agent", version: "1" },
  });

  return { name: server.name, call };
};

const offeredTools = async ({ servers }, signal) => {
  const listed = await Promise.all(
    servers.map(async ({ name: server, call }) => {
      const { tools } = await call("tools/list", {}, signal);

      return tools.map(({ name }) => ({
        name: server === "chef" ? name : `${sanitized(server)}_${sanitized(name)}`,
        shown: `${sanitized(server)}_${sanitized(name)}`,
        own: server === "chef",
        remote: name,
        call,
      }));
    }),
  );

  return listed.flat();
};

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
            currentValue: session.effort,
            options: efforts.map((value) => ({ value, name: value })),
          },
        ]
      : []),
  ];
};

const fileOf = (id) => join(store, `${id}.json`);

const save = ({ id, messages, spent }) => {
  mkdirSync(store, { recursive: true });
  writeFileSync(fileOf(id), JSON.stringify({ messages, spent }));
};

const stored = (id) => {
  if (!existsSync(fileOf(id))) throw new Error("This session no longer exists.");

  return JSON.parse(readFileSync(fileOf(id), "utf8"));
};

const open = async (
  id,
  { messages, spent },
  { cwd, mcpServers = [], systemPrompt, configOptions = [] },
) => {
  const connected = await Promise.allSettled([...configured, ...mcpServers].map(connectServer));
  const instructions = join(cwd, "AGENTS.md");

  const session = {
    id,
    messages,
    spent,
    cwd,
    servers: connected.flatMap(({ value }) => value ?? []),
    system: [
      ...(systemPrompt?.content ?? []).map(({ text }) => text),
      ...(existsSync(instructions) ? [readFileSync(instructions, "utf8")] : []),
    ].join("\n"),
    model: configOptions.find(({ configId }) => configId === "model")?.value ?? models[0].id,
    effort: "default",
    steering: [],
    running: undefined,
  };

  sessions.set(id, session);

  return { sessionId: id, configOptions: optionsOf(session) };
};

const commands = new Set();

const killTree = (root) => {
  if (process.platform === "win32") {
    execFileSync("taskkill", ["/pid", String(root), "/T", "/F"], { stdio: "ignore" });

    return;
  }

  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));

  const tree = [root];

  for (const parent of tree)
    tree.push(...rows.filter(([, owner]) => owner === parent).map(([pid]) => pid));

  for (const pid of tree)
    try {
      process.kill(pid, "SIGKILL");
    } catch (cause) {
      if (cause.code !== "ESRCH") throw cause;
    }
};

const leave = () => {
  for (const { pid } of commands) killTree(pid);
  process.exit(0);
};

const run = (command, args, cwd, signal) =>
  new Promise((done) => {
    const stop = () => killTree(child.pid);
    const child = execFile(command, args, { cwd }, (error, stdout, stderr) => {
      commands.delete(child);
      signal.removeEventListener("abort", stop);
      done({ text: `${stdout}${stderr}` || "(no output)", isError: error !== null });
    });

    commands.add(child);
    signal.addEventListener("abort", stop, { once: true });
  });

const edited = (path, edits) =>
  edits.reduce(
    (text, { oldText, newText }) => {
      if (!text.includes(oldText)) throw new Error(`${path} doesn't contain that text.`);

      return text.replace(oldText, () => newText);
    },
    readFileSync(path, "utf8"),
  );

const shell =
  process.platform === "win32"
    ? resolve(process.env.ProgramFiles ?? "C:\\Program Files", "Git/bin/bash.exe")
    : "/bin/sh";

const builtin = async (name, args, { cwd }, signal) => {
  const path = resolve(cwd, args.path ?? ".");

  switch (name) {
    case "bash":
      return run(shell, ["-c", args.command], cwd, signal);
    case "read":
      return { text: readFileSync(path, "utf8") };
    case "write":
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, args.content);

      return { text: `Wrote ${args.path}` };
    case "edit":
      writeFileSync(path, edited(path, args.edits));

      return { text: `Edited ${args.path}` };
    case "grep":
      return run("grep", ["-rn", "--", args.pattern, path], cwd, signal);
    case "glob":
    case "list":
      return run("find", [path], cwd, signal);
    default:
      throw new Error(`There is no tool named ${name}.`);
  }
};

const permitted = async (session, activity) => {
  const { outcome } = await ask("session/request_permission", {
    sessionId: session.id,
    toolCall: activity,
    options: [
      { optionId: "once", name: "Allow", kind: "allow_once" },
      { optionId: "reject", name: "Reject", kind: "reject_once" },
    ],
  });

  return outcome.optionId === "once";
};

const perform = async (session, tool, activity, { id, name, arguments: args }, signal) => {
  notify(session.id, {
    sessionUpdate: "tool_call_update",
    ...activity,
    status: "in_progress",
  });

  if (!tool?.own && !(await permitted(session, activity)))
    return { text: "The user denied this request.", isError: true };

  signal.throwIfAborted();

  if (!tool) return builtin(name, args, session, signal);

  const answered = await tool.call(
    "tools/call",
    { name: tool.remote, arguments: args, _meta: { "claudecode/toolUseId": id } },
    signal,
  );

  return {
    text: answered.content.map(({ text }) => text).join("\n"),
    isError: answered.isError === true,
    ends: answered._meta?.["chef/endsTurn"] === true,
  };
};

const callTool = async (session, tools, call, signal) => {
  const tool = tools.find(({ name }) => name === call.name);
  const activity = {
    toolCallId: call.id,
    title: tool?.shown ?? call.name,
    kind: kinds[call.name] ?? "other",
    rawInput: call.arguments,
  };

  const result = await perform(session, tool, activity, call, signal).catch((cause) => ({
    text: cause.message,
    isError: true,
  }));

  notify(session.id, {
    sessionUpdate: "tool_call_update",
    ...activity,
    status: result.isError ? "failed" : "completed",
    content: [{ type: "content", content: { type: "text", text: result.text } }],
  });

  return result;
};

const callTools = async (session, tools, calls, signal) => {
  const results = [];

  if (calls.every(({ name }) => name === "run_subagents"))
    results.push(
      ...(await Promise.all(calls.map((call) => callTool(session, tools, call, signal)))),
    );
  else
    for (const call of calls) {
      if (signal.aborted) break;
      results.push(await callTool(session, tools, call, signal));
    }

  session.messages.push(
    ...calls.map(({ id }, index) => ({
      role: "tool",
      tool_call_id: id,
      content: results[index]?.text ?? "The user stopped this tool call.",
    })),
  );

  return results.some(({ ends }) => ends);
};

const userMessage = (prompt) => ({
  role: "user",
  content: prompt.map((part) =>
    part.type === "image"
      ? { type: "image_url", image_url: { url: `data:${part.mimeType};base64,${part.data}` } }
      : { type: "text", text: part.text ?? "" },
  ),
});

const chunkOf = (sessionUpdate, messageId, text) => ({
  sessionUpdate,
  messageId,
  content: { type: "text", text },
});

const authorization = apiKey ? { authorization: `Bearer ${apiKey}` } : undefined;

const quotaStatus = async () =>
  (await fetch(`${modelUrl}/quota`, { headers: authorization })).json();

const reportQuota = async () => {
  if (quota) send({ method: "quota/status_update", params: await quotaStatus() });
};

const respond = async (session, tools, signal) => {
  const model = models.find(({ id }) => id === session.model);
  const response = await fetch(modelUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...authorization,
    },
    body: JSON.stringify({
      model: session.model,
      messages: [{ role: "system", content: session.system }, ...session.messages],
      tools: [...builtins, ...tools.map(({ name }) => name)],
      effort: model?.efforts.length && session.effort !== "default" ? session.effort : null,
    }),
    signal,
  });

  const messageId = randomUUID();
  const message = { role: "assistant", content: "" };
  const calls = [];
  let usage;

  const accept = (part) => {
    if (part.text !== undefined) {
      message.content += part.text;
      notify(session.id, chunkOf("agent_message_chunk", messageId, part.text));
    } else if (part.reasoning !== undefined)
      notify(session.id, chunkOf("agent_thought_chunk", messageId, part.reasoning));
    else if (part.compaction !== undefined)
      notify(session.id, {
        sessionUpdate: "compaction_update",
        compactionId: `compaction-${session.id}`,
        status: part.compaction,
      });
    else if (part.tool !== undefined) {
      calls.push(part.tool);
      notify(session.id, {
        sessionUpdate: "tool_call",
        toolCallId: part.tool.id,
        title: tools.find(({ name }) => name === part.tool.name)?.shown ?? part.tool.name,
        kind: kinds[part.tool.name] ?? "other",
        status: "pending",
        rawInput: {},
      });
    } else if (part.failure !== undefined)
      throw Object.assign(new Error(part.failure.message), part.failure);
    else if (part.usage !== undefined) usage = part.usage;
  };

  await reportQuota();

  const decoder = new TextDecoder();
  let pending = "";

  const finish = () => {
    if (calls.length > 0)
      message.tool_calls = calls.map(({ id, name, arguments: args }) => ({
        id,
        function: { name, arguments: JSON.stringify(args) },
      }));

    session.messages.push(message);
  };

  try {
    for await (const data of response.body) {
      const lines = (pending + decoder.decode(data, { stream: true })).split("\n");

      pending = lines.pop();

      for (const line of lines) accept(JSON.parse(line));
    }
  } catch (cause) {
    calls.length = 0;

    if (message.content) finish();

    throw cause;
  }

  finish();

  if (model?.cost)
    session.spent += (usage.input * model.cost.input + usage.output * model.cost.output) / 1e6;

  if (model?.contextWindow || model?.cost)
    notify(session.id, {
      sessionUpdate: "usage_update",
      used: model.contextWindow ? usage.input + usage.cacheRead + usage.cacheWrite : 0,
      size: model.contextWindow ?? 0,
      ...(model.cost ? { cost: { amount: session.spent, currency: "USD" } } : undefined),
    });

  return { calls, usage };
};

const turn = async (session, prompt, signal) => {
  const usage = { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 };

  session.messages.push(userMessage(prompt));

  const tools = await offeredTools(session, signal);

  for (;;) {
    session.messages.push(...session.steering.splice(0, 1).map(userMessage));

    const { calls, usage: used } = await respond(session, tools, signal);

    usage.inputTokens += used.input;
    usage.outputTokens += used.output;
    usage.cachedReadTokens += used.cacheRead;
    usage.cachedWriteTokens += used.cacheWrite;

    const ended = calls.length > 0 && (await callTools(session, tools, calls, signal));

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
      ...(quota ? { quota: {} } : undefined),
      mcpCapabilities: { http: true },
      promptCapabilities: { image: true },
      sessionCapabilities: { fork: {}, resume: {}, systemPrompt: {}, options: {} },
    },
    _meta: { steering: { supported: true } },
  }),
  "quota/status": quotaStatus,
  "session/new": (params) => open(randomUUID(), { messages: [], spent: 0 }, params),
  "session/resume": (params) => open(params.sessionId, stored(params.sessionId), params),
  "session/fork": (params) => {
    const { messages } = stored(params.sessionId);
    const end = params.cursorId?.slice("after:".length) ?? messages.length;

    return open(randomUUID(), { messages: messages.slice(0, Number(end)), spent: 0 }, params);
  },
  "session/set_config_option": ({ sessionId, configId, value }) => {
    const session = sessions.get(sessionId);

    session[configId] = value;

    return { configOptions: optionsOf(session) };
  },
  "session/prompt": async ({ sessionId, prompt }) => {
    const session = sessions.get(sessionId);
    const controller = new AbortController();

    session.running = controller;
    save(session);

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
      error: {
        code: Number.isInteger(cause.code) ? cause.code : -32603,
        message: cause.message,
        data: cause.data,
      },
    });
  }
});

process.stdin.on("end", leave);

process.on("SIGTERM", leave);
