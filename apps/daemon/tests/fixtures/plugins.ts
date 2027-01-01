import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import type { PluginCatalog, PluginManifest } from "@chef/domain";
import { Effect } from "effect";

import { normalizeSource, PluginPackages } from "../../src/plugins/packages";
import { Plugins } from "../../src/plugins/plugins";
import { attempt, runPromise } from "../../src/shared/errors";

const execute = promisify(execFile);

const content = (file: { content: string }) => Buffer.from(file.content, "base64").toString();

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-plugins-")))),
    (directory) =>
      attempt(async () => {
        const dataDirectory = path.join(directory, "data");
        const databasePath = path.join(directory, "chef.sqlite");

        await mkdir(dataDirectory, { mode: 0o700 });

        const folder = async (name: string, manifest: Record<string, Partial<PluginManifest>>) => {
          const root = path.join(directory, name);

          await mkdir(path.join(root, "dist"), { recursive: true });
          await writeFile(
            path.join(root, "package.json"),
            JSON.stringify({ name, version: "1.0.0", ...manifest }),
          );

          await writeFile(path.join(root, "dist", "app.js"), `export default "${name}";`);

          return root;
        };

        const chef = { id: "kitchen", name: "Kitchen", sdk: "^0.1.0", app: "dist/app.js" };
        const kitchen = await folder("kitchen", { chef });
        const twin = await folder("twin", { chef });
        const unreadable = await folder("unreadable", { chef: { id: "Not An Id", sdk: "^0.1.0" } });
        const future = await folder("future", { chef: { ...chef, id: "future", sdk: "^9.0.0" } });
        const extension = await folder("extension", {});

        await writeFile(path.join(extension, "index.js"), "module.exports = function () {};");
        await writeFile(path.join(kitchen, "secret.txt"), "outside dist");
        await writeFile(path.join(kitchen, "dist", "extra.js"), "extra");
        await symlink(path.join(kitchen, "secret.txt"), path.join(kitchen, "dist", "link.js"));

        const first = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const packages = new PluginPackages({ dataDirectory, database: first });
            const installed = await packages.install(kitchen);
            const [plugin] = installed.plugins ?? [];

            assert.equal(plugin?.enabled, true);
            assert.equal(plugin?.name, "Kitchen");
            assert.equal(plugin?.problem, null);

            for (const [refused, reason] of [
              [twin, "already uses the id"],
              [unreadable, "can't read"],
            ] as const)
              await assert.rejects(packages.install(refused), (cause: Error) =>
                cause.message.includes(reason),
              );

            const all = await packages.install(future);

            assert.deepEqual(
              all.packages.map((pkg) => pkg.source),
              [kitchen, future],
            );

            assert.match(all.plugins?.[1]?.problem ?? "", /It needs version \^9\.0\.0/);
            assert.equal(all.plugins?.[1]?.digest, null);

            assert.equal(
              normalizeSource(" https://www.npmjs.com/package/@ada/soup/v/1.2.0 "),
              "npm:@ada/soup@1.2.0",
            );

            await assert.rejects(packages.install("https://www.npmjs.com/~ada"), /package's page/);

            const link = "https://git.example.com/ada/soup.git";
            const soup = await folder("soup", { chef: { ...chef, id: "soup" } });
            const git = (...args: string[]) =>
              execute("git", [
                "-C",
                soup,
                "-c",
                "user.name=Ada",
                "-c",
                "user.email=ada@x",
                ...args,
              ]);

            Object.assign(process.env, {
              GIT_CONFIG_COUNT: "1",
              GIT_CONFIG_KEY_0: `url.${soup}.insteadOf`,
              GIT_CONFIG_VALUE_0: link,
            });

            await git("init", "--quiet", "--initial-branch=main");
            await git("add", "package.json");
            await git("commit", "--quiet", "--message=Without its build");
            await git("tag", "unbuilt");

            const sources = async () =>
              (await packages.catalog()).packages.map(({ source }) => source);

            await assert.rejects(
              packages.install(link),
              /without its built code: dist\/app\.js is missing/,
            );

            assert.deepEqual(await sources(), [kitchen, future]);

            await git("add", ".");
            await git("commit", "--quiet", "--message=With its build");

            const problemOf = (catalog: PluginCatalog) =>
              catalog.plugins?.find(({ id }) => id === "soup")?.problem;

            assert.equal(problemOf(await packages.install(link)), null);
            await assert.rejects(packages.install(`${link}@unbuilt`), /without its built code/);
            assert.deepEqual(await sources(), [kitchen, future, link]);
            assert.equal(problemOf(await packages.catalog()), null, "the working copy is back");

            await git("tag", "v1");

            const pinned = await packages.install(`${link}@v1`);

            assert.equal(problemOf(pinned), null);
            assert.deepEqual(await sources(), [kitchen, future, `${link}@v1`]);

            await packages.install(link);
            assert.deepEqual(await sources(), [kitchen, future, link]);
            await packages.remove(link);

            await assert.rejects(packages.install(extension), /isn't a Chef plug-in/);
            assert.deepEqual(await sources(), [kitchen, future]);

            const grown = await folder("grown", { chef: { ...chef, id: "grown" } });

            await packages.install(grown);
            await new Plugins(first).setEnabled("grown", false);
          }).pipe(Effect.ensuring(attempt(() => first.close()).pipe(Effect.orDie))),
        );

        const database = await openDatabase(databasePath);

        await runPromise(
          attempt(async () => {
            const plugins = new Plugins(database);
            const [plugin] = await plugins.list();

            assert.ok(plugin?.digest);
            const { digest } = plugin;

            assert.equal(
              content(await plugins.file("kitchen", digest, "app.js")),
              'export default "kitchen";',
            );

            assert.equal(content(await plugins.file("kitchen", digest, "extra.js")), "extra");

            for (const hidden of ["../secret.txt", "link.js", "../package.json", "none.js"])
              await assert.rejects(plugins.file("kitchen", digest, hidden), /has no file/);

            await assert.rejects(plugins.file("kitchen", "stale", "app.js"), /changed on disk/);
            await assert.rejects(plugins.file("grown", digest, "app.js"), /isn't on/);
            await plugins.setEnabled("kitchen", false);
            await assert.rejects(plugins.file("kitchen", digest, "app.js"), /isn't on/);

            const ids = async () => (await new Plugins(database).list()).map(({ id }) => id);

            await plugins.setOrder(["grown", "kitchen"]);

            assert.deepEqual(await ids(), ["grown", "kitchen", "future"]);

            await plugins.setOrder(["kitchen"]);

            assert.deepEqual(await ids(), ["kitchen", "grown", "future"]);

            const packages = new PluginPackages({ dataDirectory, database });
            const listed = async () =>
              (await packages.catalog()).plugins?.find((item) => item.id === "kitchen");

            assert.equal((await listed())?.enabled, false);

            await plugins.setEnabled("kitchen", true);

            const next = await folder("kitchen-next", {
              chef: { ...chef, daemon: "dist/daemon.js", app: undefined },
            });

            await writeFile(
              path.join(next, "dist", "daemon.js"),
              'export default (chef) => chef.function("daemon:a/b#cook@123456", (next) => next());',
            );

            assert.deepEqual(await plugins.describeUpdate(kitchen, kitchen, next), {
              source: kitchen,
              name: "Kitchen",
              version: "1.0.0",
              nextVersion: "1.0.0",
              problem: null,
              addedParts: ["daemon"],
              removedParts: ["app"],
              addedOverrides: ["daemon:a/b#cook"],
              removedOverrides: [],
            });

            assert.match(
              (await plugins.describeUpdate(kitchen, kitchen, future))?.problem ?? "",
              /It needs version \^9\.0\.0/,
            );

            await writeFile(path.join(kitchen, "dist", "daemon.js"), "export default () => {};");
            await folder("kitchen", {
              chef: { ...chef, app: undefined, daemon: "dist/daemon.js" },
            });

            assert.deepEqual((await listed())?.newParts, ["daemon"], "an added part starts off");

            await folder("kitchen", { chef: { ...chef, daemon: "dist/daemon.js" } });

            const both = await listed();

            assert.deepEqual(both?.newParts, ["app", "daemon"], "a part that comes back is new");
            assert.equal(both?.digest, null, "no interface loads a part that is off");
            await assert.rejects(plugins.file("kitchen", digest, "app.js"), /isn't on/);

            await plugins.setEnabled("kitchen", true);

            const accepted = await listed();

            assert.equal(accepted?.newParts, undefined);
            assert.equal(accepted?.digest, digest);

            const removed = await packages.remove(kitchen);

            assert.ok(removed.plugins?.every((item) => item.id !== "kitchen"));

            const bundle = (version: string) =>
              folder(path.join(version, "stats"), { chef: { ...chef, id: "stats" } });

            const shipped = (version: string) =>
              new Plugins(database, undefined, undefined, path.join(directory, version));

            const stats = async (version: string) =>
              (await shipped(version).list()).find(({ id }) => id === "stats");

            const firstRoot = await bundle("chef-1");
            const secondRoot = await bundle("chef-2");
            const claimed = await folder("claimed", { chef: { ...chef, id: "stats" } });

            assert.deepEqual(
              [await stats("chef-1")].map((item) => [item?.enabled, item?.bundled, item?.root]),
              [[true, true, firstRoot]],
            );

            const withBundled = new PluginPackages({
              dataDirectory,
              database,
              plugins: shipped("chef-1"),
            });

            await assert.rejects(withBundled.install(claimed), /comes with Chef/);
            await shipped("chef-1").setEnabled("stats", false);

            const catalog = await withBundled.catalog();

            assert.equal(catalog.plugins?.find(({ id }) => id === "stats")?.enabled, false);
            assert.ok(catalog.packages.every(({ source }) => !source.includes("stats")));

            const updated = await stats("chef-2");

            assert.deepEqual([updated?.enabled, updated?.root], [false, secondRoot]);
            assert.equal(await stats("chef-3"), undefined);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
