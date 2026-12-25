import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";

import { AgentAccountManager } from "../../src/agents/accounts";
import { LiveSessions } from "../../src/agents/live-sessions";
import { PiExtensions } from "../../src/engines/pi/extensions";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { openPiSession } from "../../src/engines/pi/session";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";
import {
  Threads,
  createPantry,
  fauxModel,
  isolate,
  reply,
  scriptedPi,
  type ScriptedPi,
} from "../controlled-pi";

const bridgeModel = "claude-bridge/claude-haiku-4-5";
const bridgeSource = "npm:chef-claude-bridge";

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const decodeLogEntry = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      args: Schema.optional(Schema.Array(Schema.String)),
      cwd: Schema.optional(Schema.String),
      system: Schema.optional(Schema.Array(Schema.String)),
      history: Schema.optional(
        Schema.Array(Schema.Struct({ role: Schema.String, text: Schema.String })),
      ),
      tools: Schema.optional(
        Schema.Array(Schema.Struct({ name: Schema.String, schema: Schema.Json })),
      ),
      result: Schema.optional(Schema.String),
      followUp: Schema.optional(Schema.String),
    }),
  ),
);

const shelfToken = "jars-of-quince-7731";

const fakeClaude = (node: string, log: string) => `#!${node}
const { appendFileSync, readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const log = (entry) => appendFileSync(${JSON.stringify(log)}, JSON.stringify(entry) + "\\n");
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const session = "5d6f2f0e-6a4b-4c1e-9e8b-2b1f7a3c9d10";
const frame = (message) => send({ session_id: session, uuid: "0b8c3e1a-2d4f-4a6b-8c9d-1e2f3a4b5c6d", parent_tool_use_id: null, ...message });
const event = (event) => frame({ type: "stream_event", event });
const pending = new Map();
let counter = 0;

log({ args: process.argv.slice(2), cwd: process.cwd() });

const mcp = (message) => new Promise((resolve) => {
  const id = "fake-" + ++counter;
  pending.set(id, resolve);
  send({ type: "control_request", request_id: id, request: { subtype: "mcp_message", server_name: "pi", message } });
});

let transcriptFile;
let parentUuid = null;

function mirror(entries) {
  send({ type: "transcript_mirror", filePath: transcriptFile, entries: entries.map((entry) => {
    const uuid = randomUUID();
    const saved = { uuid, parentUuid, isSidechain: false, ...entry };
    parentUuid = uuid;
    return saved;
  }) });
}

const text = (content) => typeof content === "string" ? content : content.map((block) => block.text ?? block.thinking ?? (block.type === "tool_use" ? "tool_use:" + block.name : block.type === "tool_result" ? "tool_result:" + text(block.content ?? "") : "")).join("");

function history() {
  const id = process.argv.find((arg) => arg.startsWith("--resume=")).slice("--resume=".length);
  const projects = join(process.env.CLAUDE_CONFIG_DIR, "projects");
  for (const project of readdirSync(projects)) {
    const file = join(projects, project, id + ".jsonl");
    try {
      const records = readFileSync(file, "utf8").trim().split("\\n").map((line) => JSON.parse(line));
      transcriptFile = file;
      parentUuid = records.at(-1)?.uuid ?? null;
      const known = new Set(records.map((record) => record.uuid));
      if (records.some((record) => record.parentUuid && !known.has(record.parentUuid))) throw new Error("The transcript lost a parent.");
      return records.map((record) => ({ role: record.type, text: record.attachment ? record.attachment.type : text(record.message.content) }));
    } catch {}
  }
  return [];
}

function reply(text) {
  mirror([{ type: "assistant", message: { id: "msg_reply", type: "message", role: "assistant", content: [{ type: "text", text }] } }]);
  event({ type: "message_start", message: { id: "msg_reply", usage: { input_tokens: 20, output_tokens: 0 } } });
  event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  event({ type: "content_block_stop", index: 0 });
  event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 6 } });
  event({ type: "message_stop" });
  frame({ type: "result", subtype: "success", is_error: false, result: text, duration_ms: 1, duration_api_ms: 1, num_turns: 2, stop_reason: "end_turn", total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [] });
}

async function turn() {
  const past = history();
  log({ history: past });
  frame({ type: "system", subtype: "init" });

  const listed = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  log({ tools: (listed.result?.tools ?? []).map((tool) => ({ name: tool.name, schema: tool.inputSchema })) });

  mirror([{ type: "attachment", attachment: { type: "prompt_snapshot", systemPrompt: ["stale"] } }, { type: "attachment", attachment: { type: "environment" } }]);

  if (past.some((entry) => entry.text.includes("tool_result:"))) {
    const found = past.find((entry) => entry.text.includes("tool_result:")).text.split("tool_result:")[1];
    reply("Earlier the shelf held " + found.trim());
    return;
  }

  event({ type: "message_start", message: { id: "msg_tool", usage: { input_tokens: 12, output_tokens: 0 } } });
  event({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_shelf", name: "mcp__pi__read", input: {} } });
  event({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ path: "shelf.txt" }) } });
  event({ type: "content_block_stop", index: 0 });
  event({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 8 } });
  event({ type: "message_stop" });
  mirror([{ type: "assistant", message: { id: "msg_tool", type: "message", role: "assistant", content: [{ type: "thinking", thinking: "The shelf is in a file.", signature: "c2lnbmVk" }, { type: "tool_use", id: "toolu_shelf", name: "mcp__pi__read", input: { path: "shelf.txt" } }] } }]);

  const called = await mcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read", arguments: { path: "shelf.txt" }, _meta: { "claudecode/toolUseId": "toolu_shelf" } } });
  const result = (called.result?.content ?? []).map((block) => block.text ?? "").join("");
  log({ result });
  mirror([{ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_shelf", content: result }] } }]);
  found = result.trim();
  reply("The shelf holds " + found);
}

let found = "";

function followUp(content) {
  log({ followUp: text(content) });
  mirror([{ type: "user", message: { role: "user", content } }]);
  reply("Earlier the shelf held " + found);
}

let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf("\\n"); end >= 0; end = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, end).trim();
    buffer = buffer.slice(end + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    if (message.type === "control_request" && message.request.subtype === "initialize") {
      log({ system: message.request.systemPrompt });
      send({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: {} } });
      void turn();
    } else if (message.type === "user") {
      followUp(message.message.content);
    } else if (message.type === "control_response") {
      pending.get(message.response.request_id)?.(message.response.response?.mcp_response ?? {});
      pending.delete(message.response.request_id);
    }
  }
});
process.stdin.on("end", () => process.exit(0));
`;

