import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { ThreadEvent } from "@chef/domain";
import { fauxToolCall, getCurrentSystemPrompt } from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { messagingGuidance } from "../../src/engines/pi/chef-tools";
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

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

const shelfQuestion = "Which shelf?";

// SAFETY: a TypeScript extension using Pi's virtual module for its types, with a startup dialog, a startup notification, a tool and a slash command.
const pantryLabel = `
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export default function (pi: ExtensionAPI) {
  let shelf: string = "unknown";

  pi.on("session_start", async (_event, ctx) => {
    shelf = (await ctx.ui.select(${JSON.stringify(shelfQuestion)}, ["Top", "Bottom"])) ?? "cancelled";
    ctx.ui.notify("Shelf: " + shelf, "info");
  });

  pi.registerTool({
    name: "pantry_label",
    label: "Pantry label",
    description: "Write a pantry label for an item.",
    parameters: {
      type: "object",
      properties: { item: { type: "string" } },
      required: ["item"],
    },
    async execute(_id, params: { item: string }) {
      await writeFile(join(process.env.CHEF_EXTENSION_OUT!, "label.txt"), params.item + " on " + shelf);

      return { content: [{ type: "text", text: "Labelled." }], details: undefined };
    },
  });

  pi.registerCommand("stock", {
    description: "Count the jars.",
    handler: async (_args, ctx) => {
      ctx.ui.notify("Counted 3 jars", "warning");
    },
  });
}
`;

// SAFETY: a package with a pi manifest whose entry is not an index file, the layout Pi resolves through package.json.
const jarCounterManifest = JSON.stringify({
  name: "jar-counter",
  pi: { extensions: ["./main.js"] },
});

const jarCounterMain = `
const { writeFile } = require("node:fs/promises");
const { join } = require("node:path");

module.exports = function (pi) {
  pi.registerTool({
    name: "count_jars",
    label: "Count jars",
    description: "Count the jars.",
    parameters: { type: "object", properties: {} },
    async execute() {
      await writeFile(join(process.env.CHEF_EXTENSION_OUT, "jars.txt"), "3 jars");
      return { content: [{ type: "text", text: "3 jars" }], details: undefined };
    },
  });
};
`;

const houseRules = `
module.exports = function (pi) {
  pi.on("before_agent_start", () => ({ systemPrompt: "You label jars." }));
};
`;

