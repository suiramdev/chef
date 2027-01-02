import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type ThreadRunContext, type Database } from "@chef/database";
import { type ThreadEvent, type Mission } from "@chef/domain";
import { decodeResponse } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { ResolvedAgentAccount } from "../../src/agents/accounts";
import { runAgent } from "../../src/agents/run";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  bash,
  fakeModel,
  isolate,
  agentAccounts,
  read,
  reply,
  scriptedAgent,
} from "../controlled-agent";

const noContext: ThreadRunContext = {
  mentions: [],
  attachmentIds: [],
};

function runOnce(
  database: Database,
  agent: ResolvedAgentAccount,
  missionId: string,
  runId: string,
  cwd: string,
  tools?: readonly string[],
) {
  return runAgent({
    harnessId: "chef",
    runtime: agent.runtime,
    environment: agent.environment,
    model: fakeModel,
    effort: null,
    prompt: "Inspect the workspace.",
    cwd,
    resume: null,
    signal: new AbortController().signal,
    tools,
    onApproval: async () => ({ decision: "allow" }),
    onToolActivity: async (activity) => {
      await database.appendThreadEvent({
        missionId,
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

          const filename = path.join(directory, "thread.sqlite");
          const workspace = path.join(directory, "workspace");
          const dataDirectory = path.join(directory, "data");

          yield* attempt(() => mkdir(workspace));
          yield* attempt(() => mkdir(dataDirectory, { mode: 0o700 }));

          const { mission, oldRunId, parentRunId, childRunId } = yield* Effect.acquireUseRelease(
            attempt(() => openDatabase(filename)),
            (initial) =>
              attempt(async () => {
                const projectId = await initial.createProject("Tool activity replay", []);
                const agent = scriptedAgent();
                const { accounts, agentAccountId } = await agentAccounts(
                  initial,
                  dataDirectory,
                  agent,
                );

                const resolved = await accounts.resolve(agentAccountId);

                const mission = {
                  id: randomUUID(),
                  projectId,
                  harnessId: "chef",
                  agentAccountId,
                  model: null,
                  effort: null,
                  approvalMode: "ask",
                  name: "Replay actual tools",
                  mode: "checkout",
                  workspaces: [],
                  lastActivityAt: new Date().toISOString(),
                  lastReadAt: null,
                  archivedAt: null,
                  parentMissionId: null,
                  ownerBotId: null,
                  startedFrom: null,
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

                agent.script(
                  ...Array.from({ length: 257 }, (_, index) =>
                    act(bash(`durable-${index}`, `printf tool-${index}`)),
                  ),
                  reply("Inspected."),
                );

                await runOnce(initial, resolved, mission.id, parentRunId, workspace);

                await initial.beginChildRun(
                  mission.id,
                  parentRunId,
                  childRunId,
                  "Read independently",
                  ["Read"],
                );

                agent.script(act(read("child-read", "/workspace/child.ts")), reply("Unreadable."));

                await runOnce(initial, resolved, mission.id, childRunId, workspace, ["Read"]);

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
