import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { InstalledPlugin } from "@chef/domain";
import type { Response, Snapshot } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";
import { greet, pairPhone, reply } from "./phone-client";

const environment: NodeJS.ProcessEnv = { ...process.env, CHEF_SECRET_STORE: "file" };

delete environment.CHEF_DAEMON_TCP;

delete environment.CHEF_DAEMON_TOKEN;

delete environment.CHEF_DAEMON_MANAGED;

const pot = (stateFile: string) => `
import { writeFileSync } from "node:fs";
import { definePlugin } from "@usechef/plugin-sdk/daemon";

const state = (value) => writeFileSync(${JSON.stringify(stateFile)}, value);

export default definePlugin((chef) => {
  state("running");
  chef.onDispose(() => state("stopped"));
  chef.operation("mission.start", (next, mission) => {
    if (mission.prompt.includes("burn")) throw new Error("Nothing burns here");
    return next({ ...mission, prompt: mission.prompt + " Season it." });
  });
  chef.background(() => { throw new Error("Boiled over " + Math.random()); }, { everyMs: 1 });
});
`;

const snapshotOf = (client: DaemonClient) =>
  Effect.map(
    client.request({ type: "snapshot" }),
    (response): Snapshot => reply(response, "snapshot").snapshot,
  );

const potIn = (response: Response): InstalledPlugin | undefined =>
  reply(response, "plugins").plugins.find(({ id }) => id === "pot");

