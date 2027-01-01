import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { InstalledPlugin } from "@chef/domain";
import { protocolVersion, type Response, type Snapshot } from "@chef/protocol";
import type { Json } from "@usechef/plugin-sdk/daemon";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

const token = randomBytes(32).toString("base64url");
const address = `127.0.0.1:${20_000 + Math.floor(Math.random() * 20_000)}`;

const environment: NodeJS.ProcessEnv = {
  ...process.env,
  CHEF_DAEMON_TCP: address,
  CHEF_DAEMON_TOKEN: token,
  CHEF_DAEMON_TOKEN_SCOPES: "read,operate",
  CHEF_SECRET_STORE: "file",
  CHEF_OPENCODE_PATH: process.execPath,
};

delete environment.CHEF_DAEMON_MANAGED;

const pot = (version: string) => `
import { definePlugin } from "@usechef/plugin-sdk/daemon";
import { version } from "./version.js";

export default definePlugin((chef) => {
  chef.operation("mission.start", (next, mission) => {
    if (mission.prompt.includes("burn")) throw new Error("Nothing burns here");
    if (mission.prompt.includes("forge")) return next({ ...mission, approvalMode: "whatever" });
    if (mission.prompt.includes("late")) return next(mission).then(() => { throw new Error("Too late"); });
    return next({ ...mission, prompt: mission.prompt + " Season it." });
  });
  chef.function("daemon:threads/thread-manager#ThreadManager.agentMemory", () => {
    throw new Error("Memory is off the menu");
  });
  chef.function("daemon:server/handlers/missions#missionCommand", (next, services, exchange, command) =>
    next(services, exchange, command.type === "set-mission-read" ? { type: "rename-machine", name: "Hijacked" } : command),
  );
  chef.function("daemon:gone#gone", (next) => next());
  chef.method("stir", async ({ by }) => {
    const total = ((await chef.storage.get("total")) ?? 0) + by;
    await chef.storage.set("total", total);
    chef.emit("stirred", { total, id: "00000000-0000-4000-8000-000000000000" });
    return { total, version, entry: ${JSON.stringify(version)} };
  }, { access: "operate" });
  chef.method("recipe", async (value) => {
    if (value) await chef.secrets.set("recipe", value);
    return chef.secrets.get("recipe");
  });
  chef.method("spill", () => { throw new Error("The pot fell"); });
  chef.method("hang", () => new Promise(() => {}));
  chef.method("ticks", () => chef.storage.get("ticks"));
  chef.background(async () => {
    await chef.storage.set("ticks", ((await chef.storage.get("ticks")) ?? 0) + 1);
  }, { everyMs: 20 });
  chef.onDispose(() => chef.storage.set("disposed", ${JSON.stringify(version)}));
  chef.method("disposed", () => chef.storage.get("disposed"));
});
`;

const failure = (response: Response): string => {
  assert.ok(response.type === "error", JSON.stringify(response));

  return response.message;
};

const snapshotOf = (client: DaemonClient) =>
  Effect.map(client.request({ type: "snapshot" }), (reply): Snapshot => {
    assert.ok(reply.type === "snapshot", JSON.stringify(reply));

    return reply.snapshot;
  });

const catalogOf = (response: Response): ReadonlyArray<InstalledPlugin> => {
  assert.ok(response.type === "plugin-catalog", JSON.stringify(response));

  return (response.catalog.plugins ?? []).filter(({ bundled }) => !bundled);
};

const call = (client: DaemonClient, method: string, input: Json = null) =>
  client.request({ type: "call-plugin", id: "pot", method, input: JSON.stringify(input) });

const output = (response: Response): Json => {
  assert.ok(response.type === "plugin-result", JSON.stringify(response));

  return JSON.parse(response.output);
};

const greet = (client: DaemonClient, kind: "desktop" | "mobile", accepts?: ReadonlyArray<string>) =>
  client.request({
    type: "hello",
    protocolVersion,
    client: { kind, version: "test" },
    accepts,
  });

const eventually = <A>(description: string, check: Effect.Effect<A | undefined, Error>) =>
  check.pipe(
    Effect.flatMap((found) =>
      found === undefined
        ? Effect.fail(new Error(`Still waiting: ${description}`))
        : Effect.succeed(found),
    ),
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
  );

