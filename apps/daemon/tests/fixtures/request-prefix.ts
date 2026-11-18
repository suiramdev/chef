import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import {
  contentText,
  createFauxCore,
  createProvider,
  getCurrentSystemMessage,
  getSystemMessageText,
  toToolDeclaration,
  type ClassifierModel,
  type ClassifierResult,
  type Message,
  type Model,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { AgentAccountManager } from "../../src/agents/accounts";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { McpServers } from "../../src/mcp/servers";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";
import { createPantry, isolate, reply, routeScriptedSteps, Threads } from "../controlled-pi";

// SAFETY: a provider cache hits only on a byte-identical prefix: the system prompt, the tool declarations, then the earlier messages. Chef rebuilds the Pi session for every message of a thread, so this captures the first model request of two consecutive messages and reports everything that differs in that prefix, whether the model sees it in the leading system message (APIs that collapse system messages) or as a system patch appended before the new prompt.

const serverScript = process.argv[2];

assert.ok(serverScript, "Pass the stdio MCP fixture server script as the first argument.");

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const usage = {
  input: 10,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 11,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.0001 },
};

// SAFETY: Auto picks a different level for each message, as it does when one message is harder than the last.
const levels = ["medium", "high"] as const;

function fauxAccount() {
  const requests: Message[][] = [];
  let judged = 0;

  const core = createFauxCore({
    api: "openai-responses",
    provider: "faux",
    models: [{ id: "cached", reasoning: true }],
    tokenSize: { min: 100_000, max: 100_000 },
  });

  const chat = core.models.map((model): Model<"openai-responses"> => ({
    ...model,
    api: "openai-responses",
    compat: { supportsMidConvoEffort: true },
  }));

  const judge: ClassifierModel<"typesafe-system-one"> = {
    type: "classifier",
    id: "judge",
    name: "Judge",
    api: "typesafe-system-one",
    provider: "faux",
    baseUrl: "http://127.0.0.1:9",
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8192,
  };

  const { script, unanswered } = routeScriptedSteps(core, (context) => {
    requests.push(structuredClone(context.messages));
  });

  const provider = createProvider({
    id: "faux",
    auth: { apiKey: { name: "Faux", resolve: async () => ({ auth: {} }) } },
    models: [...chat, judge],
    api: { stream: core.stream, streamSimple: core.streamSimple },
    classifiers: {
      "typesafe-system-one": {
        classify: async (model): Promise<ClassifierResult> => ({
          api: model.api,
          provider: model.provider,
          model: model.id,
          answers: {
            effort: {
              type: "choice",
              choice: levels[Math.min(judged++, levels.length - 1)],
              probabilities: {},
              confidence: 1,
            },
          },
          stopReason: "stop",
          usage,
          timestamp: Date.now(),
        }),
      },
    },
  });

  return { provider, requests, script, unanswered };
}

const lineDiff = (before: string, after: string) => {
  const was = new Set(before.split("\n"));
  const now = new Set(after.split("\n"));

  return [
    ...before.split("\n").flatMap((line) => (now.has(line) ? [] : [`- ${line}`])),
    ...after.split("\n").flatMap((line) => (was.has(line) ? [] : [`+ ${line}`])),
  ];
};

const declarations = (message: ReturnType<typeof getCurrentSystemMessage>) =>
  (message?.toolsAdded ?? []).map((tool) => ({
    name: tool.name,
    json: JSON.stringify(toToolDeclaration(tool)),
  }));

// SAFETY: the leading system message as an API without mid-conversation system messages sends it: every system message folded into one prompt and one tool list.
function headChanges(before: readonly Message[], after: readonly Message[]): string[] {
  const was = getCurrentSystemMessage([...before]);
  const now = getCurrentSystemMessage([...after]);
  const changes: string[] = [];
  const sections = new Set([
    ...Object.keys(was?.sections ?? {}),
    ...Object.keys(now?.sections ?? {}),
  ]);

  for (const name of sections) {
    const a = was?.sections?.[name] ?? "";
    const b = now?.sections?.[name] ?? "";

    if (a !== b) changes.push(`system section <${name}>:\n${lineDiff(a, b).join("\n")}`);
  }

  if (was && now && changes.length === 0 && getSystemMessageText(was) !== getSystemMessageText(now))
    changes.push("system prompt text");

  const toolsBefore = declarations(was);
  const toolsAfter = declarations(now);
  const byName = new Map(toolsBefore.map((tool) => [tool.name, tool.json]));
  const names = new Set(toolsAfter.map((tool) => tool.name));

  for (const tool of toolsAfter) {
    const previous = byName.get(tool.name);

    if (previous === undefined) changes.push(`tool added: ${tool.name}`);
    else if (previous !== tool.json)
      changes.push(`tool ${tool.name} declaration:\n${lineDiff(previous, tool.json).join("\n")}`);
  }

  for (const tool of toolsBefore)
    if (!names.has(tool.name)) changes.push(`tool removed: ${tool.name}`);

  const order = (tools: typeof toolsBefore) =>
    tools.map((tool) => tool.name).filter((name) => byName.has(name) && names.has(name));

  if (order(toolsBefore).join() !== order(toolsAfter).join())
    changes.push(`tool order: ${order(toolsBefore).join(", ")} -> ${order(toolsAfter).join(", ")}`);

  return changes;
}