const eventually = (description: string, check: () => Promise<boolean>) =>
  Effect.promise(check).pipe(
    Effect.flatMap((done) =>
      done ? Effect.void : Effect.fail(new Error(`Still waiting: ${description}`)),
    ),
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
  );

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-phone-")))),
    (directory) =>
      Effect.gen(function* () {
        const dataDir = path.join(directory, "data");
        const root = path.join(directory, "pot");
        const extension = path.join(directory, "spoon");
        const stateFile = path.join(directory, "state");

        const manifest = (version: string) =>
          Effect.promise(() =>
            writeFile(
              path.join(root, "package.json"),
              JSON.stringify({
                name: "chef-pot",
                version,
                type: "module",
                chef: { id: "pot", name: "Pot", sdk: "^0.1.0", daemon: "daemon.js" },
              }),
            ),
          );

        const partIs = (state: "running" | "stopped") =>
          eventually(`the daemon part ${state}`, async () => {
            return (await readFile(stateFile, "utf8")) === state;
          });

        yield* Effect.promise(async () => {
          await Promise.all([mkdir(dataDir, { mode: 0o700 }), mkdir(root), mkdir(extension)]);
          await writeFile(path.join(root, "daemon.js"), pot(stateFile));
          await writeFile(
            path.join(extension, "package.json"),
            JSON.stringify({ name: "spoon", version: "1.0.0", pi: { extensions: ["./spoon.js"] } }),
          );

          await writeFile(path.join(extension, "spoon.js"), "module.exports = function () {};");
        });

        yield* manifest("1.0.0");

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const desktop = yield* daemon.unix();

            yield* greet(desktop, "desktop");

            const { listener } = reply(
              yield* desktop.request({
                type: "enable-remote-listener",
                host: "127.0.0.1",
                port: 0,
              }),
              "remote-listener",
            );

            const address = `127.0.0.1:${listener.port}`;
            const phone = yield* pairPhone(daemon, desktop, address, ["read", "admin"]);
            const guest = yield* pairPhone(daemon, desktop, address, ["read", "operate"]);

            const heard = Effect.map(Effect.all([desktop, phone, guest].map(snapshotOf)), () =>
              [desktop, phone, guest].map(
                ({ pushes }) => pushes.filter(({ type }) => type === "plugins-changed").length,
              ),
            );

            const changes = (
              what: string,
              times: 0 | 1,
              client: DaemonClient,
              command: Parameters<DaemonClient["request"]>[0],
            ) =>
              Effect.gen(function* () {
                const [onDesktop = 0, onPhone = 0] = yield* heard;
                const response = yield* client.request(command);

                assert.notEqual(response.type, "error", JSON.stringify(response));
                assert.deepEqual(yield* heard, [onDesktop + times, onPhone + times, 0], what);

                yield* Effect.all(
                  [desktop, phone].flatMap((reader) => [
                    reader.request({ type: "plugins" }),
                    reader.request({ type: "pi-extension-catalog" }),
                  ]),
                );

                assert.deepEqual(
                  yield* heard,
                  [onDesktop + times, onPhone + times, 0],
                  `${what}, then reading the list again`,
                );

                return response;
              });

            const toggle = (enabled: boolean) =>
              ({ type: "set-plugin-enabled", id: "pot", enabled }) as const;

            yield* changes("a Pi package", 1, desktop, {
              type: "install-pi-package",
              source: extension,
            });

            yield* changes("a Pi extension turned off", 1, phone, {
              type: "set-pi-extension-enabled",
              path: path.join(extension, "spoon.js"),
              enabled: false,
            });

            yield* changes("a plug-in", 1, desktop, { type: "install-pi-package", source: root });
            yield* partIs("running");

            const { agentAccounts } = yield* snapshotOf(phone);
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

            const promptOf = (response: Response) =>
              Effect.map(
                phone.request({
                  type: "thread",
                  missionId: reply(response, "mission-started").missionId,
                  after: 0,
                }),
                (thread) => JSON.stringify(reply(thread, "thread-state").events),
              );

            for (const client of [phone, guest]) {
              assert.equal(
                reply(yield* start(client, "Please burn it."), "error").message,
                "Pot stopped this: Nothing burns here",
              );

              assert.deepEqual((yield* snapshotOf(phone)).missions, [], "nothing was saved");
            }

            assert.match(
              yield* promptOf(yield* start(phone, "Cook the rice.")),
              /Cook the rice\. Season it\./,
            );

            const before = yield* heard;

            assert.equal(potIn(yield* guest.request({ type: "plugins" }))?.daemon?.running, true);

            for (const command of [
              toggle(false),
              { type: "set-plugin-order", ids: ["pot"] },
              { type: "set-plugin-safe-mode", on: true },
              { type: "remove-pi-package", source: root },
            ] as const) {
              const refused = reply(yield* guest.request(command), "error");

              assert.equal(refused.code, "forbidden");
              assert.equal(refused.message, `This device isn't allowed to run ${command.type}.`);
            }

            assert.equal(potIn(yield* guest.request({ type: "plugins" }))?.enabled, true);
            assert.deepEqual(yield* heard, before, "a refused change changes nothing");

            const off = yield* changes("a plug-in turned off", 1, phone, toggle(false));

            assert.equal(potIn(off)?.daemon?.running, false);
            yield* partIs("stopped");
            yield* changes("a plug-in that was off already", 0, phone, toggle(false));
            assert.doesNotMatch(
              yield* promptOf(yield* start(phone, "Now burn it.")),
              /Season it\./,
            );

            const on = yield* changes("a plug-in turned on", 1, phone, toggle(true));

            assert.equal(potIn(on)?.daemon?.running, true);
            yield* partIs("running");
            assert.equal(
              reply(yield* start(phone, "Please burn it."), "error").message,
              "Pot stopped this: Nothing burns here",
            );

            const ids = reply(on, "plugins").plugins.map(({ id }) => id);

            assert.ok(ids.length > 1, "Analytics comes with Chef");
            yield* changes("the order", 1, phone, {
              type: "set-plugin-order",
              ids: ids.toReversed(),
            });

            yield* changes("the same order", 0, phone, {
              type: "set-plugin-order",
              ids: ids.toReversed(),
            });

            yield* changes("safe mode", 1, phone, { type: "set-plugin-safe-mode", on: true });
            yield* partIs("stopped");
            yield* changes("safe mode again", 0, phone, { type: "set-plugin-safe-mode", on: true });
            yield* changes("safe mode off", 1, phone, { type: "set-plugin-safe-mode", on: false });
            yield* partIs("running");

            const [known = 0] = yield* heard;

            yield* manifest("2.0.0");
            yield* desktop.request({ type: "update-pi-packages", sources: [root] });

            assert.equal(potIn(yield* phone.request({ type: "plugins" }))?.version, "2.0.0");
            assert.deepEqual((yield* heard)[0], known + 1, "an update");

            yield* changes("a removal", 1, phone, { type: "remove-pi-package", source: root });
            yield* partIs("stopped");
          }),
        );
      }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  ),
);

console.log(
  "A paired phone used, stopped and started a plug-in, and every client heard of it once.",
);
