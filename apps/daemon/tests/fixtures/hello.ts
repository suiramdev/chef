import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { protocolVersion } from "@chef/protocol";
import { Effect } from "effect";

import { type Sent, withDaemon } from "./daemon-client";

const desktopHello: Sent = {
  type: "hello",
  protocolVersion,
  client: { kind: "desktop", version: "0.0.0" },
};

const defaultName = hostname().trim().slice(0, 64).trim() || "This computer";
const environment = { ...process.env };

delete environment.CHEF_DAEMON_MANAGED;

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-hello-"))),
    (dataDir) =>
      Effect.gen(function* () {
        const environmentId = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const legacy = yield* daemon.unix();
            const legacySnapshot = yield* legacy.request({ type: "snapshot" });
            assert.ok(
              legacySnapshot.type === "snapshot",
              "a client without hello still gets a snapshot",
            );

            legacy.close();

            const client = yield* daemon.unix();
            const hello = yield* client.request(desktopHello);
            assert.ok(hello.type === "hello", JSON.stringify(hello));
            assert.equal(hello.protocolVersion, protocolVersion);
            assert.equal(hello.environmentId, legacySnapshot.snapshot.machine.id);
            assert.deepEqual(hello.machine, {
              id: hello.environmentId,
              name: defaultName,
              platform: process.platform,
            });

            assert.deepEqual(legacySnapshot.snapshot.machine, hello.machine);

            assert.equal(hello.managed, false);
            assert.deepEqual(hello.scopes, ["admin"], "the Unix socket is fully trusted");
            assert.equal(hello.capabilities["tcp-listener"], false);
            assert.deepEqual(
              Object.keys(hello.capabilities).filter((key) => key.startsWith("engine:")),
              ["engine:chef"],
            );

            assert.equal(typeof hello.capabilities["request-payload-limit"], "number");
            assert.match(hello.daemonVersion, /^\d+\.\d+\.\d+/);

            const afterHello = yield* client.request({ type: "snapshot" });
            assert.equal(afterHello.type, "snapshot", "commands keep working after hello");

            const future = yield* client.request({
              ...desktopHello,
              protocolVersion: protocolVersion + 1,
            });

            assert.ok(
              future.type === "hello",
              "the daemon answers so the client can refuse the mismatch",
            );

            assert.equal(future.protocolVersion, protocolVersion);

            const malformed = yield* client.request({ type: "hello", protocolVersion });
            assert.equal(malformed.type, "error", "a hello without its client is rejected");
            client.close();

            return hello.environmentId;
          }),
        );

        const legacy = new DatabaseSync(path.join(dataDir, "chef.sqlite"));
        legacy.exec("ALTER TABLE machine DROP COLUMN name");
        legacy.close();

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const hello = yield* client.request(desktopHello);
            assert.ok(hello.type === "hello", JSON.stringify(hello));
            assert.equal(hello.environmentId, environmentId, "a database without names migrates");
            assert.equal(hello.machine.name, defaultName);

            const renamed = yield* client.request({ type: "rename-machine", name: "  Studio  " });
            assert.ok(renamed.type === "snapshot", JSON.stringify(renamed));
            assert.equal(renamed.snapshot.machine.name, "Studio");

            const blank = yield* client.request({ type: "rename-machine", name: "   " });
            assert.equal(blank.type, "error", "a blank name is refused");

            const greeted = yield* client.request(desktopHello);
            assert.ok(greeted.type === "hello");
            assert.equal(greeted.machine.name, "Studio", "hello reflects a rename at once");
            client.close();
          }),
        );

        yield* withDaemon(dataDir, { ...environment, CHEF_DAEMON_MANAGED: "1" }, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const hello = yield* client.request(desktopHello);
            assert.ok(hello.type === "hello", JSON.stringify(hello));
            assert.equal(hello.managed, true, "a supervised daemon says it is managed");
            assert.equal(
              hello.environmentId,
              environmentId,
              "the environment id survives a restart",
            );

            assert.equal(hello.machine.name, "Studio", "the name survives a restart");
            client.close();

            yield* Effect.promise(() => rm(path.join(dataDir, "daemon.lock")));
            yield* daemon.exited.pipe(
              Effect.timeoutOrElse({
                duration: "25 seconds",
                orElse: () =>
                  Effect.die(
                    new Error("a daemon whose data directory was cleaned up kept running"),
                  ),
              }),
            );
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("The daemon answered hello and kept serving clients that skip it.");
