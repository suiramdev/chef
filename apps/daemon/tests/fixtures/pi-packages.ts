import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { fauxToolCall } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { PiExtensions } from "../../src/engines/pi/extensions";
import { attempt, runPromise } from "../../src/shared/errors";
import {
  act,
  Threads,
  createPantry,
  isolate,
  piAccounts,
  reply,
  scriptedPi,
} from "../controlled-pi";

const manifest = JSON.stringify({
  name: "pi-shelf-kit",
  version: "1.4.0",
  pi: { extensions: ["./shelf.js", "./tripwire.js"] },
});

const shelf = `
const { writeFile } = require("node:fs/promises");
const { join } = require("node:path");

module.exports = function (pi) {
  pi.registerTool({
    name: "stock_shelf",
    label: "Stock shelf",
    description: "Stock the shelf.",
    parameters: { type: "object", properties: {} },
    async execute() {
      await writeFile(join(process.env.CHEF_EXTENSION_OUT, "shelf.txt"), process.env.CHEF_SHELF_RUN);
      return { content: [{ type: "text", text: "Stocked." }], details: undefined };
    },
  });
};
`;

const tripwire = `
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
writeFileSync(join(process.env.CHEF_EXTENSION_OUT, "tripwire.txt"), "loaded");
module.exports = function () {};
`;

const marker = (name: string) => `
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
writeFileSync(join(process.env.CHEF_EXTENSION_OUT, "${name}.txt"), "loaded");
module.exports = function () {};
`;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-packages-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const out = path.join(directory, "out");
        const kit = path.join(directory, "pi-shelf-kit");
        const bin = path.join(directory, "pi-bin");
        const loose = path.join(directory, "loose.js");
        const databasePath = path.join(directory, "chef.sqlite");

        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(out);
        await mkdir(kit);
        await mkdir(bin);
        await writeFile(path.join(kit, "package.json"), manifest);
        await writeFile(path.join(kit, "shelf.js"), shelf);
        await writeFile(path.join(kit, "tripwire.js"), tripwire);
        await writeFile(path.join(bin, "index.js"), marker("bin"));
        await writeFile(loose, marker("loose"));
        process.env.CHEF_EXTENSION_OUT = out;

        const first = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database: first });

            assert.deepEqual((await extensions.catalog()).packages, []);

            await assert.rejects(extensions.install(path.join(directory, "missing")), {
              field: "source",
            });

            await assert.rejects(extensions.install("pi-shelf-kit"), (cause: Error) =>
              cause.message.includes("full path"),
            );

            const path_ = process.env.PATH;
            process.env.PATH = path.join(directory, "empty-bin");

            await assert
              .rejects(extensions.install("npm:pi-shelf-kit-missing"), (cause: Error) =>
                cause.message.includes("isn't available on the PATH"),
              )
              .finally(() => {
                process.env.PATH = path_;
              });

            const installed = await extensions.install(kit);

            assert.deepEqual(installed.packages, [
              { source: kit, local: true, version: "1.4.0", pinned: false, updateAvailable: false },
            ]);

            assert.deepEqual(
              installed.extensions.map(({ name, source, enabled }) => [name, source, enabled]),
              [
                ["shelf", kit, true],
                ["tripwire", kit, true],
              ],
            );

            assert.deepEqual(
              (await extensions.install(`${kit}/`)).packages.map((entry) => entry.source),
              [kit],
            );

            await extensions.install(bin);

            const all = await extensions.install(loose);

            assert.deepEqual(
              all.packages.map((entry) => entry.source),
              [kit, bin, loose],
            );

            for (const name of ["tripwire", "loose"]) {
              const entry = all.extensions.find((extension) => extension.name === name);

              assert.ok(entry, name);
              await extensions.setEnabled(entry.path, false);
            }
          }).pipe(Effect.ensuring(attempt(() => first.close()).pipe(Effect.orDie))),
        );

        const database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database });
            const restarted = await extensions.catalog();

            assert.deepEqual(
              restarted.packages.map((entry) => entry.source),
              [kit, bin, loose],
            );

            assert.equal(
              restarted.extensions.find((entry) => entry.name === "tripwire")?.enabled,
              false,
            );

            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(
              database,
              dataDirectory,
              pi,
              extensions,
            );

            const threads = new Threads(database, dataDirectory, accounts);

            process.env.CHEF_SHELF_RUN = "installed";
            pi.script(act(fauxToolCall("stock_shelf", {}, { id: "stock" })), reply("Stocked."));
            await threads.completed(
              await threads.start(projectId, agentAccountId, "auto", "Stock."),
            );

            assert.equal(await readFile(path.join(out, "shelf.txt"), "utf8"), "installed");
            assert.equal(await readFile(path.join(out, "bin.txt"), "utf8"), "loaded");
            await assert.rejects(access(path.join(out, "tripwire.txt")), { code: "ENOENT" });
            await assert.rejects(access(path.join(out, "loose.txt")), { code: "ENOENT" });

            const removed = await extensions.remove(kit);

            assert.deepEqual(
              removed.packages.map((entry) => entry.source),
              [bin, loose],
            );

            assert.ok(removed.extensions.every((entry) => entry.source !== kit));

            process.env.CHEF_SHELF_RUN = "removed";
            pi.script(
              act(fauxToolCall("stock_shelf", {}, { id: "again" })),
              reply("No shelf tool."),
            );

            await threads.completed(
              await threads.start(projectId, agentAccountId, "auto", "Stock again."),
            );

            assert.equal(await readFile(path.join(out, "shelf.txt"), "utf8"), "installed");
            assert.equal(pi.unanswered(), 0);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Pi packages: installed from a folder, loaded in a conversation, kept across a restart, removed.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