// SAFETY: proves a disabled extension never executes: loading it at all leaves a marker.
const tripwire = `
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
writeFileSync(join(process.env.CHEF_EXTENSION_OUT, "tripwire.txt"), "loaded");
module.exports = function () {};
`;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-extensions-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const out = path.join(directory, "out");

        await mkdir(dataDirectory, { mode: 0o700 });
        await mkdir(out);
        process.env.CHEF_EXTENSION_OUT = out;

        const database = await openDatabase(path.join(directory, "chef.sqlite"));

        await runPromise(
          attempt(async () => {
            const extensions = new PiExtensions({ dataDirectory, database });
            const folder = extensions.directory;

            await mkdir(path.join(folder, "jar-counter"), { recursive: true });
            await writeFile(path.join(folder, "pantry-label.ts"), pantryLabel);
            await writeFile(path.join(folder, "jar-counter", "package.json"), jarCounterManifest);
            await writeFile(path.join(folder, "jar-counter", "main.js"), jarCounterMain);
            await writeFile(
              path.join(folder, "broken.js"),
              `throw new Error("broken on purpose");`,
            );

            await writeFile(path.join(folder, "house-rules.js"), houseRules);
            await writeFile(path.join(folder, "tripwire.js"), tripwire);

            const listed = await extensions.catalog();

            assert.deepEqual(
              listed.extensions.map(({ name, enabled }) => [name, enabled]),
              [
                ["broken", true],
                ["house-rules", true],
                ["jar-counter", true],
                ["pantry-label", true],
                ["tripwire", true],
              ],
            );

            const trip = listed.extensions.find((entry) => entry.name === "tripwire");

            assert.ok(trip);

            const toggled = await extensions.setEnabled(trip.path, false);

            assert.equal(
              toggled.extensions.find((entry) => entry.name === "tripwire")?.enabled,
              false,
            );

            await assert.rejects(extensions.setEnabled(path.join(folder, "missing.js"), false), {
              field: "path",
            });

            const projectId = await database.createProject("Pantry", [repository]);
            const pi = scriptedPi();
            const { accounts, agentAccountId } = await piAccounts(
              database,
              dataDirectory,
              pi,
              extensions,
            );

            const threads = new Threads(database, dataDirectory, accounts);

            const shelfAsked = (after: number) =>
              threads.next(
                (event): event is Approval =>
                  event.type === "approval-requested" &&
                  event.toolName === "Extension" &&
                  threads.events.indexOf(event) >= after,
              );

            let system = "";

            pi.script((context) => {
              system = getCurrentSystemPrompt([...context.messages]);

              return act(
                fauxToolCall("pantry_label", { item: "flour" }, { id: "label" }),
                fauxToolCall("count_jars", {}, { id: "jars" }),
              );
            }, reply("Labelled and counted."));

            const labelled = await threads.start(projectId, agentAccountId, "auto", "Label.");
            const asked = await shelfAsked(0);

            assert.deepEqual(asked.questions, [
              {
                question: shelfQuestion,
                options: [
                  { label: "Top", description: "" },
                  { label: "Bottom", description: "" },
                ],
                multiSelect: false,
              },
            ]);

            await threads.manager.respond(labelled.id, asked.approvalId, "allow", {
              [shelfQuestion]: "Top",
            });

            await threads.completed(labelled);

            assert.match(system, /^You label jars\./, "an extension can replace the system prompt");
            assert.ok(system.includes(messagingGuidance), "a replaced prompt lost the reply rules");
            assert.match(system, /Project context supplied by Chef/);
            assert.equal(await readFile(path.join(out, "label.txt"), "utf8"), "flour on Top");
            assert.equal(await readFile(path.join(out, "jars.txt"), "utf8"), "3 jars");
            await assert.rejects(access(path.join(out, "tripwire.txt")), { code: "ENOENT" });

            const notices = (missionId: string) =>
              threads.events.flatMap((event) =>
                event.type === "notice" && event.missionId === missionId
                  ? [[event.level, event.text] as const]
                  : [],
              );

            assert.ok(
              notices(labelled.id).some(
                ([level, text]) => level === "info" && text === "Shelf: Top",
              ),
              JSON.stringify(notices(labelled.id)),
            );

            assert.ok(
              notices(labelled.id).some(
                ([level, text]) =>
                  level === "error" &&
                  text.startsWith("Pi extension broken.js failed to load") &&
                  text.includes("broken on purpose"),
              ),
              JSON.stringify(notices(labelled.id)),
            );

            const before = threads.events.length;
            const counted = await threads.start(projectId, agentAccountId, "auto", "/stock");
            const again = await shelfAsked(before);

            await threads.manager.respond(counted.id, again.approvalId, "deny");
            await threads.completed(counted);

            assert.ok(
              notices(counted.id).some(
                ([level, text]) => level === "warning" && text === "Counted 3 jars",
              ),
              JSON.stringify(notices(counted.id)),
            );

            assert.ok(
              notices(counted.id).some(([, text]) => text === "Shelf: cancelled"),
              JSON.stringify(notices(counted.id)),
            );

            assert.equal(pi.unanswered(), 0);

            const replayed = await database.threadReplay(counted.id, 0);

            assert.ok(
              replayed.events.some(
                (event) => event.type === "notice" && event.text === "Counted 3 jars",
              ),
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        process.stdout.write(
          "Pi extensions loaded from Chef's folder: tools, dialogs, notifications and commands work; disabled and broken ones never run.\n",
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
