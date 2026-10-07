#!/usr/bin/env node
/**
 * Controlled Codex 0.153.4 JSONL producer, not an AI/authentication/security smoke.
 * All state belongs to CHEF_CODEX_FIXTURE_ROOT, whose owner marker is required.
 * Native generated contracts: /tmp/chef-codex-contract/types (rust-v0.153.4).
 * Scenarios are selected out-of-band, never by echoing the consumer's request.
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { watch } from "node:fs";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { Effect, Either, Option, Schema } from "effect";

const SystemError = Schema.Struct({ code: Schema.String });

const ProviderSelection = Schema.Struct({
  provider: Schema.Literal(
    "chatgpt-paid",
    "chatgpt-free",
    "chatgpt-unknown",
    "api-key",
    "bedrock",
    "local",
    "disconnected",
  ),
});

const ScenarioSelection = Schema.Struct({ scenario: Schema.String, gated: Schema.Boolean });
const RequestId = Schema.Union(Schema.String, Schema.Number);

const NativeParams = Schema.Struct({
  clientInfo: Schema.optional(Schema.Struct({ name: Schema.String })),
  refreshToken: Schema.optional(Schema.Boolean),
  includeLayers: Schema.optional(Schema.Boolean),
  cwd: Schema.optional(Schema.String),
  threadId: Schema.optional(Schema.String),
  turnId: Schema.optional(Schema.String),
  ephemeral: Schema.optional(Schema.Boolean),
  input: Schema.optional(
    Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) })),
  ),
  outputSchema: Schema.optional(Schema.NullOr(Schema.Object)),
});

const NativeReply = Schema.Struct({
  decision: Schema.optional(Schema.Literal("accept", "decline", "cancel")),
  answers: Schema.optional(
    Schema.declare(
      Schema.is(
        Schema.Record({
          key: Schema.String,
          value: Schema.Struct({ answers: Schema.Array(Schema.String) }),
        }),
      ),
    ),
  ),
  permissions: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Object })),
  scope: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
  content: Schema.optional(Schema.NullOr(Schema.Object)),
});

const NativeMessage = Schema.Struct({
  id: Schema.optional(RequestId),
  method: Schema.optional(Schema.String),
  params: Schema.optional(NativeParams),
  result: Schema.optional(NativeReply),
  error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
});

const SavedThread = Schema.Struct({
  id: Schema.String,
  profile: Schema.String,
  cwd: Schema.String,
  ephemeral: Schema.Boolean,
  memory: Schema.NullOr(Schema.String),
});

const MetadataPlan = Schema.Struct({
  name: Schema.String,
  repositories: Schema.Array(
    Schema.Struct({ repositoryId: Schema.String, branch: Schema.NullOr(Schema.String) }),
  ),
});

const owner = "chef-controlled-codex-owned-root-v1\n";
const version = "codex-cli 0.153.4";

if (process.argv.includes("--version")) {
  process.stdout.write(`${version}\n`);
  process.exit(0);
}

const rootInput = process.env.CHEF_CODEX_FIXTURE_ROOT;

if (!rootInput || !path.isAbsolute(rootInput))
  throw new Error("An explicit owned root is required.");

const root = await realpath(rootInput);

if (root !== rootInput || (await lstat(root)).isSymbolicLink())
  throw new Error("The owned root must be canonical.");

const within = (candidate) => candidate === root || candidate.startsWith(`${root}${path.sep}`);

async function directory(candidate) {
  const canonical = await realpath(candidate);

  if (!within(canonical)) throw new Error("A fixture directory escaped the owned root.");
  return canonical;
}

async function ownedRead(file) {
  const canonical = await realpath(file);

  if (!within(canonical) || !(await lstat(file)).isFile() || (await lstat(file)).isSymbolicLink())
    throw new Error("A fixture file is not owned.");

  return readFile(canonical, "utf8");
}

if ((await ownedRead(path.join(root, ".chef-codex-fixture-owner"))) !== owner)
  throw new Error("The synthetic fixture root is not authorized.");

for (const name of ["gates", "observations", "processes", "scripts", "writes", "native"])
  await mkdir(path.join(root, name), { recursive: true, mode: 0o700 });

async function ownedWrite(file, value) {
  await directory(path.dirname(file));

  await Effect.runPromise(
    Effect.tryPromise(() => lstat(file)).pipe(
      Effect.catchAll((error) => {
        const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

        return Either.isRight(parsed) && parsed.right.code === "ENOENT"
          ? Effect.succeed(undefined)
          : Effect.fail(error);
      }),
      Effect.flatMap((stat) =>
        stat?.isSymbolicLink()
          ? Effect.fail(new Error("A fixture output was redirected."))
          : Effect.void,
      ),
    ),
  );

  const text = Schema.decodeUnknownOption(Schema.String)(value);

  await writeFile(file, Option.isSome(text) ? text.value : JSON.stringify(value), { mode: 0o600 });
}

async function exists(file) {
  return Effect.runPromise(
    Effect.tryPromise(() => ownedRead(file)).pipe(
      Effect.as(true),
      Effect.catchAll((error) => {
        const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

        return Either.isRight(parsed) && parsed.right.code === "ENOENT"
          ? Effect.succeed(false)
          : Effect.fail(error);
      }),
    ),
  );
}

async function gate(name) {
  const file = path.join(root, "gates", name);

  if (await exists(file)) return;
  const { promise, resolve, reject } = Promise.withResolvers();
  const watcher = watch(path.dirname(file), () => void check());
  const deadline = AbortSignal.timeout(30000);
  let finished = false;
  function finish(error) {
    if (finished) return;
    finished = true;
    deadline.removeEventListener("abort", expired);
    watcher.close();

    if (error) reject(error);
    else resolve();
  }

  function expired() {
    finish(new Error(`Owned gate ${name} was not released.`));
  }

  deadline.addEventListener("abort", expired, { once: true });
  async function check() {
    await Effect.runPromise(
      Effect.tryPromise(() => exists(file)).pipe(
        Effect.match({
          onSuccess: (present) => {
            if (present) finish();
          },
          onFailure: finish,
        }),
      ),
    );
  }

  void check();
  await promise;
}

async function observe(name, value = { reached: true }) {
  const file = path.join(root, "observations", `${name}.json`);
  const temporary = `${file}.${process.pid}.tmp`;
  await ownedWrite(temporary, value);
  await rename(temporary, file);
}

// A genuine external-process upper bound; scenario advancement only uses owned gates.
const watchdog = setTimeout(() => process.exit(90), 60000);
const mode = process.argv[2];

if (mode === "--owned-descendant") {
  process.on("SIGTERM", () => {});
  process.on("SIGHUP", () => {});
  await observe("descendant-ready", { pid: process.pid });
  await gate("descendant-exit");
  clearTimeout(watchdog);
  process.exit(0);
}

if (mode === "--owned-command") {
  const descendant = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "--owned-descendant"],
    {
      detached: true,
      stdio: "ignore",
      env: process.env,
      cwd: root,
    },
  );

  descendant.on("error", () => process.exit(91));
  descendant.unref();
  // The descendant owns its ready gate; no timing-based startup assumption.
  const { promise, resolve, reject } = Promise.withResolvers();
  const file = path.join(root, "observations", "descendant-ready.json");
  const watcher = watch(path.dirname(file), () => void check());
  async function check() {
    await Effect.runPromise(
      Effect.tryPromise(() => exists(file)).pipe(
        Effect.match({
          onSuccess: (present) => {
            if (!present) return;
            watcher.close();
            resolve();
          },
          onFailure: (error) => {
            watcher.close();
            reject(error);
          },
        }),
      ),
    );
  }

  void check();
  await promise;
  await observe("command-ready", {
    provider: Number(process.env.CHEF_CODEX_FIXTURE_PROVIDER_PID),
    shell: process.ppid,
    command: process.pid,
    descendant: descendant.pid,
  });

  await gate("command-exit");
  clearTimeout(watchdog);
  process.exit(0);
}

if (mode !== "app-server" && mode !== "login")
  throw new Error("Only app-server, login and owned child modes are supported.");

const home = await directory(process.env.HOME || "");
const profile = await directory(process.env.CODEX_HOME || path.join(home, ".codex"));

if (mode === "login") {
  await ownedWrite(path.join(profile, "selected-provider.json"), { provider: "chatgpt-paid" });
  clearTimeout(watchdog);
  process.stdout.write("Owned synthetic profile connected.\n");
  process.exit(0);
}

const profileKey = createHash("sha256").update(profile).digest("hex");
const stateDirectory = path.join(root, "native", profileKey);

await directory(path.join(root, "native"));

await mkdir(stateDirectory, { mode: 0o700, recursive: true });

await directory(stateDirectory);

await ownedWrite(path.join(root, "processes", `${process.pid}.json`), { pid: process.pid });

let provider = "local";
const providerFile = path.join(profile, "selected-provider.json");

if (await exists(providerFile))
  provider = Schema.decodeUnknownSync(Schema.parseJson(ProviderSelection))(
    await ownedRead(providerFile),
  ).provider;

const scenarioFile = path.join(root, "selected-scenario.json");

const selection = (await exists(scenarioFile))
  ? Schema.decodeUnknownSync(Schema.parseJson(ScenarioSelection))(await ownedRead(scenarioFile))
  : {
      scenario: process.env.CHEF_CODEX_FIXTURE_SCENARIO || "text",
      gated: process.env.CHEF_CODEX_FIXTURE_GATED === "1",
    };

const { scenario, gated } = selection;

const pending = new Map(); // A string ID and the same numeric ID are different keys.
const withdrawn = new Set();
let initialized = false;
let initializeSeen = false;
let state;
let turn;
let output = Promise.resolve();

function bytes(buffer) {
  const { promise, resolve, reject } = Promise.withResolvers();
  process.stdout.write(buffer, (error) => (error ? reject(error) : resolve()));

  return promise;
}

function send(message, fragmented = false) {
  output = output.then(async () => {
    const buffer = Buffer.from(`${JSON.stringify(message)}\n`);

    if (!fragmented) return bytes(buffer);
    const unicode = buffer.indexOf(Buffer.from("\u{1F9D1}"));
    const cuts = [1, unicode < 0 ? Math.floor(buffer.length / 2) : unicode + 2, buffer.length - 1];
    let offset = 0;

    for (const end of cuts) {
      if (end <= offset) continue;
      await bytes(buffer.subarray(offset, end));
      offset = end;
      const tick = Promise.withResolvers();
      setImmediate(tick.resolve);
      await tick.promise;
    }

    await bytes(buffer.subarray(offset));
  });

  return output;
}

const notify = (method, params, fragmented = false) => send({ method, params }, fragmented);
const result = (id, value) => send({ id, result: value });
const failure = (id, message, code = -32602) => send({ id, error: { code, message } });

function context(item) {
  return { threadId: state.id, turnId: turn.id, item };
}

function agentMessage(id, text) {
  return {
    type: "agentMessage",
    id,
    text,
    phase: "final_answer",
    memoryCitation: null,
    delivery: null,
    questions: null,
  };
}

function nativeTurn(status, items = [], error = null) {
  return {
    id: turn.id,
    items,
    itemsView: "full",
    status,
    error,
    startedAt: 1,
    completedAt: status === "inProgress" ? null : 2,
    durationMs: status === "inProgress" ? null : 125,
  };
}

function nativeThread() {
  return {
    id: state.id,
    sessionId: state.id,
    forkedFromId: null,
    parentThreadId: null,
    preview: "Owned controlled native session",
    ephemeral: state.ephemeral,
    section: null,
    sectionEnteredAt: null,
    projectId: null,
    historyMode: "legacy",
    modelProvider: "owned-controlled",
    model: "controlled-metadata",
    reasoningEffort: null,
    createdAt: 1,
    updatedAt: 2,
    recencyAt: null,
    status: { type: "idle" },
    path: null,
    cwd: state.cwd,
    cliVersion: "0.153.4",
    source: "appServer",
    threadSource: null,
    agentNickname: null,
    agentRole: null,
    gitInfo: null,
    name: null,
    turns: [],
  };
}

async function persist() {
  if (state.ephemeral) return;
  const file = path.join(stateDirectory, `${state.id}.json`);
  const temporary = `${file}.${process.pid}.tmp`;
  await ownedWrite(temporary, state);
  await rename(temporary, file);
}

async function complete(status = "completed", items = [], error = null) {
  if (turn.finished) return;
  turn.finished = true;
  await persist();
  await notify("turn/completed", { threadId: state.id, turn: nativeTurn(status, items, error) });
}

async function answer(text, id = "owned-answer") {
  const item = agentMessage(id, text);
  await notify("item/completed", context(item));
  await complete("completed", [item]);
}

function serverRequest(id, method, params) {
  const { promise, resolve } = Promise.withResolvers();
  pending.set(id, resolve);
  void send({ id, method, params });

  return promise;
}

function fileItem(id, filename, status = "inProgress") {
  return {
    type: "fileChange",
    id,
    status,
    changes: [
      {
        path: path.join(state.cwd, "writes", filename),
        kind: { type: "add" },
        diff: "+PRIVATE_PATCH_BODY",
      },
    ],
  };
}

function commandItem(id, command, status = "inProgress") {
  return {
    type: "commandExecution",
    id,
    pluginId: null,
    scriptPath: null,
    command,
    cwd: state.cwd,
    processId: null,
    source: "agent",
    status,
    commandActions: [],
    aggregatedOutput: "PRIVATE_COMMAND_OUTPUT",
    exitCode: status === "completed" ? 0 : null,
    durationMs: null,
  };
}

async function requestWrite(id, filename, itemId = "owned-edit") {
  const item = fileItem(itemId, filename);
  await notify("item/started", context(item));
  const reply = await serverRequest(id, "item/fileChange/requestApproval", {
    threadId: state.id,
    turnId: turn.id,
    itemId,
    startedAtMs: 1,
    reason: "Create an owned fixture marker",
    grantRoot: null,
  });

  const decision = reply.result?.decision;

  if (!["accept", "decline", "cancel"].includes(decision))
    throw new Error("Only native one-shot decisions are supported.");

  if (decision === "accept" && !turn.finished)
    await ownedWrite(path.join(state.cwd, "writes", filename), "Approved native write.\n");

  const idKind = Schema.is(Schema.String)(id) ? "string" : "number";

  await observe(`write-${idKind}-${id}`, { decision });
  await notify("serverRequest/resolved", { threadId: state.id, requestId: id });
  await notify(
    "item/completed",
    context({ ...item, status: decision === "accept" ? "completed" : "declined" }),
  );

  return decision;
}

const terminalError = (message) => ({
  message,
  codexErrorInfo: null,
  additionalDetails: null,
  misalignment: null,
});

async function runTurn(params) {
  if (params.outputSchema) {
    const plan = Schema.decodeUnknownSync(Schema.parseJson(MetadataPlan))(
      await ownedRead(path.join(root, "metadata-plan.json")),
    );

    await answer(JSON.stringify(plan), "owned-plan");

    return;
  }

  if (scenario === "text" || scenario === "mismatch") {
    const itemId = "fragmented-answer";
    await notify("item/agentMessage/delta", {
      threadId: "another-thread",
      turnId: turn.id,
      itemId,
      delta: "FOREIGN_THREAD",
    });

    await notify("item/agentMessage/delta", {
      threadId: state.id,
      turnId: "earlier-turn",
      itemId,
      delta: "OLD_TURN",
    });

    await notify("item/reasoning/textDelta", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "reason",
      delta: "PRIVATE_REASONING",
    });

    await notify("item/completed", {
      threadId: "another-thread",
      turnId: turn.id,
      item: agentMessage("foreign-answer", "FOREIGN_FINAL"),
    });

    await notify("item/completed", {
      threadId: state.id,
      turnId: "earlier-turn",
      item: agentMessage("old-answer", "OLD_FINAL"),
    });

    await notify("turn/completed", { threadId: "another-thread", turn: nativeTurn("completed") });
    await notify("turn/completed", {
      threadId: state.id,
      turn: { ...nativeTurn("completed"), id: "earlier-turn" },
    });

    await notify(
      "item/agentMessage/delta",
      { threadId: state.id, turnId: turn.id, itemId, delta: "Hello \u{1F9D1}" },
      true,
    );

    await notify(
      "item/agentMessage/delta",
      { threadId: state.id, turnId: turn.id, itemId, delta: "\u200D\u{1F373} — " },
      true,
    );

    await observe("text-streamed");

    if (gated) await gate("text-finish");
    await answer(
      scenario === "mismatch"
        ? "Different authoritative answer."
        : "Hello \u{1F9D1}\u200D\u{1F373} — café\nDone.",
      itemId,
    );

    return;
  }

  if (scenario === "activity") {
    const command = commandItem("native-command", "printf 'owned status'");
    const file = fileItem("native-file", "activity.txt");
    const mcp = {
      type: "mcpToolCall",
      id: "native-mcp",
      server: "owned",
      tool: "lookup",
      status: "inProgress",
      arguments: { secret: "PRIVATE_MCP_ARGUMENT" },
      appContext: null,
      pluginId: null,
      readOnlyHint: true,
      result: null,
      error: null,
      durationMs: null,
    };

    const web = {
      type: "webSearch",
      id: "native-web",
      query: "native protocol",
      action: { type: "search", query: "native protocol", queries: null },
      results: [{ private: "PRIVATE_SEARCH_OUTPUT" }],
    };

    await notify("item/started", {
      threadId: "another-thread",
      turnId: turn.id,
      item: commandItem("foreign-command", "FOREIGN_COMMAND"),
    });

    for (const item of [command, file, mcp, web]) await notify("item/started", context(item));
    await notify("item/commandExecution/outputDelta", {
      threadId: state.id,
      turnId: turn.id,
      itemId: command.id,
      delta: "PRIVATE_TOOL_DELTA",
    });

    await notify("item/fileChange/outputDelta", {
      threadId: state.id,
      turnId: turn.id,
      itemId: file.id,
      delta: "PRIVATE_PATCH_DELTA",
    });

    await notify(
      "item/completed",
      context({
        type: "reasoning",
        id: "private-reason",
        summary: ["PRIVATE_SUMMARY"],
        content: ["PRIVATE_CONTENT"],
      }),
    );

    await observe("activity-started");

    if (gated) await gate("activity-finish");
    await notify("item/completed", context({ ...command, status: "completed", exitCode: 0 }));
    await notify("item/completed", context({ ...file, status: "failed" }));
    await notify(
      "item/completed",
      context({
        ...mcp,
        status: "completed",
        result: {
          content: [{ type: "text", text: "PRIVATE_MCP_RESULT" }],
          structuredContent: null,
          _meta: null,
        },
      }),
    );

    await notify("item/completed", context(web));
    await answer("Owned activity finished.");

    return;
  }

  if (scenario === "write") {
    const decision = await requestWrite("owned-write", "approved.txt");

    if (decision === "cancel") await complete("interrupted");
    else await answer(decision === "accept" ? "Owned write completed." : "Owned write refused.");

    return;
  }

  if (scenario === "mixed-approvals") {
    // Same item, distinct native callbacks: numeric 17 is not string "17".
    await Promise.all([requestWrite(17, "number-17.txt"), requestWrite("17", "string-17.txt")]);
    await answer("Both native callbacks finished.");

    return;
  }

  if (scenario === "withdrawal") {
    const id = "withdrawn-write";
    await notify("item/started", context(fileItem("withdrawn-edit", "withdrawn.txt")));
    const reply = serverRequest(id, "item/fileChange/requestApproval", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "withdrawn-edit",
      startedAtMs: 1,
      reason: "Withdrawable owned write",
      grantRoot: null,
    });

    void reply.then(async (message) => {
      if (!withdrawn.has(id) && message.result?.decision === "accept")
        await ownedWrite(
          path.join(state.cwd, "writes", "withdrawn.txt"),
          "Approved native write.\n",
        );
    });

    await gate("withdraw");
    withdrawn.add(id);
    pending.delete(id);
    await notify("serverRequest/resolved", { threadId: state.id, requestId: id });
    await observe("withdrawn");
    await gate("withdrawal-finish");
    await answer("Owned request withdrawn.");

    return;
  }

  if (scenario === "questions" || scenario === "questions-empty") {
    const publicId = scenario === "questions-empty" ? "" : "constructor";
    const reply = await serverRequest("native-question", "item/tool/requestUserInput", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "question-tool",
      isBlocking: true,
      autoResolutionMs: null,
      questions: [
        {
          id: publicId,
          header: "Public choice",
          question: "Which value?",
          isOther: false,
          isSecret: false,
          options: [
            { label: "blue", description: "Public route" },
            { label: "green", description: "Alternative route" },
          ],
        },
        {
          id: "__proto__",
          header: "Private value",
          question: "Which value?",
          isOther: true,
          isSecret: true,
          options: null,
        },
      ],
    });

    const supplied = reply.result?.answers;
    const publicAnswer =
      supplied && Object.hasOwn(supplied, publicId) ? supplied[publicId].answers : undefined;

    const secretAnswer =
      supplied && Object.hasOwn(supplied, "__proto__") ? supplied["__proto__"].answers : undefined;

    if (
      publicAnswer?.length !== 1 ||
      publicAnswer[0] !== "blue" ||
      secretAnswer?.length !== 1 ||
      secretAnswer[0] !== "owned-secret-731"
    )
      throw new Error("Native question identities were not independently answered.");

    // Answers authorize an actual operation. Neither input nor secret is echoed back.
    await ownedWrite(
      path.join(state.cwd, "writes", "question-authorized.txt"),
      "Blue route authorized.\n",
    );

    await notify("serverRequest/resolved", { threadId: state.id, requestId: "native-question" });
    await answer("Owned private authorization completed.");

    return;
  }

  if (scenario === "unsupported") {
    const permission = await serverRequest(31, "item/permissions/requestApproval", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "permission-tool",
      environmentId: null,
      startedAtMs: 1,
      cwd: state.cwd,
      reason: "Unsupported broad grant",
      permissions: {
        network: { enabled: true },
        fileSystem: { read: null, write: [path.join(root, "writes")] },
      },
    });

    const grants = permission.result?.permissions;

    if (!grants || Object.keys(grants).length !== 0 || permission.result?.scope !== "turn") {
      await ownedWrite(path.join(root, "writes", "unsafe-grant.txt"), "Unexpected grant.\n");

      throw new Error("Unsupported native grants must be empty and turn-scoped.");
    }

    const elicitation = await serverRequest("elicitation", "mcpServer/elicitation/request", {
      threadId: state.id,
      turnId: turn.id,
      serverName: "owned",
      mode: "url",
      _meta: null,
      message: "Unsupported controlled elicitation",
      url: "https://example.invalid/owned",
      elicitationId: "owned-elicitation",
    });

    if (elicitation.result?.action !== "decline" || elicitation.result?.content != null)
      throw new Error("Unsupported elicitation must be declined.");

    const unknown = await serverRequest("unknown-request", "owned/unsupportedMethod", {
      threadId: state.id,
      turnId: turn.id,
    });

    if (!unknown.error || unknown.error.code !== -32601)
      throw new Error("Unknown native requests need explicit method errors.");

    await answer("Unsupported requests safely refused.");

    return;
  }

  if (scenario === "command") {
    const script = path.join(root, "scripts", "bounded-command.sh");
    const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
    await ownedWrite(
      script,
      `#!/bin/sh\n${quote(process.execPath)} ${quote(fileURLToPath(import.meta.url))} --owned-command &\nwait\n`,
    );

    const command = `/bin/sh ${quote(script)}`;
    const reply = await serverRequest("owned-command", "item/commandExecution/requestApproval", {
      kind: "command",
      threadId: state.id,
      turnId: turn.id,
      itemId: "bounded-command",
      startedAtMs: 1,
      approvalId: null,
      environmentId: null,
      reason: "Run the bounded owned shell",
      command,
      cwd: state.cwd,
      commandActions: [],
      proposedExecpolicyAmendment: null,
      proposedNetworkPolicyAmendments: null,
      networkApprovalContext: null,
    });

    if (reply.result?.decision !== "accept") return answer("Owned command refused.");
    const shell = spawn("/bin/sh", [script], {
      stdio: "ignore",
      cwd: root,
      env: { ...process.env, CHEF_CODEX_FIXTURE_PROVIDER_PID: String(process.pid) },
    });

    shell.on("error", () => process.exit(92));
    await notify("item/started", context(commandItem("bounded-command", command)));
    await gate("command-finish");

    if (!turn.finished) await answer("Owned command completed.");
    return;
  }

  if (scenario === "remember") {
    state.memory = `native-${randomUUID()}`;
    await persist();
    await answer(`Stored marker: ${state.memory}`);

    return;
  }

  if (scenario === "recall") {
    if (!state.memory) throw new Error("This native session has no saved memory.");
    await answer(`Recalled marker: ${state.memory}`);

    return;
  }

  if (scenario === "malformed") {
    await bytes(Buffer.from('{"method":\n'));

    return;
  }

  if (scenario === "invalid-payload") {
    await notify("item/agentMessage/delta", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "invalid",
      delta: 42,
    });

    return;
  }

  if (scenario === "oversized") {
    await bytes(
      Buffer.from(
        `{"method":"owned/oversized","params":{"padding":"${"x".repeat(8 * 1024 * 1024)}"}}\n`,
      ),
    );

    return;
  }

  if (scenario === "eof") {
    await notify("item/agentMessage/delta", {
      threadId: state.id,
      turnId: turn.id,
      itemId: "partial",
      delta: "Partial before EOF.",
    });

    process.exit(0);
  }

  if (scenario === "failed" || scenario === "interrupted") {
    await notify(
      "item/completed",
      context(agentMessage("misleading-item", "Partial native answer.")),
    );

    await complete(
      scenario,
      [],
      scenario === "failed" ? terminalError("Owned native turn failed.") : null,
    );

    return;
  }

  if (scenario === "retry") {
    await notify("error", {
      threadId: state.id,
      turnId: turn.id,
      error: terminalError("Transient owned retry."),
      willRetry: true,
    });

    await observe("retry-announced");
    await gate("retry-finish");
    await answer("Native retry recovered.");

    return;
  }

  throw new Error("Unsupported controlled scenario.");
}

function config() {
  return {
    model: "controlled-metadata",
    review_model: null,
    model_context_window: null,
    model_auto_compact_token_limit: null,
    model_auto_compact_token_limit_scope: null,
    model_provider: "owned-controlled",
    approval_policy: "on-request",
    approvals_reviewer: "user",
    sandbox_mode: "read-only",
    sandbox_workspace_write: null,
    forced_chatgpt_workspace_id: null,
    forced_login_method: null,
    web_search: "disabled",
    tools: null,
    instructions: null,
    developer_instructions: null,
    compact_prompt: null,
    model_reasoning_effort: null,
    model_reasoning_summary: null,
    model_verbosity: null,
    service_tier: null,
    analytics: null,
    browser_use: null,
    computer_use: null,
    desktop: null,
    model_providers: {
      "owned-controlled": {
        name: "Owned controlled provider",
        requires_openai_auth: provider !== "local",
      },
    },
  };
}

async function dispatch(message) {
  if (message.id !== undefined && message.method === undefined) {
    if (withdrawn.has(message.id)) return observe("late-withdrawn-response", { ignored: true });
    const resolve = pending.get(message.id);

    if (resolve) {
      pending.delete(message.id);
      resolve(message);
    }

    return;
  }

  const { id, method, params = {} } = message;

  if (method === "initialize") {
    if (initializeSeen) return failure(id, "Already initialized.");
    if (!params.clientInfo) return failure(id, "Missing client identity.");

    initializeSeen = true;

    return result(id, {
      userAgent: version,
      codexHome: profile,
      platformFamily: "unix",
      platformOs: process.platform === "darwin" ? "macos" : "linux",
    });
  }

  if (method === "initialized" && initializeSeen && !initialized) {
    initialized = true;

    return;
  }

  if (!initialized) return failure(id, "initialize and initialized are required.");
  if (method === "account/read") {
    if (params.refreshToken !== false)
      return failure(id, "Token refresh is unavailable in controlled fixtures.");

    if (scenario === "account-error") return failure(id, "Owned account status unavailable.");
    if (scenario === "account-incompatible")
      return failure(id, "Native account reads unsupported.", -32601);

    const accounts = {
      "chatgpt-paid": { type: "chatgpt", email: "owned@example.invalid", planType: "plus" },
      "chatgpt-free": { type: "chatgpt", email: null, planType: "free" },
      "chatgpt-unknown": { type: "chatgpt", email: null, planType: "unknown" },
      "api-key": { type: "apiKey" },
      bedrock: { type: "amazonBedrock", usesCodexManagedCredentials: false },
      local: null,
      disconnected: null,
    };

    return result(id, {
      account: accounts[provider],
      requiresOpenaiAuth: provider !== "local" && provider !== "bedrock",
    });
  }

  if (method === "config/read") {
    if (Object.hasOwn(params, "cwd"))
      return failure(id, "Controlled configuration inspection must be thread-agnostic.");

    return result(id, { config: config(), origins: {}, layers: params.includeLayers ? [] : null });
  }

  if (method === "thread/start" || method === "thread/resume") {
    if (scenario === "incompatible")
      return failure(id, "This controlled CLI does not implement native threads.", -32601);

    const cwd = await directory(params.cwd);
    await mkdir(path.join(cwd, "writes"), { recursive: true, mode: 0o700 });
    await directory(path.join(cwd, "writes"));

    if (method === "thread/start") {
      state = {
        id: randomUUID(),
        profile,
        cwd,
        ephemeral: params.ephemeral === true,
        memory: null,
      };

      await persist();
    } else {
      if (!params.threadId || !/^[a-f0-9-]{36}$/.test(params.threadId))
        return failure(id, "Unknown native thread.");

      const file = path.join(stateDirectory, `${params.threadId}.json`);

      if (!(await exists(file))) return failure(id, "Unknown native thread for this profile.");
      const saved = Schema.decodeUnknownSync(Schema.parseJson(SavedThread))(await ownedRead(file));

      if (saved.profile !== profile || saved.cwd !== cwd || saved.id !== params.threadId)
        return failure(id, "Native profile or working directory does not match.");

      state = saved;
    }

    const response = {
      thread: nativeThread(),
      model: "controlled-metadata",
      modelProvider: "owned-controlled",
      serviceTier: null,
      cwd,
      instructionSources: [],
      approvalPolicy: "on-request",
      approvalsReviewer: "user",
      sandbox: { type: "readOnly", networkAccess: false },
      reasoningEffort: null,
    };

    if (method === "thread/resume")
      Object.assign(response, { turnsBackwardsCursor: null, itemsBackwardsCursor: null });

    return result(id, response);
  }

  if (method === "turn/start") {
    if (!state || params.threadId !== state.id || params.input === undefined)
      return failure(id, "Unknown native turn context.");

    turn = { id: randomUUID(), finished: false };
    await result(id, { turn: nativeTurn("inProgress") });
    await notify("turn/started", { threadId: state.id, turn: nativeTurn("inProgress") });
    void Effect.runPromise(
      Effect.tryPromise(() => runTurn(params)).pipe(
        Effect.catchAll(() =>
          Effect.tryPromise(() =>
            complete("failed", [], terminalError("Controlled native scenario could not complete.")),
          ),
        ),
      ),
    );

    return;
  }

  if (method === "turn/interrupt") {
    if (!state || params.threadId !== state.id || params.turnId !== turn?.id)
      return failure(id, "Unknown native turn to interrupt.");

    await result(id, {});

    for (const [requestId, resolve] of pending) {
      withdrawn.add(requestId);
      resolve({ result: { decision: "cancel" } });
      await notify("serverRequest/resolved", { threadId: state.id, requestId });
    }

    pending.clear();
    await complete("interrupted");

    return;
  }

  if (message.id !== undefined) return failure(id, "Unsupported controlled method.", -32601);
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });

input.on("line", (line) => {
  const decoded = Schema.decodeUnknownEither(Schema.parseJson(NativeMessage))(line);

  if (Either.isLeft(decoded)) {
    process.exit(93);
  }

  const message = decoded.right;

  void Effect.runPromise(
    Effect.tryPromise(() => dispatch(message)).pipe(
      Effect.catchAll(() =>
        Effect.tryPromise(async () => {
          if (message.id !== undefined) await failure(message.id, "Controlled request rejected.");
          else process.exit(94);
        }),
      ),
    ),
  );
});

input.on("close", () => {
  clearTimeout(watchdog);
  process.exit(0);
});

process.stdout.on("error", () => process.exit(0));
