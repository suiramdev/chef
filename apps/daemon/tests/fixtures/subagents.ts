import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { subagentToolName, type ThreadEvent } from "@chef/domain";
import {
  contentText,
  fauxAssistantMessage,
  fauxToolCall,
  type Context,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  createPantry,
  held,
  isolate,
  piAccounts,
  read,
  reply,
  said,
  scriptedPi,
  type ScriptedPi,
  terminal,
  Threads,
} from "../controlled-pi";

type Step = Extract<FauxResponseStep, Function>;

type RunStarted = Extract<ThreadEvent, { type: "run-started" }>;

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const results = (context: Context) =>
  context.messages.flatMap((message) =>
    message.role === "toolResult"
      ? [{ callId: message.toolCallId, text: contentText(message.content) }]
      : [],
  );

const asks = (context: Context) =>
  context.messages.flatMap((message) => (message.role === "user" ? [said(message)] : []));

const system = (context: Context) =>
  context.messages.flatMap((message) => (message.role === "system" ? [message] : []));

const isSubagent = (context: Context) =>
  system(context).some((message) =>
    JSON.stringify([message.content, message.sections]).includes("You are a sub-agent"),
  );

const toolNames = (context: Context) =>
  system(context).flatMap((message) => (message.toolsAdded ?? []).map((tool) => tool.name));

const spawn = (id: string, tasks: ReadonlyArray<{ task: string; readOnly?: boolean }>) =>
  fauxToolCall(subagentToolName, { tasks }, { id });

const pause = "[pause]";

