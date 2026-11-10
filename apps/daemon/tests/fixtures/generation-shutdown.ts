import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";

import { withDaemon } from "./daemon-client";

const environment = { ...process.env };

// SAFETY: provider keys in the developer's environment would give Pi real models; only the local model server may answer here.
for (const key of Object.keys(environment))
  if (/^(ANTHROPIC_|OPENAI_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
    delete environment[key];

delete environment.CHEF_DAEMON_MANAGED;

const started: { aborted: boolean }[] = [];
const reached = Promise.withResolvers<void>();

// SAFETY: every model request is held open until its caller goes away, so the generation is still waiting on the model when the daemon is told to stop.
const server = createServer((request, response) => {
  const recorded = { aborted: false };

  started.push(recorded);
  request.resume();
  response.once("close", () => {
    recorded.aborted = !response.writableEnded;
  });

  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  response.write(
    `data: ${JSON.stringify({
      id: "held",
      object: "chat.completion.chunk",
      created: 0,
      model: "held",
      choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }],
    })}\n\n`,
  );

  reached.resolve();
});

server.listen(0, "127.0.0.1");

await once(server, "listening");

// SAFETY: a TCP server listening on 127.0.0.1 reports an AddressInfo, never a pipe name.
const { port } = server.address() as AddressInfo;

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-shutdown-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");

        yield* Effect.promise(async () => {
          await mkdir(path.join(dataDir, "pi"), { recursive: true, mode: 0o700 });
          await writeFile(
            path.join(dataDir, "pi", "models.json"),
            JSON.stringify({
              providers: {
                held: {
                  baseUrl: `http://127.0.0.1:${port}/v1`,
                  api: "openai-completions",
                  apiKey: "held-key",
                  models: [{ id: "slow", name: "Slow", reasoning: false, input: ["text"] }],
                },
              },
            }),
          );
        });

        yield* withDaemon(dataDir, { ...environment, HOME: directory }, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const snapshot = yield* client.request({ type: "snapshot" });

            assert.ok(snapshot.type === "snapshot", JSON.stringify(snapshot));

            const account = snapshot.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

            assert.ok(account, "a fresh daemon holds the Pi account");

            const defaulted = yield* client.request({
              type: "set-agent-account-default",
              agentAccountId: account.id,
              model: "held/slow",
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
  ).pipe(
    Effect.ensuring(
      Effect.promise(async () => {
        server.closeAllConnections();
        server.close();
      }),
    ),
  ),
);

console.log("Stopping the daemon ended its draft generation without another model request.");
