import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { InstalledPlugin } from "@chef/domain";
import { Effect } from "effect";

import { withDaemon } from "./daemon-client";

const environment: NodeJS.ProcessEnv = { ...process.env, CHEF_SECRET_STORE: "file" };

const working = "export default (chef) => { chef.method('ping', () => 'pong'); };";

const endless = "export default () => { while (true) {} };";

const endlessOf = (plugins: ReadonlyArray<InstalledPlugin> = []) =>
  plugins.find(({ id }) => id === "endless");

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-starts-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");
        const root = path.join(directory, "endless");
        const file = path.join(root, "daemon.mjs");

        yield* Effect.promise(async () => {
          await mkdir(dataDir, { mode: 0o700 });
          await mkdir(root);
          await writeFile(
            path.join(root, "package.json"),
            JSON.stringify({
              name: "chef-endless",
              version: "1.0.0",
              chef: { id: "endless", name: "Endless", sdk: "^0.1.0", daemon: "daemon.mjs" },
            }),
          );

          await writeFile(file, working);
        });

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const owner = yield* daemon.unix();
            const reply = yield* owner.request({ type: "install-pi-package", source: root });

            assert.ok(reply.type === "pi-extension-catalog", JSON.stringify(reply));
            assert.equal(endlessOf(reply.catalog.plugins)?.daemon?.running, true);
          }),
        );

        assert.equal(
          existsSync(path.join(dataDir, "plugin-starts.json")),
          false,
          "a start that is shut down cleanly counts as finished",
        );

        yield* Effect.promise(async () => {
          await writeFile(file, endless);

          for (const attempt of [1, 2]) {
            const child = spawn(process.execPath, [process.argv[2]!], {
              stdio: "ignore",
              env: {
                ...environment,
                CHEF_DATA_DIR: dataDir,
                CHEF_PROJECTS_DIR: path.join(dataDir, "projects"),
                CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
                CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
              },
            });

            const [, signal] = await once(child, "exit");

            assert.equal(signal, "SIGKILL", `start ${attempt} is stopped once it blocks`);
          }
        });

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const owner = yield* daemon.unix();
            const reply = yield* owner.request({ type: "plugins" });

            assert.ok(reply.type === "plugins", JSON.stringify(reply));
            assert.deepEqual(reply.daemonSafeMode, { reason: "failed-start", plugin: "endless" });
            assert.equal(endlessOf(reply.plugins)?.daemon?.running, false);

            yield* Effect.promise(() => writeFile(file, working));

            const back = yield* owner.request({ type: "set-plugin-safe-mode", on: false });

            assert.ok(back.type === "plugins" && back.daemonSafeMode === null);
            assert.equal(endlessOf(back.plugins)?.daemon?.problem, null);
            assert.equal(endlessOf(back.plugins)?.daemon?.running, true);
          }),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log("Two blocked starts were stopped, and the third ran without daemon parts.");
