import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ThreadRunContext } from "@chef/database";
import { defaultMissionLayout, type ThreadEvent, type Mission } from "@chef/domain";
import { decodeResponse } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../../src/errors";
import {
  assistant,
  startMessage,
  toolResult,
  toolStart,
  withControlledClaude,
  type WireMessage,
} from "../controlled-claude";

const noContext: ThreadRunContext = {
  mentions: [],
  attachmentIds: [],
};

function replay() {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-tool-replay-db-"))),
      (directory) =>
        Effect.gen(function* () {
          const filename = path.join(directory, "thread.sqlite");
          const { mission, oldRunId, parentRunId, childRunId } = yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (initial) =>
              attempt(async () => {
                const projectId = await initial.createProject("Tool activity replay", []);
                const account = (await initial.snapshot()).agentAccounts.find(
                  (item) => item.harnessId === "claude" && item.configDirectory === null,
                );

                if (!account)
                  throw new Error("Expected the persisted Claude Code default account.");

                const mission = {
                  id: randomUUID(),
                  projectId,
                  harnessId: "claude",
                  agentAccountId: account.id,
                  model: null,
                  effort: null,
                  fastMode: false,
                  approvalMode: "ask",
                  planMode: false,
                  name: "Replay actual tools",
                  mode: "checkout",
                  workspaces: [],
                  layout: defaultMissionLayout,
                  lastActivityAt: new Date().toISOString(),
                  lastReadAt: null,
                  archivedAt: null,
                } satisfies Mission;

                const oldRunId = randomUUID();
                const parentRunId = randomUUID();
                const childRunId = randomUUID();
                await initial.beginThreadRun(
                  mission,
                  oldRunId,
                  "Historical prompt before tool activity existed.",
                  true,
                  noContext,
                );

                await initial.appendThreadEvent({
                  missionId: mission.id,
                  runId: oldRunId,
                  type: "run-status",
                  status: "completed",
                  message: null,
                });

                await initial.beginThreadRun(
                  mission,
                  parentRunId,
                  "Inspect the workspace.",
                  false,
                  noContext,
                );

                await initial.appendThreadEvent({
                  missionId: mission.id,
                  runId: parentRunId,
                  type: "run-status",
                  status: "running",
                  message: null,
                });

                const steps: WireMessage[] = [startMessage("msg-durable-parent")];

                for (let index = 0; index < 43; index++) {
                  const callId = `durable-${index}`;

                  steps.push(
                    toolStart(callId, "Bash", index),
                    assistant("msg-durable-parent", [
                      {
                        type: "tool_use",
                        id: callId,
                        name: "Bash",
                        input: {
                          command: `printf tool-${index}`,
                          private: "PRIVATE_DURABLE_INPUT",
                        },
                      },
                    ]),
                    toolResult(callId),
                  );
                }

                await withControlledClaude(async (run) => {
                  await run(
                    { steps },
                    {
                      onToolActivity: async (activity) => {
                        await initial.appendThreadEvent({
                          missionId: mission.id,
                          runId: parentRunId,
                          type: "tool-activity",
                          ...activity,
                        });
                      },
                    },
                  );
                });

                await initial.beginChildRun(
                  mission.id,
                  parentRunId,
                  childRunId,
                  "Read independently",
                  ["Read"],
                );

                await withControlledClaude(async (run) => {
                  await run(
                    {
                      steps: [
                        startMessage("msg-durable-child"),
                        toolStart("child-read", "Read"),
                        assistant("msg-durable-child", [
                          {
                            type: "tool_use",
                            id: "child-read",
                            name: "Read",
                            input: { file_path: "/workspace/child.ts" },
                          },
                        ]),
                        toolResult("child-read", true),
                      ],
                    },
                    {
                      onToolActivity: async (activity) => {
                        await initial.appendThreadEvent({
                          missionId: mission.id,
                          runId: childRunId,
                          type: "tool-activity",
                          ...activity,
                        });
                      },
                    },
                  );
                });

                await initial.appendThreadEvent({
                  missionId: mission.id,
                  runId: childRunId,
                  type: "run-status",
                  status: "failed",
                  message: "Read failed.",
                });

                await initial.appendThreadEvent({
                  missionId: mission.id,
                  runId: parentRunId,
                  type: "run-status",
                  status: "completed",
                  message: null,
                });

                return { mission, oldRunId, parentRunId, childRunId };
              }),
            (initial) => attempt(() => initial.close()).pipe(Effect.orDie),
          );

          return yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (database) =>
              attempt(async () => {
                const pages: ThreadEvent[][] = [];
                let cursor = 0;
                let watermark = 0;

                do {
                  const replayPage = await database.threadReplay(mission.id, cursor);
                  const decoded = decodeResponse(
                    Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(
                      JSON.stringify({
                        id: "replay-request",
                        type: "thread-state",
                        mission,
                        threadId: mission.id,
                        ...replayPage,
                      }),
                    ),
                  );

                  if (decoded.type !== "thread-state")
                    throw new Error("Expected a thread replay response.");

                  pages.push([...decoded.events]);
                  cursor = decoded.cursor;
                  watermark = decoded.watermark;
                } while (cursor < watermark);

                const empty = await database.threadReplay(mission.id, watermark);

                return {
                  mission,
                  oldRunId,
                  parentRunId,
                  childRunId,
                  pages,
                  cursor,
                  watermark,
                  empty,
                };
              }),
            (database) => attempt(() => database.close()).pipe(Effect.orDie),
          );
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

process.stdout.write(JSON.stringify(await replay()) + "\n");
