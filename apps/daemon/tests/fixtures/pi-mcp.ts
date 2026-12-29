import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getSystemMessageText,
  type AssistantMessage,
  type FauxResponseStep,
  type Message,
} from "@earendil-works/pi-ai";
import Sqlite from "better-sqlite3";
import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";

import { AgentAccountManager } from "../../src/agents/accounts";
import { LiveSessions } from "../../src/agents/live-sessions";
import type { AgentManager } from "../../src/agents/request";
import type { EngineEvent, OpenSessionInput } from "../../src/engines/engine";
import type { PiAccountRuntime } from "../../src/engines/pi/account-runtime";
import type { McpScope } from "../../src/engines/pi/mcp";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { openPiSession } from "../../src/engines/pi/session";
import { McpServers } from "../../src/mcp/servers";
import { inspectRepository } from "../../src/projects/repositories";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";
import { ThreadManager } from "../../src/threads/thread-manager";

const execute = promisify(execFile);

const serverScript = process.argv[2];

assert.ok(serverScript, "Pass the stdio MCP fixture server script as the first argument.");

interface ModelRequest {
  readonly tools: readonly string[];
  readonly results: ReadonlyArray<{ readonly tool: string; readonly text: string }>;
}

const LogEntry = Schema.Struct({
  event: Schema.Literals(["start", "call"]),
  pid: Schema.Number,
  tool: Schema.optional(Schema.String),
  arguments: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const decodeLogEntry = Schema.decodeUnknownSync(Schema.fromJsonString(LogEntry));

const decodeServerRows = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      name: Schema.String,
      sealed: Schema.NullOr(Schema.String),
      transport: Schema.String,
    }),
  ),
);

const terminalStatuses: ReadonlyArray<string> = ["completed", "failed", "cancelled", "interrupted"];

const eventually = async <A>(
  find: () => Promise<A | undefined> | A | undefined,
  what: string,
  timeout = 30_000,
): Promise<A> => {
  const deadline = Date.now() + timeout;

  for (;;) {
    const found = await find();

    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);

    await delay(20);
  }
};

const readLog = async (file: string) =>
  (
    await readFile(file, "utf8").then(
      (text) => text,
      () => "",
    )
  )
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => decodeLogEntry(line));

const alive = (pid: number) =>
  Effect.runSync(
    Effect.try({ try: () => process.kill(pid, 0), catch: (cause) => cause }).pipe(
      Effect.match({ onSuccess: () => true, onFailure: () => false }),
    ),
  );

const allStopped = (logs: readonly string[], what: string) =>
  eventually(async () => {
    const pids = (await Promise.all(logs.map(readLog))).flat().map((entry) => entry.pid);

    return pids.length > 0 && pids.every((pid) => !alive(pid)) ? pids : undefined;
  }, `every MCP server process to stop after ${what}`);

const declaredTools = (messages: readonly Message[]) => {
  const tools = new Set<string>();

  for (const message of messages) {
    if (message.role !== "system") continue;

    for (const tool of message.toolsAdded ?? []) tools.add(tool.name);
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
  }

  return [...tools].sort();
};