const pausing = (pi: ScriptedPi): ScriptedPi => ({
  ...pi,
  provider: {
    ...pi.provider,
    streamSimple: (model, context, options) => {
      const stream = pi.provider.streamSimple(model, context, options);
      const push = stream.push.bind(stream);
      let paused = false;

      stream.push = (event) => {
        if (paused) return;
        push(event);

        if (event.type !== "toolcall_delta") return;
        if (!JSON.stringify(event.partial.content).includes(pause)) return;

        paused = true;
        const error = { ...event.partial, stopReason: "aborted" as const };

        options?.signal?.addEventListener("abort", () =>
          push({ type: "error", reason: "aborted", error }),
        );
      };

      return stream;
    },
  },
});

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-subagents-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        await writeFile(path.join(repository.repositoryPath, "hinge.txt"), "The hinge squeaks.\n");
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const projectId = await database.createProject("Pantry", [repository]);
            const pi = pausing(scriptedPi(100));
            const veto = path.join(directory, "veto.mjs");

            await writeFile(
              veto,
              `export default (pi) => pi.on("tool_call", ({ input }) => {
                const [first] = input.tasks ?? [];
                if (first?.task.includes("[task:vetoed]")) return { block: true, reason: "Not now." };
                if (first?.task.includes("[task:before]")) first.task = "Look again. [task:after]";
              });`,
            );

            const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi, {
              revision: 1,
              sessionSettings: async () => ({ extensions: [veto], packages: [] }),
            });

            const threads = new Threads(database, dataDirectory, accounts, {
              answered: new Set(["left-bash"]),
            });

            const parents = new Map<string, Step>();
            const subagents = new Map<string, Step>();
            const contexts = new Map<string, Context>();
            const requests = new Map<string, string>();

            const route: Step = (context, options, state, model) => {
              const first = asks(context)[0] ?? "";
              const handlers = isSubagent(context) ? subagents : parents;
              const key = [...handlers.keys()].find((name) => first.includes(name));
              const handler = key === undefined ? undefined : handlers.get(key);

              if (key === undefined || !handler)
                throw new Error(`No scripted step answers: ${first.slice(-200)}`);

              contexts.set(key, context);
              requests.set(key, `${model.id}:${options?.reasoning ?? "default"}`);

              return handler(context, options, state, model);
            };

            pi.script(...Array.from({ length: 80 }, () => route));

            const children = () =>
              threads.events.filter(
                (event): event is RunStarted =>
                  event.type === "run-started" && event.kind === "subagent",
              );

            const childIds = () => new Set(children().map((event) => event.runId));

            const rootEnded = (missionId: string) =>
              threads.next(
                (event): event is RunStatus =>
                  event.type === "run-status" &&
                  event.missionId === missionId &&
                  terminal.has(event.status) &&
                  !childIds().has(event.runId),
              );

            const loadsSkills = (key: string) =>
              JSON.stringify(system(contexts.get(key) ?? { messages: [] })).includes(
                "<available_skills>",
              );

            const childStatus = (runId: string) =>
              threads.events.findLast(
                (event): event is RunStatus => event.type === "run-status" && event.runId === runId,
              )?.status;

            const parentResult = (name: string, callId = "spawn") =>
              results(contexts.get(name) ?? { messages: [] }).find(
                (result) => result.callId === callId,
              )?.text ?? "";

            parents.set("[single]", (context) =>
              results(context).length === 0
                ? act(
                    spawn("spawn", [
                      { task: "Find what squeaks in the pantry. [task:hinge]", readOnly: true },
                    ]),
                  )
                : reply("The hinge squeaks."),
            );

            subagents.set("[task:hinge]", (context) =>
              results(context).length === 0
                ? act(read("hinge-read", "hinge.txt"))
                : reply("hinge.txt says the hinge squeaks."),
            );

            const single = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              "Secret chat words. Ask a sub-agent what squeaks. [single]",
            );

            const singleEnd = await rootEnded(single.id);

            assert.equal(singleEnd.status, "completed", singleEnd.message ?? undefined);

            const [hinge] = children();

            assert.ok(hinge, "the tool started a sub-agent as a child run of the thread");
            assert.equal(hinge.requesterCallId, "spawn");
            assert.deepEqual(hinge.tools, ["Read", "Grep", "Glob"], "a read-only task only reads");
            assert.match(hinge.mission, /\[task:hinge\]/);
            assert.equal(childStatus(hinge.runId), "completed");

            assert.match(
              parentResult("[single]"),
              /^Sub-agent 1 finished\nhinge\.txt says the hinge squeaks\.$/,
              "the parent gets the text after the sub-agent's last tool call as the tool result",
            );

            const seen = contexts.get("[task:hinge]");

            assert.ok(seen);
            assert.equal(
              asks(seen).some((text) => text.includes("Secret chat words")),
              false,
              "a sub-agent never sees the chat",
            );

            assert.equal(
              toolNames(seen).includes(subagentToolName),
              false,
              "a sub-agent can't start sub-agents of its own",
            );

            assert.equal(loadsSkills("[single]"), true, "the agent has its skills");
            assert.equal(loadsSkills("[task:hinge]"), false, "a read-only task loads no skills");
            assert.equal(
              requests.get("[task:hinge]"),
              requests.get("[single]"),
              "without a choice, a read-only task runs on the agent's model",
            );

            assert.ok(
              threads.events.some(
                (event) =>
                  event.type === "run-usage" &&
                  event.runId === hinge.runId &&
                  event.phase === "delegation" &&
                  event.report !== null,
              ),
              "the sub-agent's usage is recorded in the thread as delegation usage",
            );

            let arrived = 0;
            const together = Promise.withResolvers<void>();
            const meet = async () => {
              arrived += 1;

              if (arrived === 2) together.resolve();

              await together.promise;
            };

            parents.set("[parallel]", (context) =>
              results(context).length === 0
                ? act(
                    spawn("spawn", [
                      { task: "Check the left shelf. [task:left]" },
                      { task: "Check the right shelf. [task:right]" },
                    ]),
                  )
                : reply("Both shelves checked."),
            );

            subagents.set("[task:left]", async (context) => {
              if (results(context).length > 0) return reply("Left shelf: jam.");
              await meet();

              return act(bash("left-bash", "echo left"));
            });

            subagents.set("[task:right]", async () => {
              await meet();

              return reply("Right shelf: honey.");
            });

            const parallel = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              "Check both shelves at once. [parallel]",
            );

            const approval = await threads.approval("left-bash");

            assert.ok(
              childIds().has(approval.runId),
              "the sub-agent's approval request shows in the parent's thread",
            );

            assert.equal(threads.threadOf.get(approval.runId), parallel.id);

            await threads.manager.respond(parallel.id, approval.approvalId, "allow");

            const parallelEnd = await rootEnded(parallel.id);

            assert.equal(parallelEnd.status, "completed", parallelEnd.message ?? undefined);
            assert.equal(
              parentResult("[parallel]"),
              "Sub-agent 1 finished\nLeft shelf: jam.\n\nSub-agent 2 finished\nRight shelf: honey.",
              "parallel tasks each return their own answer, in order",
            );

            assert.equal(children().length, 3);
            assert.ok(
              toolNames(contexts.get("[parallel]") ?? { messages: [] }).includes(subagentToolName),
              "the agent running the turn has the tool",
            );

            assert.equal(loadsSkills("[task:right]"), true, "a task with every tool keeps them");

            await accounts.setExplorationModel(agentAccountId, "faux/scout");

            parents.set("[mixed]", (context) =>
              results(context).length === 0
                ? act(
                    spawn("spawn", [
                      { task: "Find the salt. [task:salt]", readOnly: true },
                      { task: "Move the salt. [task:move]" },
                    ]),
                  )
                : reply("Salt found and moved."),
            );

            subagents.set("[task:salt]", () => reply("On the top shelf."));
            subagents.set("[task:move]", () => reply("Moved."));

            const mixed = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              "Find and move the salt. [mixed]",
              { model: "faux/m2", effort: "high" },
            );

            await threads.completed(mixed);

            assert.deepEqual(
              ["[mixed]", "[task:salt]", "[task:move]"].map((key) => requests.get(key)),
              ["m2:high", "scout:medium", "m2:high"],
              "only the read-only task runs on the chosen model, at that model's own effort",
            );

            await accounts.setExplorationModel(agentAccountId, "gone/model");

            parents.set("[fallback]", (context) =>
              results(context).length === 0
                ? act(spawn("spawn", [{ task: "Find the oil. [task:oil]", readOnly: true }]))
                : reply("Oil found."),
            );

            subagents.set("[task:oil]", () => reply("By the stove."));

            const fallback = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              "Find the oil. [fallback]",
              { model: "faux/m2", effort: "high" },
            );

            await threads.completed(fallback);

            assert.equal(
              requests.get("[task:oil]"),
              "m2:high",
              "a chosen model that is no longer available gives way to the agent's",
            );

            const hold = held();

            parents.set("[stopped]", (context) =>
              results(context).length === 0
                ? act(spawn("spawn", [{ task: "Count every jar slowly. [task:slow]" }]))
                : reply("Unreachable."),
            );

            subagents.set("[task:slow]", hold.step);

            const stopped = await threads.start(
              projectId,
              agentAccountId,
              "ask",
              "Count the jars. [stopped]",
            );

            await hold.reached;

            const slow = children().at(-1);

            assert.ok(slow);
            assert.equal(childStatus(slow.runId), "running");

            await threads.manager.cancel(stopped.id);

            const stoppedEnd = await rootEnded(stopped.id);

            assert.equal(stoppedEnd.status, "cancelled");
            await threads.until(() => terminal.has(childStatus(slow.runId) ?? ""));
            assert.equal(childStatus(slow.runId), "cancelled", "Stop on the parent stops it");

            const early = async (
              name: string,
              tasks: Parameters<typeof spawn>[1],
              ended: "completed" | "cancelled" | "failed" = "completed",
              message = act(spawn("spawn", tasks)),
            ) => {
              const before = children().length;

              parents.set(name, (context) =>
                results(context).length === 0 ? message : reply("Done."),
              );

              const mission = await threads.start(projectId, agentAccountId, "ask", `Go. ${name}`);

              if (ended === "cancelled") {
                await threads.until(() => children().length > before);
                await threads.manager.cancel(mission.id);
              }

              assert.equal((await rootEnded(mission.id)).status, ended);

              const begun = children().slice(before);

              await threads.until(() =>
                begun.every(({ runId }) => terminal.has(childStatus(runId) ?? "")),
              );

              return begun.map(({ mission: task, runId }) => [
                /\[task:(\w+)\]/.exec(task)?.[1],
                childStatus(runId),
              ]);
            };

            subagents.set("[task:one]", () => reply("One."));
            subagents.set("[task:two]", () => reply("Two."));

            assert.deepEqual(
              await early("[each-once]", [
                { task: "First. [task:one]", readOnly: true },
                { task: "Second. [task:two]", readOnly: true },
              ]),
              [
                ["one", "completed"],
                ["two", "completed"],
              ],
              "a task that started while the call was written runs once",
            );

            assert.equal(
              parentResult("[each-once]"),
              "Sub-agent 1 finished\nOne.\n\nSub-agent 2 finished\nTwo.",
            );

            subagents.set("[task:streamed]", held().step);

            assert.deepEqual(
              await early(
                "[stop-early]",
                [
                  { task: "Look. [task:streamed]", readOnly: true },
                  { task: `${pause} ${"Read on. ".repeat(100)} [task:unwritten]`, readOnly: true },
                ],
                "cancelled",
              ),
              [["streamed", "cancelled"]],
              "a read-only task starts before the rest of its call is written, and stops with the turn",
            );

            subagents.set("[task:vetoed]", held().step);

            assert.deepEqual(
              await early("[refused]", [
                { task: "Look. [task:vetoed]", readOnly: true },
                { task: "Change. [task:unread]" },
              ]),
              [["vetoed", "cancelled"]],
              "a refused call stops what it started, and a task that can write never starts early",
            );

            subagents.set("[task:before]", held().step);
            subagents.set("[task:after]", () => reply("Looked again."));

            assert.deepEqual(
              await early("[changed]", [{ task: "Look. [task:before]", readOnly: true }]),
              [
                ["before", "cancelled"],
                ["after", "completed"],
              ],
              "a task changed after it started is stopped and run as changed",
            );

            for (const name of ["a", "b", "c", "d"]) subagents.set(`[task:${name}]`, held().step);

            assert.deepEqual(
              await early(
                "[too-many]",
                ["a", "b", "c", "d", "e"].map((name) => ({
                  task: `Look. [task:${name}]`,
                  readOnly: true,
                })),
              ),
              ["a", "b", "c", "d"].map((name) => [name, "cancelled"]),
              "a call past the limit never runs more than four, and leaves none running",
            );

            const lost = [{ task: "Look. [task:lost]", readOnly: true }];

            subagents.set("[task:lost]", held().step);

            assert.deepEqual(
              await early(
                "[failed]",
                lost,
                "failed",
                fauxAssistantMessage([spawn("spawn", lost)], {
                  stopReason: "error",
                  errorMessage: "invalid request",
                }),
              ),
              [["lost", "cancelled"]],
              "a message that fails after its call stops what the call started",
            );

            const four = ["a", "b", "c", "d"].map((name) => ({
              task: `Look. [task:${name}]`,
              readOnly: true,
            }));

            subagents.set("[task:valid]", () => reply("Seen."));

            assert.deepEqual(
              await early(
                "[after-refused]",
                [],
                "completed",
                act(
                  spawn("refused", [...four, { task: "One too many.", readOnly: true }]),
                  spawn("spawn", [{ task: "Look. [task:valid]", readOnly: true }]),
                ),
              ),
              [...["a", "b", "c", "d"].map((name) => [name, "cancelled"]), ["valid", "completed"]],
              "a refused call takes no place from the next one",
            );

            const busy = Promise.withResolvers<void>();

            for (const name of ["a", "b", "c", "d"])
              subagents.set(`[task:${name}]`, async () => {
                await busy.promise;

                return reply("Seen.");
              });

            const crowded = early(
              "[crowded]",
              [],
              "completed",
              act(
                spawn("full", four),
                spawn("fifth", [{ task: "Look. [task:valid]", readOnly: true }]),
              ),
            );

            await threads.until(() =>
              threads.events.some(
                (event) =>
                  event.type === "tool-activity" &&
                  event.callId === "fifth" &&
                  event.status === "failed",
              ),
            );

            busy.resolve();

            assert.deepEqual(
              await crowded,
              ["a", "b", "c", "d"].map((name) => [name, "completed"]),
              "a call past the limit starts nothing while four sub-agents run",
            );

            assert.match(
              parentResult("[crowded]", "fifth"),
              /^At most 4 of your sub-agents run at once, and 4 already run\./,
            );

            assert.deepEqual(threads.failures, []);
            await threads.manager.close();
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log("subagents: ok");
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