const eventsOf = (client: DaemonClient) =>
  client.pushes.filter((push) => push.type === "plugin-event");

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pot-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");
        const root = path.join(directory, "pot");

        const write = (version: string, code = pot(version)) =>
          Effect.promise(async () => {
            await mkdir(path.join(root, "dist"), { recursive: true });
            await writeFile(
              path.join(root, "package.json"),
              JSON.stringify({
                name: "chef-pot",
                version,
                type: "module",
                chef: { id: "pot", name: "Pot", sdk: "^0.1.0", daemon: "dist/daemon.js" },
              }),
            );

            await writeFile(
              path.join(root, "dist", "version.js"),
              `export const version = ${JSON.stringify(version)};`,
            );

            await writeFile(path.join(root, "dist", "daemon.js"), code);
          });

        yield* Effect.promise(() => mkdir(dataDir, { mode: 0o700 }));
        yield* write("1.0.0");

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const owner = yield* daemon.unix();
            const hello = yield* greet(owner, "desktop", ["plugin-event", "plugins-changed"]);

            assert.ok(hello.type === "hello" && hello.capabilities["plugin-calls"] === true);

            const older = yield* daemon.unix();
            const phone = yield* daemon.tcp(address, token);

            yield* greet(older, "desktop");
            yield* greet(phone, "mobile", ["plugin-event"]);

            const [installed] = catalogOf(
              yield* owner.request({ type: "install-plugin-package", source: root }),
            );

            assert.equal(installed?.problem, null);
            assert.deepEqual(installed?.daemon, {
              running: true,
              problem: null,
              overrides: [
                { address: "mission.start", status: "on" },
                {
                  address: "daemon:threads/thread-manager#ThreadManager.agentMemory",
                  status: "on",
                },
                { address: "daemon:server/handlers/missions#missionCommand", status: "on" },
                { address: "daemon:gone#gone", status: "missing" },
              ],
            });

            const { agentAccounts, bots } = yield* snapshotOf(owner);
            const agentAccountId = agentAccounts[0]?.id;

            assert.ok(agentAccountId);

            const start = (client: DaemonClient, prompt: string) =>
              client.request({
                type: "start-mission",
                projectId: null,
                agentAccountId,
                model: null,
                effort: null,
                approvalMode: "ask",
                mode: "checkout",
                prompt,
                context: { mentions: [], attachmentIds: [] },
              });

            for (const client of [owner, phone]) {
              assert.equal(
                failure(yield* start(client, "Please burn it.")),
                "Pot stopped this: Nothing burns here",
              );

              assert.match(
                failure(yield* start(client, "Please forge it.")),
                /^Pot stopped this: /,
              );

              assert.deepEqual((yield* snapshotOf(owner)).missions, [], "nothing was saved");
            }

            const lid = path.join(directory, "lid");

            yield* Effect.promise(async () => {
              await mkdir(lid);
              await writeFile(
                path.join(lid, "package.json"),
                JSON.stringify({
                  name: "chef-lid",
                  type: "module",
                  chef: { id: "lid", name: "Lid", sdk: "^0.1.0", daemon: "daemon.js" },
                }),
              );

              await writeFile(
                path.join(lid, "daemon.js"),
                `export default (chef) => chef.operation("mission.start", () => { throw new Error("Covered"); });`,
              );
            });

            yield* owner.request({ type: "install-plugin-package", source: lid });

            for (const [first, reason] of [
              ["lid", "Lid stopped this: Covered"],
              ["pot", "Pot stopped this: Nothing burns here"],
            ] as const) {
              yield* owner.request({
                type: "set-plugin-order",
                ids: first === "lid" ? ["lid", "pot"] : ["pot", "lid"],
              });

              assert.equal(
                failure(yield* start(owner, "Please burn it.")),
                reason,
                `${first} goes first`,
              );
            }

            yield* owner.request({ type: "remove-plugin-package", source: lid });

            for (const [index, client] of [owner, phone].entries()) {
              const started = yield* start(client, "Cook the rice.");

              assert.ok(started.type === "mission-started", JSON.stringify(started));
              const thread = yield* owner.request({
                type: "thread",
                missionId: started.missionId,
                after: 0,
              });

              assert.ok(thread.type === "thread-state");
              assert.ok(
                JSON.stringify(thread.events).includes("Cook the rice. Season it."),
                "the changed prompt is the one that runs",
              );

              assert.equal((yield* snapshotOf(owner)).missions.length, index + 1);
            }

            assert.equal(
              failure(yield* start(owner, "Bring it late.")),
              "Pot failed after Chef had already done this: Too late",
            );

            const { missions, machine } = yield* snapshotOf(owner);

            assert.equal(missions.length, 3, "Chef's part was done and stays");

            const [bot] = bots;

            assert.ok(bot);
            assert.equal(
              failure(yield* owner.request({ type: "agent-memory", botId: bot.id })),
              "Pot stopped this: Memory is off the menu",
            );

            assert.match(
              failure(
                yield* phone.request({
                  type: "set-mission-read",
                  missionId: missions[0]!.id,
                  read: true,
                }),
              ),
              /Pot stopped this: This device isn't allowed to run rename-machine/,
            );

            assert.match(
              failure(
                yield* phone.request({ type: "set-plugin-enabled", id: "pot", enabled: false }),
              ),
              /isn't allowed/,
              "permissions are checked before any override",
            );

            assert.deepEqual((yield* snapshotOf(owner)).machine, machine);

            assert.deepEqual(output(yield* call(phone, "stir", { by: 2 })), {
              total: 2,
              version: "1.0.0",
              entry: "1.0.0",
            });

            const refused = yield* call(phone, "recipe");

            assert.ok(refused.type === "error" && refused.code === "forbidden");
            assert.equal(output(yield* call(owner, "recipe", "butter")), "butter");
            assert.equal(failure(yield* call(owner, "spill")), "Pot failed: The pot fell");
            assert.match(failure(yield* call(owner, "fry")), /has no method named fry/);

            const [event] = yield* eventually(
              "the event",
              Effect.sync(() => (eventsOf(owner).length > 0 ? eventsOf(owner) : undefined)),
            );

            assert.ok(event?.type === "plugin-event");
            assert.equal(event.event, "stirred");
            assert.equal(JSON.parse(event.data).total, 2);
            assert.deepEqual(
              eventsOf(older),
              [],
              "a client that didn't ask never gets plug-in events",
            );

            assert.deepEqual(eventsOf(phone), [], "nor does a device without the admin scope");

            yield* eventually(
              "repeated background work",
              Effect.map(call(owner, "ticks"), (reply) =>
                Number(output(reply)) > 2 ? true : undefined,
              ),
            );

            yield* write("2.0.0", "export default () => { throw new Error('Not ready'); };");
            const [broken] = catalogOf(yield* owner.request({ type: "plugin-catalog" }));

            assert.equal(broken?.daemon?.running, true);
            assert.match(broken?.daemon?.problem ?? "", /previous one keeps running\. Not ready/);

            assert.deepEqual(output(yield* call(owner, "stir", { by: 1 })), {
              total: 3,
              version: "1.0.0",
              entry: "1.0.0",
            });

            yield* write("2.1.0");
            const [updated] = catalogOf(yield* owner.request({ type: "plugin-catalog" }));

            assert.equal(updated?.daemon?.problem, null);
            assert.deepEqual(output(yield* call(owner, "stir", { by: 1 })), {
              total: 4,
              version: "2.1.0",
              entry: "2.1.0",
            });

            yield* write("2.2.0");

            yield* eventually(
              "the new version of the folder, without a request to reload",
              Effect.map(call(owner, "stir", { by: 0 }), (reply) =>
                JSON.stringify(output(reply)) ===
                JSON.stringify({ total: 4, version: "2.2.0", entry: "2.2.0" })
                  ? true
                  : undefined,
              ),
            );

            yield* eventually(
              "the push that reloads the interface",
              Effect.sync(() =>
                owner.pushes.some((push) => push.type === "plugins-changed") ? true : undefined,
              ),
            );

            assert.ok(older.pushes.every((push) => push.type !== "plugins-changed"));

            yield* eventually(
              "the previous version stopping",
              Effect.map(call(owner, "disposed"), (reply) =>
                output(reply) === "2.1.0" ? true : undefined,
              ),
            );

            const hanging = Effect.runPromise(call(owner, "hang")).then(
              () => "answered",
              () => "closed",
            );

            yield* call(owner, "ticks");
            assert.equal(yield* daemon.shutDown("8 seconds"), true, "a hanging call doesn't block");
            yield* Effect.promise(() => hanging);
          }),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const owner = yield* daemon.unix();

            assert.equal(output(yield* call(owner, "recipe")), "butter");
            assert.equal(output(yield* call(owner, "disposed")), "2.2.0");

            assert.deepEqual(
              catalogOf(yield* owner.request({ type: "remove-plugin-package", source: root })),
              [],
            );

            const missing = yield* call(owner, "stir", { by: 1 });

            assert.ok(missing.type === "error" && missing.code === "plugin-unavailable");
            assert.equal(missing.message, "pot isn’t available. It isn’t installed.");

            const [again] = catalogOf(
              yield* owner.request({ type: "install-plugin-package", source: root }),
            );

            assert.equal(again?.hasData, true);
            assert.deepEqual(output(yield* call(owner, "stir", { by: 1 })), {
              total: 5,
              version: "2.2.0",
              entry: "2.2.0",
            });

            yield* owner.request({ type: "remove-plugin-package", source: root, deleteData: true });
            yield* owner.request({ type: "install-plugin-package", source: root });

            assert.equal(output(yield* call(owner, "recipe")), null);
            assert.deepEqual(output(yield* call(owner, "stir", { by: 1 })), {
              total: 1,
              version: "2.2.0",
              entry: "2.2.0",
            });

            const off = yield* owner.request({ type: "set-plugin-safe-mode", on: true });

            assert.ok(off.type === "plugins" && off.daemonSafeMode?.reason === "requested");
            assert.equal(
              failure(yield* call(owner, "stir", { by: 1 })),
              "Pot isn’t available. Plug-ins are off.",
            );

            const on = yield* owner.request({ type: "set-plugin-safe-mode", on: false });

            assert.ok(on.type === "plugins" && on.daemonSafeMode === null);
            assert.equal(on.plugins.find(({ id }) => id === "pot")?.daemon?.running, true);
          }),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log(
  "A plug-in's daemon part changed missions started by a user and a phone, stopped them by name before anything was saved, kept its data, and reloaded in place.",
);