// SAFETY: for APIs that keep later system messages in place, the earlier transcript must come back unchanged and the new message may add nothing but the prompt.
function appendedChanges(before: readonly Message[], after: readonly Message[]): string[] {
  const changes: string[] = [];
  const diverged = before.findIndex(
    (message, index) => JSON.stringify(message) !== JSON.stringify(after[index]),
  );

  if (diverged !== -1)
    changes.push(
      `message ${diverged} (${before[diverged]?.role}) differs from the earlier request:\n${lineDiff(JSON.stringify(before[diverged]), JSON.stringify(after[diverged])).join("\n")}`,
    );

  for (const message of after.slice(before.length)) {
    if (message.role !== "system") continue;

    const sections = Object.keys(message.sections ?? {});
    const added = (message.toolsAdded ?? []).map((tool) => tool.name);
    const removed = (message.toolsRemoved ?? []).map((tool) => tool.name);

    changes.push(
      `system patch before the new prompt: ${[
        ...(sections.length > 0 ? [`sections ${sections.join(", ")}`] : []),
        ...(added.length > 0 ? [`tools added ${added.join(", ")}`] : []),
        ...(removed.length > 0 ? [`tools removed ${removed.join(", ")}`] : []),
        ...(getSystemMessageText({ ...message, sections: undefined }).trim() ? ["text"] : []),
      ].join("; ")}`,
    );
  }

  return changes;
}

const eventually = async <A>(find: () => Promise<A | undefined> | A | undefined, what: string) => {
  const deadline = Date.now() + 30_000;

  for (;;) {
    const found = await find();

    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);

    await delay(20);
  }
};

const pids = async (log: string) =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter((line) => line.includes('"start"'))
    .map((line): number => JSON.parse(line).pid);

