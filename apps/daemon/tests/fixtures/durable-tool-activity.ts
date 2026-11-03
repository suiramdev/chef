import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ConversationRunContext } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent, type Thread } from "@chef/domain";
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

const noContext: ConversationRunContext = {
  mentions: [],
  attachmentIds: [],
};

function replay() {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-tool-replay-db-"))),
      (directory) =>
        Effect.gen(function* () {
          const filename = path.join(directory, "conversation.sqlite");
          const { thread, oldRunId, parentRunId, childRunId } = yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (initial) =>
              attempt(async () => {
                const projectId = await initial.createProject("Tool activity replay", []);
                const account = (await initial.snapshot()).agentAccounts.find(
                  (item) => item.harnessId === "claude" && item.configDirectory === null,
                );

                if (!account)
                  throw new Error("Expected the persisted Claude Code default account.");

                const thread = {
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
                  layout: defaultThreadLayout,
                  lastActivityAt: new Date().toISOString(),
                  lastReadAt: null,
                  archivedAt: null,
                } satisfies Thread;

                const oldRunId = randomUUID();
                const parentRunId = randomUUID();
                const childRunId = randomUUID();
                await initial.beginConversationRun(
                  thread,
                  oldRunId,
                  "Historical prompt before tool activity existed.",
                  true,
                  noContext,
                );

                await initial.appendConversationEvent({
                  threadId: thread.id,
                  runId: oldRunId,
                  type: "run-status",
                  status: "completed",
                  message: null,
                });

                await initial.beginConversationRun(
                  thread,
                  parentRunId,
                  "Inspect the workspace.",
                  false,
                  noContext,
                );

                await initial.appendConversationEvent({
                  threadId: thread.id,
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
                        await initial.appendConversationEvent({
                          threadId: thread.id,
                          runId: parentRunId,
                          type: "tool-activity",
                          ...activity,
                        });
                      },
                    },
                  );
                });

                await initial.beginChildRun(
                  thread.id,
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
                        await initial.appendConversationEvent({
                          threadId: thread.id,
                          runId: childRunId,
                          type: "tool-activity",
                          ...activity,
                        });
                      },
                    },
                  );
                });

                await initial.appendConversationEvent({
                  threadId: thread.id,
                  runId: childRunId,
                  type: "run-status",
                  status: "failed",
                  message: "Read failed.",
                });

                await initial.appendConversationEvent({
                  threadId: thread.id,
                  runId: parentRunId,
                  type: "run-status",
                  status: "completed",
                  message: null,
                });

                return { thread, oldRunId, parentRunId, childRunId };
              }),
            (initial) => attempt(() => initial.close()).pipe(Effect.orDie),
          );

          return yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (database) =>
              attempt(async () => {
                const pages: ConversationEvent[][] = [];
                let cursor = 0;
                let watermark = 0;

                do {
                  const replayPage = await database.conversationReplay(thread.id, cursor);
                  const decoded = decodeResponse(
                    Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(
                      JSON.stringify({
                        id: "replay-request",
                        type: "conversation-state",
                        thread,
                        conversationId: thread.id,
                        ...replayPage,
                      }),
                    ),
                  );

                  if (decoded.type !== "conversation-state")
                    throw new Error("Expected a conversation replay response.");

                  pages.push([...decoded.events]);
                  cursor = decoded.cursor;
                  watermark = decoded.watermark;
                } while (cursor < watermark);

                const empty = await database.conversationReplay(thread.id, watermark);

                return {
                  thread,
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