const fakeNpm = (node: string, bridge: string, log: string) => `#!${node}
const { appendFileSync, mkdirSync, symlinkSync } = require("node:fs");
const { dirname, join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(" ") + "\\n");
if (args[0] === "install") {
  const target = join(args[args.indexOf("--prefix") + 1], "node_modules", args[1]);
  mkdirSync(dirname(target), { recursive: true });
  symlinkSync(${JSON.stringify(bridge)}, target, "dir");
}
`;

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}

async function pathWithoutClaude(): Promise<string> {
  const directories = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const kept: string[] = [];

  for (const directory of directories)
    if (!(await exists(path.join(directory, "claude")))) kept.push(directory);

  return kept.join(path.delimiter);
}

async function piAccounts(
  database: Database,
  dataDirectory: string,
  pi: ScriptedPi,
  extensions: PiExtensions,
) {
  const runtime = new PiRuntime({
    dataDirectory,
    database,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: () => database.hasSealedSecrets(),
    }),
    nativeProviders: [pi.provider],
    extensions,
  });

  const accounts = new AgentAccountManager(database, dataDirectory, runtime);
  const agentAccountId = (await database.snapshot()).agentAccounts.find(
    (account) => account.harnessId === "pi",
  )?.id;

  assert.ok(agentAccountId, "Every database holds the default Pi account.");
  await accounts.setDefault(agentAccountId, fauxModel, null);

  return { accounts, agentAccountId, account: runtime.account(agentAccountId) };
}

function startOn(threads: Threads, projectId: string, agentAccountId: string, model: string) {
  return threads.manager.start({
    type: "start-mission",
    projectId,
    agentAccountId,
    model,
    effort: null,
    approvalMode: "auto",
    mode: "checkout",
    prompt: "What is on the shelf?",
    context: { mentions: [], attachmentIds: [] },
  });
}

const assistantText = (threads: Threads, missionId: string) => {
  const replies = new Set(
    threads.events.flatMap((event) =>
      event.type === "message-start" && event.role === "assistant" && event.missionId === missionId
        ? [event.messageId]
        : [],
    ),
  );

  return threads.events
    .flatMap((event) =>
      event.type === "message-delta" && replies.has(event.messageId) ? [event.text] : [],
    )
    .join("");
};

