import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { ExtensionContext, LoadExtensionsResult } from "@earendil-works/pi-coding-agent";
import { Effect } from "effect";
import { build } from "esbuild";

import { PiExtensions } from "../../src/engines/pi/extensions";
import { loadPiSdk } from "../../src/engines/pi/sdk";
import { DaemonParts } from "../../src/plugins/daemon-parts";
import { connectPi } from "../../src/plugins/pi-host";
import { Plugins } from "../../src/plugins/plugins";
import { attempt, runPromise } from "../../src/shared/errors";

const tool = (name: string) => `
export default function (pi) {
  const chef = connectToChef("pot");

  pi.registerTool({
    name: "${name}",
    label: "Stir",
    description: "Stir the pot.",
    parameters: { type: "object", properties: { by: { type: "number" } }, required: ["by"] },
    async execute(_id, { by }) {
      const total = await chef.call("stir", by);

      return { content: [{ type: "text", text: "Stirred " + total + " times." }], details: undefined };
    },
  });
}
`;

const [, , helper] = process.argv;

assert.ok(helper, "the path of the SDK's Pi helper");

const imported = `import { connectToChef } from "@usechef/plugin-sdk/pi";`;

const daemon = `
export default (chef) => {
  let total = 0;
  chef.method("stir", (by) => { total += by; chef.emit("stirred", total); return total; });
};
`;

async function stir(
  { extensions, errors }: LoadExtensionsResult,
  name: string,
  context: ExtensionContext,
): Promise<string> {
  assert.deepEqual(errors, []);
  const found = extensions.flatMap((extension) => extension.tools.get(name) ?? []);

  assert.equal(found.length, 1, `${name} is registered once`);

  return found[0]!.definition.execute("call", { by: 2 }, undefined, undefined, context).then(
    ({ content }) => JSON.stringify(content),
    (cause: Error) => cause.message,
  );
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-parts-")))),
    (directory) =>
      attempt(async () => {
        const dataDirectory = path.join(directory, "data");
        const root = path.join(directory, "pot");
        const events: string[] = [];

        const manifest = (version: string, chef: Record<string, string> = {}) =>
          writeFile(
            path.join(root, "package.json"),
            JSON.stringify({
              name: "chef-pot",
              version,
              type: "module",
              pi: { extensions: ["./stir.js", "./typed.ts", "./bundled.js"] },
              chef: { id: "pot", name: "Pot", sdk: "^0.1.0", daemon: "daemon.js", ...chef },
            }),
          );

        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(root);
        await manifest("1.2.0");
        await writeFile(path.join(root, "daemon.js"), daemon);
        await writeFile(path.join(root, "stir.js"), imported + tool("stir"));
        await writeFile(
          path.join(root, "typed.ts"),
          `${imported}\nenum Speed { Slow }\nconst speed: number = Speed.Slow;\n${tool("stir_typed")}`,
        );

        await build({
          stdin: {
            contents: `import { connectToChef } from ${JSON.stringify(helper)};${tool("stir_bundled")}`,
            resolveDir: root,
          },
          bundle: true,
          format: "esm",
          outfile: path.join(root, "bundled.js"),
        });

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        const parts = new DaemonParts({
          dataDirectory,
          safeMode: false,
          database,
          secrets: { seal: async (value) => value, open: async (value) => value },
          checkArguments: () => {},
          snapshot: async () => ({ ...(await database.snapshot()), activity: [] }),
          emit: (plugin, event, data) => void events.push(`${plugin} ${event} ${data}`),
        });

        await runPromise(
          attempt(async () => {
            const plugins = new Plugins(database, parts);
            const extensions = new PiExtensions({ dataDirectory, database, plugins });

            const installed = await extensions.install(root);

            assert.deepEqual(
              installed.extensions.map(({ name }) => name),
              ["Pot (bundled.js)", "Pot (stir.js)", "Pot (typed.ts)"],
            );

            const sdk = await loadPiSdk();
            // SAFETY: the tools under test never read their context.
            const context = {} as ExtensionContext;

            const load = async (names: ReadonlyArray<string>) => {
              const loader = new sdk.DefaultResourceLoader({
                cwd: directory,
                agentDir: path.join(directory, "agent"),
                settingsManager: sdk.SettingsManager.inMemory({}, { projectTrusted: false }),
                additionalExtensionPaths: names.map((name) => path.join(root, name)),
              });

              await loader.reload();

              return loader.getExtensions();
            };

            const alone = await load(["bundled.js"]);

            assert.match(
              await stir(alone, "stir_bundled", context),
              /this is Pi without Chef\. Don't try again/,
              "plain Pi loads the extension, and a call explains itself",
            );

            await connectPi(dataDirectory, plugins);
            const loaded = await load(["stir.js", "typed.ts", "bundled.js"]);

            assert.match(await stir(loaded, "stir", context), /Stirred 2 times/);
            assert.match(await stir(loaded, "stir_typed", context), /Stirred 4 times/);
            assert.match(await stir(loaded, "stir_bundled", context), /Stirred 6 times/);
            assert.deepEqual(events, ["pot stirred 2", "pot stirred 4", "pot stirred 6"]);

            const ask = (version?: string) =>
              plugins.call({ id: "pot", method: "stir", input: "0", version }, () => true);

            assert.equal(
              await ask("1.0.0"),
              "6",
              "an older caller of the same major version works",
            );

            await assert.rejects(ask("2.0.0"), {
              code: "plugin-unavailable",
              message:
                "Pot isn’t available. Its version there, 1.2.0, doesn’t work with version 2.0.0 here.",
            });

            assert.equal(
              await plugins.call({ id: "gone", method: "stir", input: "0" }, () => false),
              undefined,
              "a member learns nothing about what is installed",
            );

            await plugins.setEnabled("pot", false);

            assert.equal(
              await stir(loaded, "stir", context),
              "Pot isn’t available. It’s off. Don't try again: tell the user to check it in Marketplace › Plug-ins in Chef.",
            );

            await plugins.setEnabled("pot", true);
            await parts.setSafeMode(true);

            assert.match(await stir(loaded, "stir", context), /Plug-ins are off/);

            await parts.setSafeMode(false);
            await manifest("1.2.0", { sdk: "^9.0.0" });
            await plugins.startDaemonParts();

            assert.match(await stir(loaded, "stir", context), /needs version \^9\.0\.0/);

            await extensions.remove(root);

            assert.match(
              await stir(loaded, "stir", context),
              /pot isn’t available\. It isn’t installed/,
            );
          }).pipe(
            Effect.ensuring(
              attempt(async () => {
                await parts.close();
                await database.close();
              }).pipe(Effect.orDie),
            ),
          ),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
