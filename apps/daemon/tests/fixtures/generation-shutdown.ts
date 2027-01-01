import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";

import {
  type AssistantMessage,
  assistantMessage,
  type ModelAnswer,
  startFakeAgent,
} from "../fake-agent/model";
import { withDaemon } from "./daemon-client";

const environment = { ...process.env };

// SAFETY: provider keys in the developer's environment would reach real models; only the fake agent may answer here.
for (const key of Object.keys(environment))
  if (/^(ANTHROPIC_|OPENAI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key)) delete environment[key];

delete environment.CHEF_DAEMON_MANAGED;

const started: { aborted: boolean }[] = [];
const reached = Promise.withResolvers<void>();

// SAFETY: every model request is held open until its caller goes away, so the generation is still waiting on the model when the daemon is told to stop.
const heldAnswer: ModelAnswer = (_context, { signal }) => {
  const recorded = { aborted: false };
  const released = Promise.withResolvers<AssistantMessage>();

  started.push(recorded);
  signal.addEventListener("abort", () => {
    recorded.aborted = true;
    released.resolve(assistantMessage("Stopped."));
  });

  reached.resolve();

  return released.promise;
};

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-shutdown-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");

        yield* Effect.promise(() => mkdir(dataDir, { mode: 0o700 }));

        const agent = yield* Effect.promise(() =>
          startFakeAgent(path.join(directory, "agent"), [{ id: "slow" }], heldAnswer),
        );

        yield* withDaemon(dataDir, { ...environment, ...agent, HOME: directory }, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const snapshot = yield* client.request({ type: "snapshot" });

            assert.ok(snapshot.type === "snapshot", JSON.stringify(snapshot));

            const account = snapshot.snapshot.agentAccounts.find(
              (item) => item.harnessId === "chef",
            );

            assert.ok(account, "a fresh daemon holds the default account");

            const defaulted = yield* client.request({
              type: "set-agent-account-default",
              agentAccountId: account.id,
              model: "opencode/slow",
              effort: null,
            });

            assert.equal(defaulted.type, "snapshot", JSON.stringify(defaulted));

            const created = yield* client.request({
              type: "create-project",
              name: "Pantry",
              sources: [],
            });

            assert.ok(created.type === "project-created", JSON.stringify(created));

            const draft = yield* client.request({
              type: "create-draft",
              projectId: created.projectId,
              title: "Salt",
              body: "Use less salt.",
            });

            assert.ok(draft.type === "draft-created", JSON.stringify(draft));

            const improving = yield* client.request({
              type: "improve-draft",
              requestId: randomUUID(),
              draftId: draft.draftId,
              projectId: created.projectId,
              agentAccountId: account.id,
              title: "Salt",
              body: "Use less salt.",
              selection: null,
              instruction: "Tighten the draft.",
            });

            assert.ok(improving.type === "snapshot", JSON.stringify(improving));
            assert.equal(
              improving.snapshot.draftAssists.find((assist) => assist.draftId === draft.draftId)
                ?.status,
              "working",
              "the daemon answers at once and keeps the job running",
            );

            yield* Effect.promise(() => reached.promise);

            const exited = yield* daemon.shutDown("15 seconds");

            assert.ok(exited, "the daemon stops while a draft generation waits on the model");
            assert.equal(started.length, 1, "no model request starts once the daemon stops");
            assert.ok(started[0]!.aborted, "stopping the daemon aborts the request in flight");
          }),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log("Stopping the daemon ended its draft generation without another model request.");