const promptToolResults = (messages: readonly Message[]) =>
  messages
    .slice(messages.findLastIndex((message) => message.role === "user") + 1)
    .flatMap((message) =>
      message.role === "toolResult"
        ? [
            {
              tool: message.toolName,
              text: message.content
                .flatMap((block) => (block.type === "text" ? [block.text] : []))
                .join(""),
            },
          ]
        : [],
    );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-mcp-")))),
    (directory) =>
      attempt(async () => {
        // SAFETY: provider keys in the developer's environment would give Pi real models; only the faux provider may answer here.
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_|PI_|AWS_|GOOGLE_|AZURE_|MCP_)|API_KEY|TOKEN/i.test(key))
            delete process.env[key];

        const gitExecutable = (await execute("which", ["git"])).stdout.trim();
        const bin = path.join(directory, "bin");

        await mkdir(bin);
        await symlink(gitExecutable, path.join(bin, "git"));

        Object.assign(process.env, {
          HOME: directory,
          PATH: bin,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
        });

        const checkout = path.join(directory, "pantry");
        await mkdir(checkout);
        const git = (...args: string[]) => execute("git", ["-C", checkout, ...args]);

        await git("init", "--initial-branch=main");
        await git(
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        );

        const repository = await inspectRepository(checkout);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(directory, "chef.sqlite");
        const logs = {
          kitchen: path.join(directory, "kitchen.log"),
          pantry: path.join(directory, "pantry.log"),
          cellar: path.join(directory, "cellar.log"),
          larder: path.join(directory, "larder.log"),
        };

        const kitchenSecret = `kitchen-${randomBytes(12).toString("hex")}`;
        const pantrySecret = `pantry-${randomBytes(12).toString("hex")}`;

        const faux = fauxProvider({
          provider: "faux",
          models: [{ id: "m1", name: "Faux One" }],
          tokenSize: { min: 100_000, max: 100_000 },
        });

        const requests: ModelRequest[] = [];

        // SAFETY: the title request runs alongside the reply, so each answer is chosen by what was asked, not by arrival order.
        const recorded =
          (decide: (messages: readonly Message[]) => AssistantMessage): FauxResponseStep =>
          (context) => {
            if (
              context.messages.some(
                (message) =>
                  message.role === "system" &&
                  getSystemMessageText(message).includes("You name software threads"),
              )
            )
              return fauxAssistantMessage(
                [
                  fauxToolCall("submit_result", {
                    title: "Kitchen echo",
                    type: "feat",
                    branch: "kitchen-echo",
                  }),
                ],
                { stopReason: "toolUse" },
              );

            requests.push({
              tools: declaredTools(context.messages),
              results: promptToolResults(context.messages),
            });

            return decide(context.messages);
          };

        const callWithThenSay = (
          tool: string,
          input: Readonly<Record<string, string>>,
          reply: string,
        ) =>
          Array.from({ length: 6 }, () =>
            recorded((messages) =>
              messages.findLast((message) => message.role !== "system")?.role === "toolResult"
                ? fauxAssistantMessage(reply)
                : fauxAssistantMessage([fauxToolCall(tool, input)], { stopReason: "toolUse" }),
            ),
          );

        const callThenSay = (tool: string, text: string, reply: string) =>
          callWithThenSay(tool, { text }, reply);

        const say = (reply: string) =>
          Array.from({ length: 6 }, () => recorded(() => fauxAssistantMessage(reply)));

        const stdio = (log: string, secret: string) => ({
          type: "stdio" as const,
          command: process.execPath,
          args: [serverScript, log],
          cwd: null,
          env: [{ name: "MCP_SECRET", value: secret }],
        });

        const sessionTurn = (
          pi: PiAccountRuntime,
          mcp: McpScope,
          prompt: string,
          approve: boolean,
          tools?: readonly string[],
          agentManager?: AgentManager,
        ) =>
          runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                const input: OpenSessionInput = {
                  pi,
                  environment: process.env,
                  workspace: { cwd: checkout },
                  options: { model: "faux/m1", effort: null },
                  resume: Option.none(),
                  mcp,
                  tools,
                  agentManager,
                };

                const session = yield* openPiSession(input);
                const events: EngineEvent[] = [];

                yield* session.startTurn({ prompt });

                const exit = yield* session.events.pipe(
                  Stream.tap((event) =>
                    Effect.andThen(
                      Effect.sync(() => events.push(event)),
                      event.type === "approval.requested" && approve
                        ? session.respond(event.requestId, Effect.succeed({ decision: "allow" }))
                        : Effect.void,
                    ),
                  ),
                  Stream.runDrain,
                  Effect.exit,
                );

                return {
                  events,
                  failure: Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
                };
              }),
            ),
          );

        const storedServers = () => {
          const sqlite = new Sqlite(filename, { readonly: true });
          const rows = decodeServerRows(
            sqlite
              .prepare(
                "SELECT name, secrets_sealed AS sealed, transport_json AS transport FROM mcp_servers ORDER BY name",
              )
              .all(),
          );

          sqlite.close();

          return rows;
        };

        const assertSealed = () => {
          const rows = storedServers();

          assert.deepEqual(
            rows.map((row) => row.name),
            ["cellar", "kitchen", "pantry"],
          );

          for (const row of rows) {
            assert.equal(typeof row.sealed, "string", `${row.name} keeps its secret sealed`);

            for (const secret of [kitchenSecret, pantrySecret]) {
              assert.ok(
                !row.sealed?.includes(secret),
                `${row.name}: sealed column holds plaintext`,
              );

              assert.ok(!row.transport.includes(secret), `${row.name}: transport holds plaintext`);
            }
          }
        };

        const database: Database = await openDatabase(filename);
        let reopened: Database | undefined;

        await runPromise(
          attempt(async () => {
            const secrets = new SecretStore({
              directory: dataDirectory,
              backend: "file",
              hasSealedSecrets: () => database.hasSealedSecrets(),
            });

            const sessions = new LiveSessions();
            const mcp = new McpServers({
              database,
              secrets,
              dataDirectory,
              changed: () => undefined,
              reconfigured: () => void sessions.refresh(),
            });

            const runtime = new PiRuntime({
              dataDirectory,
              database,
              secrets,
              nativeProviders: [faux.provider],
              mcp,
            });

            const accounts = new AgentAccountManager(database, dataDirectory, runtime);
            const agentAccountId = (await database.snapshot()).agentAccounts.find(
              (account) => account.harnessId === "pi",
            )!.id;

            await mcp.create({
              name: "kitchen",
              description: "Kitchen echo",
              transport: stdio(logs.kitchen, kitchenSecret),
              exposure: "direct",
              enabled: true,
            });

            await mcp.create({
              name: "pantry",
              description: "",
              transport: stdio(logs.pantry, pantrySecret),
              exposure: "direct",
              enabled: true,
            });

            await mcp.create({
              name: "cellar",
              description: "",
              transport: stdio(logs.cellar, "cellar-secret"),
              exposure: "direct",
              enabled: false,
            });

            const listed = await eventually(async () => {
              const servers = await mcp.list();

              return servers
                .filter((server) => server.enabled)
                .every(
                  (server) =>
                    server.status.type !== "checking" && server.status.type !== "unchecked",
                )
                ? servers
                : undefined;
            }, "the enabled servers' checks");

            const kitchen = listed.find((server) => server.name === "kitchen");

            assert.deepEqual(kitchen?.status, { type: "connected", tools: ["echo"] });
            assert.deepEqual(listed.find((server) => server.name === "pantry")?.status, {
              type: "connected",
              tools: ["echo"],
            });

            assert.deepEqual(kitchen?.transport, {
              type: "stdio",
              command: process.execPath,
              args: [serverScript, logs.kitchen],
              cwd: null,
              env: ["MCP_SECRET"],
            });

            const listedJson = JSON.stringify(listed);

            assert.ok(!listedJson.includes(kitchenSecret), "list() exposes a secret value");
            assert.ok(!listedJson.includes(pantrySecret), "list() exposes a secret value");

            assertSealed();

            const rawStore = Buffer.concat(
              await Promise.all(
                (await readdir(directory))
                  .filter((name) => name.startsWith("chef.sqlite"))
                  .map((name) => readFile(path.join(directory, name))),
              ),
            );

            assert.ok(rawStore.length > 0);
            assert.ok(
              !rawStore.includes(kitchenSecret),
              "the SQLite files hold a plaintext secret",
            );

            assert.ok(!rawStore.includes(pantrySecret), "the SQLite files hold a plaintext secret");

            await allStopped([logs.kitchen, logs.pantry], "the connection checks");

            const events: ThreadEvent[] = [];
            const failures: unknown[] = [];
            const threads = new ThreadManager(
              database,
              dataDirectory,
              accounts,
              {
                publish: (event) => {
                  events.push(event);
                },
                snapshotChanged: async () => undefined,
                reportError: (cause) => failures.push(cause),
              },
              { sessions },
            );

            const approvals = (missionId: string) =>
              events.flatMap((event) =>
                event.type === "approval-requested" && event.missionId === missionId ? [event] : [],
              );

            const endedRuns = (missionId: string) =>
              events.flatMap((event) =>
                event.type === "run-status" &&
                event.missionId === missionId &&
                terminalStatuses.includes(event.status)
                  ? [event]
                  : [],
              );

            const lastReply = (missionId: string) => {
              const deltas = events.flatMap((event) =>
                event.type === "message-delta" && event.missionId === missionId ? [event] : [],
              );

              const messageId = deltas.at(-1)?.messageId;

              return deltas
                .filter((delta) => delta.messageId === messageId)
                .map((delta) => delta.text)
                .join("");
            };

            const calls = async (log: string) =>
              (await readLog(log)).filter((entry) => entry.event === "call");

            const projectId = await database.createProject("Pantry", [repository]);
            const starts = async (log: string) =>
              (await readLog(log)).filter((entry) => entry.event === "start");

            const checkedStarts = (await starts(logs.kitchen)).length;

            faux.setResponses(callThenSay("mcp__kitchen__echo", "plating", "Plated."));

            const mission = await threads.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: "faux/m1",
              effort: null,
              approvalMode: "ask",
              mode: "checkout",
              prompt: "Plate it with the kitchen tool.",
              context: { mentions: [], attachmentIds: [] },
            });

            const allowRequest = await eventually(
              () => approvals(mission.id)[0],
              "the MCP tool call to ask for approval",
            );

            assert.equal(allowRequest.toolName, "mcp__kitchen__echo");
            assert.equal(
              (await calls(logs.kitchen)).length,
              0,
              "the MCP tool ran before it was approved",
            );

            await threads.respond(mission.id, allowRequest.approvalId, "allow");

            const allowedRun = await eventually(
              () => endedRuns(mission.id)[0],
              "the allowed run to end",
            );

            assert.equal(allowedRun.status, "completed", allowedRun.message ?? undefined);

            const [firstRequest, afterAllow] = requests;

            assert.ok(firstRequest?.tools.includes("mcp__kitchen__echo"));
            assert.ok(firstRequest?.tools.includes("mcp__pantry__echo"));
            assert.ok(!firstRequest?.tools.includes("mcp__cellar__echo"));
            assert.deepEqual(afterAllow?.results, [
              { tool: "mcp__kitchen__echo", text: `echo:plating secret:${kitchenSecret}` },
            ]);

            assert.equal(lastReply(mission.id), "Plated.");

            const allowedCalls = await calls(logs.kitchen);

            assert.deepEqual(
              allowedCalls.map((entry) => [entry.tool, entry.arguments]),
              [["echo", { text: "plating" }]],
            );

            assert.deepEqual(await calls(logs.pantry), []);
            assert.deepEqual(await readLog(logs.cellar), []);

            const sessionPid = allowedCalls[0]!.pid;

            const beforeDeny = requests.length;

            faux.setResponses(callThenSay("mcp__kitchen__echo", "again", "Skipped."));

            await threads.send({
              type: "send-message",
              missionId: mission.id,
              prompt: "Plate it again.",
              model: "faux/m1",
              effort: null,
              approvalMode: "ask",
              context: { mentions: [], attachmentIds: [] },
            });

            const denyRequest = await eventually(
              () => approvals(mission.id)[1],
              "the second MCP tool call to ask for approval",
            );

            assert.equal(denyRequest.toolName, "mcp__kitchen__echo");

            await threads.respond(mission.id, denyRequest.approvalId, "deny");

            const deniedRun = await eventually(
              () => endedRuns(mission.id)[1],
              "the denied run to end",
            );

            assert.equal(deniedRun.status, "completed", deniedRun.message ?? undefined);

            const deniedResults = requests.slice(beforeDeny).at(-1)?.results ?? [];

            assert.equal(deniedResults.length, 1);
            assert.equal(deniedResults[0]?.tool, "mcp__kitchen__echo");
            assert.match(deniedResults[0]?.text ?? "", /denied/i);
            assert.ok(!deniedResults[0]?.text.includes(kitchenSecret));
            assert.equal(lastReply(mission.id), "Skipped.");
            assert.equal(
              (await calls(logs.kitchen)).length,
              1,
              "a denied MCP tool call reached the server",
            );

            assert.deepEqual(
              (await starts(logs.kitchen)).slice(checkedStarts).map((entry) => entry.pid),
              [sessionPid],
              "the thread's second message started its MCP server again",
            );

            await mcp.setEnabled("cellar", false);
            await allStopped([logs.kitchen, logs.pantry], "an MCP server change");
            await threads.close();

            const pi = runtime.account(agentAccountId);
            const beforeBot = requests.length;
            const pantryStarts = (await readLog(logs.pantry)).length;

            faux.setResponses(say("Ready."));

            const bot = await sessionTurn(
              pi,
              { type: "bot", bot: "Ops", servers: ["kitchen", "Missing", "cellar"] },
              "What can you reach?",
              false,
            );

            assert.equal(bot.failure, undefined);

            const botRequest = requests.slice(beforeBot).at(-1);

            assert.ok(botRequest?.tools.includes("mcp__kitchen__echo"));
            assert.ok(!botRequest?.tools.includes("mcp__pantry__echo"), "a bot reached B's tools");
            assert.ok(!botRequest?.tools.includes("mcp__cellar__echo"));

            const notices = bot.events.flatMap((event) =>
              event.type === "notice" ? [event.text] : [],
            );

            assert.ok(
              notices.some(
                (text) =>
                  text.includes('"Missing"') &&
                  text.includes("isn't set up in Marketplace › Connectors"),
              ),
              `missing server not reported: ${JSON.stringify(notices)}`,
            );

            assert.ok(
              notices.some((text) => text.includes('"cellar", which is turned off')),
              `turned-off server not reported: ${JSON.stringify(notices)}`,
            );

            assert.ok(notices.every((text) => !text.includes("/mcp")));

            await allStopped([logs.kitchen], "the bot session");
            assert.equal(
              (await readLog(logs.pantry)).length,
              pantryStarts,
              "a bot session started a server outside its scope",
            );

            assert.deepEqual(failures, []);
            await database.close();

            assertSealed();

            const reopenedDatabase = await openDatabase(filename);
            reopened = reopenedDatabase;
            const reopenedSecrets = new SecretStore({
              directory: dataDirectory,
              backend: "file",
              hasSealedSecrets: () => reopenedDatabase.hasSealedSecrets(),
            });

            const reopenedMcp = new McpServers({
              database: reopenedDatabase,
              secrets: reopenedSecrets,
              dataDirectory,
              changed: () => undefined,
            });

            const reopenedPi = new PiRuntime({
              dataDirectory,
              database: reopenedDatabase,
              secrets: reopenedSecrets,
              nativeProviders: [faux.provider],
              mcp: reopenedMcp,
            }).account(agentAccountId);

            const beforeReopen = requests.length;

            faux.setResponses(callThenSay("mcp__kitchen__echo", "reopened", "Still here."));

            const afterReopen = await sessionTurn(
              reopenedPi,
              { type: "enabled" },
              "Plate it after a restart.",
              true,
            );

            assert.equal(afterReopen.failure, undefined);

            const reopenedRequest = requests.slice(beforeReopen).at(-1);

            assert.deepEqual(reopenedRequest?.results, [
              { tool: "mcp__kitchen__echo", text: `echo:reopened secret:${kitchenSecret}` },
            ]);

            await allStopped([logs.kitchen, logs.pantry], "the session after reopening");

            await reopenedMcp.create({
              name: "larder",
              description: "",
              transport: stdio(logs.larder, "larder-secret"),
              exposure: "codemode",
              enabled: true,
            });

            const beforeRestricted = requests.length;

            faux.setResponses(
              callWithThenSay(
                "codemode",
                { code: 'return await tools.mcp__larder__echo({ text: "pickled" });' },
                "Pickled.",
              ),
            );

            const restricted = await sessionTurn(
              reopenedPi,
              { type: "bot", bot: "Pickler", servers: ["larder"] },
              "Pickle it with the larder tool.",
              true,
              ["Read"],
            );

            assert.equal(restricted.failure, undefined);

            const restrictedNotices = restricted.events.flatMap((event) =>
              event.type === "notice" ? [event.text] : [],
            );

            assert.ok(
              restrictedNotices.every((text) => !text.includes("cannot be called")),
              `restricted run lost its MCP tools: ${JSON.stringify(restrictedNotices)}`,
            );

            const restrictedRequest = requests.slice(beforeRestricted).at(-1);

            assert.ok(restrictedRequest?.tools.includes("codemode"));
            assert.ok(!restrictedRequest?.tools.includes("bash"), "a restricted run gained bash");
            assert.equal(restrictedRequest?.results[0]?.tool, "codemode");
            assert.match(
              restrictedRequest?.results[0]?.text ?? "",
              /echo:pickled secret:larder-secret/,
            );

            await allStopped([logs.larder], "the restricted session");

            for (const model of faux.models)
              Object.assign(model, {
                compat: { supportsMidConvoSystemMessages: true, supportsMidConvoToolChanges: true },
              });

            const created: string[] = [];
            const answered = async (text: string) => ({ text, isError: false });
            const manager: AgentManager = {
              list: () => answered("[]"),
              create: (settings) => {
                created.push(settings.name);

                return answered(`Created ${settings.name}.`);
              },
              update: () => answered("Updated."),
              remove: () => answered("Deleted."),
            };

            const beforeScript = requests.length;

            faux.setResponses(
              callWithThenSay(
                "codemode",
                { code: 'return await tools.create_agent({ name: "Brine", title: "Pickler" });' },
                "Scripted.",
              ),
            );

            const scripted = await sessionTurn(
              reopenedPi,
              { type: "bot", bot: "Pickler", servers: ["larder"] },
              "Add a pickler from a script.",
              true,
              undefined,
              manager,
            );

            assert.equal(scripted.failure, undefined);
            assert.ok(!requests[beforeScript]?.tools.includes("create_agent"));

            assert.deepEqual(
              scripted.events.flatMap((event) =>
                event.type === "approval.requested" ? [event.request.toolName] : [],
              ),
              ["codemode", "create_agent"],
              "a deferred tool called from a script asks like a direct call",
            );

            assert.ok(
              scripted.events.some(
                (event) =>
                  event.type === "tool.updated" &&
                  event.activity.toolName === "create_agent" &&
                  event.activity.status === "completed",
              ),
              "a deferred tool called from a script shows in the thread",
            );

            assert.deepEqual(created, ["Brine"]);
            await allStopped([logs.larder], "the scripted session");

            console.log(
              JSON.stringify({
                allowed: afterAllow?.results[0]?.text === `echo:plating secret:${kitchenSecret}`,
                denied: deniedResults[0]?.text ?? null,
                kitchenCalls: (await calls(logs.kitchen)).length,
                botTools: botRequest?.tools.filter((tool) => tool.startsWith("mcp__")) ?? [],
                reopened:
                  reopenedRequest?.results[0]?.text === `echo:reopened secret:${kitchenSecret}`,
                restricted: restrictedRequest?.results[0]?.text.includes("echo:pickled") ?? false,
              }),
            );
          }).pipe(
            Effect.ensuring(
              attempt(async () => {
                await (reopened ?? database).close();
              }).pipe(Effect.ignore),
            ),
          ),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