const alive = (pid: number) =>
  Effect.runSync(
    Effect.try({ try: () => process.kill(pid, 0), catch: (cause) => cause }).pipe(
      Effect.match({ onSuccess: () => true, onFailure: () => false }),
    ),
  );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-request-prefix-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);

        await writeFile(
          path.join(repository.repositoryPath, "AGENTS.md"),
          "Keep the pantry tidy.\n",
        );

        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });

        const files = {
          hold: path.join(directory, "hold"),
          release: path.join(directory, "release"),
          listed: path.join(directory, "larder-listed"),
          larderLog: path.join(directory, "larder.log"),
          kitchenLog: path.join(directory, "kitchen.log"),
        };

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const pi = fauxAccount();
            const secrets = new SecretStore({
              directory: dataDirectory,
              backend: "file",
              hasSealedSecrets: () => database.hasSealedSecrets(),
            });

            const mcp = new McpServers({
              database,
              secrets,
              dataDirectory,
              changed: () => undefined,
            });

            const runtime = new PiRuntime({
              dataDirectory,
              database,
              secrets,
              nativeProviders: [pi.provider],
              mcp,
            });

            const accounts = new AgentAccountManager(database, dataDirectory, runtime);
            const agentAccountId = (await database.snapshot()).agentAccounts.find(
              (account) => account.harnessId === "pi",
            )?.id;

            assert.ok(agentAccountId, "Every database holds the default Pi account.");
            await accounts.setDefault(agentAccountId, "faux/cached", null, false);

            // SAFETY: larder lists its tools through codemode and only has instructions, no configured description; kitchen declares its tools directly, so Pi waits for it before the first request. In the first message larder is still connecting then; in the second, kitchen answers only after larder connected.
            await mcp.create({
              name: "larder",
              description: "",
              transport: {
                type: "stdio",
                command: process.execPath,
                args: [serverScript, files.larderLog, "larder"],
                cwd: null,
                env: [
                  { name: "MCP_INSTRUCTIONS", value: "Stock levels of every shelf in the larder." },
                  { name: "MCP_WAIT_FOR", value: `${files.hold}:${files.release}` },
                  { name: "MCP_LISTED_FILE", value: files.listed },
                ],
              },
              exposure: "codemode",
              enabled: true,
            });

            await mcp.create({
              name: "kitchen",
              description: "Kitchen echo",
              transport: {
                type: "stdio",
                command: process.execPath,
                args: [serverScript, files.kitchenLog, "kitchen"],
                cwd: null,
                env: [{ name: "MCP_WAIT_FOR", value: `${files.release}:${files.listed}` }],
              },
              exposure: "direct",
              enabled: true,
            });

            await eventually(async () => {
              const servers = await mcp.list();

              return servers.every((server) => server.status.type === "connected")
                ? true
                : undefined;
            }, "the MCP servers' checks");

            await eventually(
              async () =>
                (await pids(files.larderLog)).every((pid) => !alive(pid)) ? true : undefined,
              "the checks' servers to stop",
            );

            await unlink(files.listed);
            await writeFile(files.hold, "");

            const projectId = await database.createProject("Pantry", [repository]);
            const threads = new Threads(database, dataDirectory, accounts);

            const ended = (missionId: string, count: number) =>
              threads.until(
                () =>
                  threads.events.filter(
                    (event): event is RunStatus =>
                      event.type === "run-status" &&
                      event.missionId === missionId &&
                      ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
                  ).length >= count,
              );

            const lastStatus = (missionId: string) =>
              threads.events.findLast(
                (event): event is RunStatus =>
                  event.type === "run-status" && event.missionId === missionId,
              );

            pi.script(reply("Stocked."));

            const mission = await threads.manager.start({
              type: "start-mission",
              projectId,
              agentAccountId,
              model: "faux/cached",
              effort: null,
              effortAuto: true,
              approvalMode: "auto",
              mode: "checkout",
              prompt: "Stock the pantry.",
              context: { mentions: [], attachmentIds: [] },
            });

            await ended(mission.id, 1);
            assert.equal(
              lastStatus(mission.id)?.status,
              "completed",
              lastStatus(mission.id)?.message ?? undefined,
            );

            await eventually(
              async () =>
                (await pids(files.larderLog)).every((pid) => !alive(pid)) ? true : undefined,
              "the first message's MCP servers to stop",
            );

            await writeFile(files.release, "");

            const first = pi.requests.length;

            pi.script(reply("Restocked."));

            await threads.manager.send({
              type: "send-message",
              missionId: mission.id,
              prompt: "Restock it.",
              model: "faux/cached",
              effort: null,
              effortAuto: true,
              approvalMode: "auto",
              context: { mentions: [], attachmentIds: [] },
            });

            await ended(mission.id, 2);
            assert.equal(
              lastStatus(mission.id)?.status,
              "completed",
              lastStatus(mission.id)?.message ?? undefined,
            );

            // SAFETY: kitchen answers the second session only after larder listed its tools, and Pi waits for kitchen before the first request, so larder had connected by then.
            assert.ok(existsSync(files.listed), "larder connected during the second message");

            const before = pi.requests[first - 1];
            const after = pi.requests[first];

            assert.ok(before && after, "Each message made a model request.");

            // SAFETY: the reply that ended the first message is taken from the second request; everything before it must come back unchanged.
            const report = {
              leadingSystemMessage: headChanges(before, after),
              appended: appendedChanges(
                [...before, ...after.slice(before.length, before.length + 1)],
                after.slice(0, -1),
              ),
            };

            process.stdout.write(`${JSON.stringify(report)}\n`);

            // SAFETY: the level each message starts at still reaches the model, with the message; larder is still listed, by its configured line.
            const prompt = (messages: readonly Message[]) => {
              const message = messages.at(-1);

              return message?.role === "user" ? contentText(message.content) : "";
            };

            assert.match(
              prompt(before),
              /^Your reasoning effort for this message starts at medium\.\n/,
            );

            assert.match(
              prompt(after),
              /^Your reasoning effort for this message starts at high\.\n/,
            );

            assert.match(
              getCurrentSystemMessage(after)?.sections?.mcp_servers ?? "",
              /^- mcp__larder \(codemode\)$/m,
            );

            assert.equal(pi.unanswered(), 0);
            assert.deepEqual(threads.failures, []);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