const threadErrors = (threads: Threads, missionId: string, status: RunStatus) =>
  [
    status.message ?? "",
    ...threads.events.flatMap((event) =>
      event.missionId === missionId && event.type === "notice" ? [event.text] : [],
    ),
    assistantText(threads, missionId),
  ].join("\n");

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-bridge-")))),
    (directory) =>
      attempt(async () => {
        const bridge = process.env.CHEF_TEST_BRIDGE;

        assert.ok(bridge, "the test runner names the checkout.");

        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");
        const fakeBin = path.join(directory, "fake-bin");
        const claudeLog = path.join(directory, "claude.log");
        const npmLog = path.join(directory, "npm.log");

        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(fakeBin);
        await writeFile(path.join(fakeBin, "claude"), fakeClaude(process.execPath, claudeLog), {
          mode: 0o755,
        });

        await writeFile(path.join(fakeBin, "npm"), fakeNpm(process.execPath, bridge, npmLog), {
          mode: 0o755,
        });

        await writeFile(path.join(repository.repositoryPath, "shelf.txt"), shelfToken);

        const first = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database: first });
            const originalPath = process.env.PATH;

            process.env.PATH = [fakeBin, originalPath].join(path.delimiter);
            await extensions.install(bridgeSource);
            assert.deepEqual(await first.piPackages(), [bridgeSource]);

            const installs = (await readFile(npmLog, "utf8"))
              .split("\n")
              .filter((line) => line.startsWith("install "));

            assert.equal(installs.length, 1, installs.join("\n"));
            assert.ok(installs[0]?.includes("chef-claude-bridge"), installs[0]);
            process.env.PATH = originalPath;

            const [installed] = (await extensions.catalog()).extensions;

            assert.ok(installed);
            assert.deepEqual(
              [installed.name, installed.enabled, installed.source],
              ["chef-claude-bridge", true, bridgeSource],
            );

            assert.equal(
              (await extensions.setEnabled(installed.path, false)).extensions[0]?.enabled,
              false,
            );
          }).pipe(Effect.ensuring(attempt(() => first.close()).pipe(Effect.orDie))),
        );

        const database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database });

            const [installed] = (await extensions.catalog()).extensions;

            assert.ok(installed);
            assert.equal(installed.enabled, false);

            const projectId = await database.createProject("Pantry", [repository]);
            const offPi = scriptedPi();
            const offAccounts = await piAccounts(database, dataDirectory, offPi, extensions);
            const offThreads = new Threads(database, dataDirectory, offAccounts.accounts);

            offPi.script(reply("Nothing bridged."));
            await offThreads.completed(
              await offThreads.start(projectId, offAccounts.agentAccountId, "auto", "Look around."),
            );

            assert.equal(
              await offAccounts.account.availableModel("claude-bridge", "claude-haiku-4-5"),
              undefined,
              "a turned-off bridge loaded",
            );

            assert.equal(
              (await extensions.setEnabled(installed.path, true)).extensions[0]?.enabled,
              true,
            );

            const pi = scriptedPi();
            const { accounts, agentAccountId, account } = await piAccounts(
              database,
              dataDirectory,
              pi,
              extensions,
            );

            const bridgeSessions: unique symbol = Symbol.for("chef.claude-bridge.sessions");
            // SAFETY: the bridge keeps its open sessions in this globalThis registry, filled only when a session binds its extensions.
            const shared = globalThis as typeof globalThis & {
              [bridgeSessions]?: ReadonlyMap<string, unknown>;
            };

            let openBridgeSessions = -1;

            pi.script(() => {
              openBridgeSessions = shared[bridgeSessions]?.size ?? 0;

              return reply("Read only.");
            });

            const restricted = await runPromise(
              Effect.scoped(
                Effect.gen(function* () {
                  const session = yield* openPiSession({
                    pi: account,
                    environment: process.env,
                    workspace: { cwd: repository.repositoryPath },
                    options: { model: fauxModel, effort: null },
                    resume: Option.none(),
                    tools: ["Read"],
                  });

                  yield* session.startTurn({ prompt: "Peek." });

                  return yield* session.events.pipe(Stream.runDrain, Effect.exit);
                }),
              ),
            );

            assert.ok(
              Exit.isSuccess(restricted),
              Exit.isFailure(restricted) ? Cause.pretty(restricted.cause) : "",
            );

            assert.equal(openBridgeSessions, 0, "a restricted run started the Claude bridge");

            const kept = new LiveSessions();
            const threads = new Threads(database, dataDirectory, accounts, { sessions: kept });

            pi.script(reply("Bridged."));
            await threads.completed(
              await threads.start(projectId, agentAccountId, "auto", "Load the bridge."),
            );

            const registered = await account.availableModel("claude-bridge", "claude-haiku-4-5");

            assert.equal(registered?.api, "claude-bridge");

            const searchable = await pathWithoutClaude();

            process.env.CHEF_TOOLS_PATH_ONLY = "1";
            process.env.PATH = searchable;

            const missing = await startOn(threads, projectId, agentAccountId, bridgeModel);
            const missingStatus = await threads.ended(missing.id);
            const missingErrors = threadErrors(threads, missing.id, missingStatus);

            assert.equal(missingStatus.status, "failed", missingErrors);
            assert.ok(
              missingErrors.includes("Chef can't find Claude Code"),
              `the thread doesn't explain the missing claude: ${missingErrors}`,
            );

            process.env.PATH = [fakeBin, searchable].join(path.delimiter);

            const before = threads.events.length;
            const bridged = await startOn(threads, projectId, agentAccountId, bridgeModel);
            const bridgedStatus = await threads.ended(bridged.id, before);

            assert.equal(
              bridgedStatus.status,
              "completed",
              threadErrors(threads, bridged.id, bridgedStatus),
            );

            assert.ok(
              assistantText(threads, bridged.id).includes(`The shelf holds ${shelfToken}`),
              assistantText(threads, bridged.id),
            );

            const log = (await readFile(claudeLog, "utf8"))
              .trim()
              .split("\n")
              .map((line) => decodeLogEntry(line));

            const spawned = log.find((entry) => entry.args !== undefined);

            assert.ok(spawned, "the bridge never started claude");
            assert.ok(
              JSON.stringify(spawned.args).includes('"--model=claude-haiku-4-5"'),
              JSON.stringify(spawned.args),
            );

            assert.equal(spawned.cwd, repository.repositoryPath);

            const system = log.find((entry) => entry.system !== undefined)?.system ?? [];

            assert.ok(
              system.join("\n").includes("running inside pi"),
              `Claude didn't get Pi's own system prompt: ${system.join("\n").slice(0, 300)}`,
            );

            const read = log
              .flatMap((entry) => entry.tools ?? [])
              .find((tool) => tool.name === "read");

            assert.ok(
              JSON.stringify(read?.schema).includes('"path"'),
              `Pi's read tool lost its schema: ${JSON.stringify(read)}`,
            );

            const first = log.find((entry) => entry.history !== undefined)?.history;

            assert.deepEqual(
              first?.map((entry) => entry.role),
              ["user"],
            );

            assert.ok(first?.[0]?.text.includes("What is on the shelf?"), JSON.stringify(first));

            assert.ok(log.some((entry) => entry.result?.includes(shelfToken)));

            const beforeFollowUp = threads.events.length;

            await threads.manager.send({
              type: "send-message",
              missionId: bridged.id,
              prompt: "What did you find?",
              model: bridgeModel,
              effort: null,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [] },
            });

            await threads.settle(async () =>
              assistantText(threads, bridged.id).includes(`Earlier the shelf held ${shelfToken}`),
            );

            const after = (await readFile(claudeLog, "utf8"))
              .trim()
              .split("\n")
              .map((line) => decodeLogEntry(line));

            assert.equal(
              after.filter((entry) => entry.args !== undefined).length,
              1,
              "the follow-up started another claude instead of continuing the open one",
            );

            assert.deepEqual(
              after
                .flatMap((entry) => (entry.followUp === undefined ? [] : [entry.followUp]))
                .map((sent) => sent.includes("What did you find?") && !sent.includes(shelfToken)),
              [true],
              "the follow-up should carry only the new message, not the history",
            );

            await threads.ended(bridged.id, beforeFollowUp);
            await kept.close();

            const beforeRestart = threads.events.length;

            await threads.manager.send({
              type: "send-message",
              missionId: bridged.id,
              prompt: "And after a restart?",
              model: bridgeModel,
              effort: null,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [] },
            });

            const restarted = await threads.ended(bridged.id, beforeRestart);

            assert.equal(
              restarted.status,
              "completed",
              threadErrors(threads, bridged.id, restarted),
            );

            const resumed =
              (await readFile(claudeLog, "utf8"))
                .trim()
                .split("\n")
                .map((line) => decodeLogEntry(line))
                .findLast((entry) => entry.history !== undefined)?.history ?? [];

            assert.deepEqual(
              resumed.map(({ role }) => role),
              ["user", "attachment", "assistant", "user", "assistant", "user", "assistant", "user"],
              "a restart should continue Claude's own transcript, without its saved system prompt",
            );

            assert.equal(resumed[1]?.text, "environment");
            assert.ok(
              resumed[2]?.text.includes("The shelf is in a file."),
              "Claude's thinking was lost",
            );

            assert.ok(resumed.at(-1)?.text.includes("And after a restart?"));

            assert.equal(pi.unanswered(), 0);
            await kept.close();
            assert.equal(
              await exists(path.join(directory, ".pi")),
              false,
              "the bridge wrote to ~/.pi",
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Claude bridge: installed from npm, toggled across a restart, skipped in restricted runs; it reported a missing claude, streamed a bridged tool turn and continued it after a restart.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
