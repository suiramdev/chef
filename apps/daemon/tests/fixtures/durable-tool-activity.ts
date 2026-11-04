import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ConversationRunContext, type Database } from "@chef/database";
import { defaultThreadLayout, type ConversationEvent, type Thread } from "@chef/domain";
import { decodeResponse } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { ResolvedAgentAccount } from "../../src/agent-accounts";
import { runAgent } from "../../src/agents";
import { attempt, runPromise } from "../../src/errors";
import {
  act,
  bash,
  fauxModel,
  isolate,
  piAccounts,
  read,
  reply,
  scriptedPi,
} from "../controlled-pi";

const noContext: ConversationRunContext = {
  mentions: [],
  attachmentIds: [],
};

function runPi(
  database: Database,
  agent: ResolvedAgentAccount,
  threadId: string,
  runId: string,
  cwd: string,
  tools?: readonly string[],
) {
  return runAgent({
    harnessId: "pi",
    pi: agent.pi,
    environment: agent.environment,
    model: fauxModel,
    effort: null,
    prompt: "Inspect the workspace.",
    cwd,
    resume: null,
    signal: new AbortController().signal,
    tools,
    onApproval: async () => ({ decision: "allow" }),
    onToolActivity: async (activity) => {
      await database.appendConversationEvent({
        threadId,
        runId,
        type: "tool-activity",
        ...activity,
      });
    },
  });
}

function replay() {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-tool-replay-db-")))),
      (directory) =>
        Effect.gen(function* () {
          yield* attempt(() => isolate(directory));

          const filename = path.join(directory, "conversation.sqlite");
          const workspace = path.join(directory, "workspace");
          const dataDirectory = path.join(directory, "data");

          yield* attempt(() => mkdir(workspace));
          yield* attempt(() => mkdir(dataDirectory, { mode: 0o700 }));

          const { thread, oldRunId, parentRunId, childRunId } = yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (initial) =>
              attempt(async () => {
                const projectId = await initial.createProject("Tool activity replay", []);
                const pi = scriptedPi();
                const { accounts, agentAccountId } = await piAccounts(initial, dataDirectory, pi);
                const agent = await accounts.resolve(agentAccountId);

                const thread = {
                  id: randomUUID(),
                  projectId,
                  harnessId: "pi",
                  agentAccountId,
                  model: null,
                  effort: null,
                  approvalMode: "ask",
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

                pi.script(
                  ...Array.from({ length: 43 }, (_, index) =>
                    act(bash(`durable-${index}`, `printf tool-${index}`)),
                  ),
                  reply("Inspected."),
                );

                await runPi(initial, agent, thread.id, parentRunId, workspace);

                await initial.beginChildRun(
                  thread.id,
                  parentRunId,
                  childRunId,
                  "Read independently",
                  ["Read"],
                );

                pi.script(act(read("child-read", "/workspace/child.ts")), reply("Unreadable."));

                await runPi(initial, agent, thread.id, childRunId, workspace, ["Read"]);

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
