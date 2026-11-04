import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";

import { withDaemon } from "./daemon-client";

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-claude-profile-daemon-"))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");
        const root = path.join(dataDir, "agent-accounts");
        const profile = path.join(root, randomUUID());

        yield* Effect.promise(async () => {
          await mkdir(profile, { recursive: true });
          await writeFile(path.join(profile, ".credentials.json"), '{"claudeAiOauth":{}}');
        });

        const environment: NodeJS.ProcessEnv = { ...process.env, HOME: directory };

        delete environment.CHEF_DAEMON_MANAGED;

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const snapshot = yield* client.request({ type: "snapshot" });

            assert.equal(snapshot.type, "snapshot", JSON.stringify(snapshot));
            client.close();
          }),
        );

        yield* Effect.promise(() =>
          assert.rejects(access(root), { code: "ENOENT" }, "the daemon removed the profiles"),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log("The daemon removes the profile directories on start.");
