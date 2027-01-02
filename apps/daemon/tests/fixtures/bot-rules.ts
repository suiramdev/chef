import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Response } from "@chef/protocol";
import { Effect } from "effect";

import { withDaemon } from "./daemon-client";

const environment = { ...process.env };

delete environment.CHEF_DAEMON_MANAGED;

const developer = {
  name: "Dev",
  title: "Software Developer",
  description: "Builds features and fixes bugs across the codebase.",
  instructions:
    "You are a software developer. Read the surrounding code before changing it, keep changes small and focused, match the existing style, and verify your work with the project's own checks before reporting back.",
  image: null,
  avatar: null,
  harnessId: "chef",
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  skills: { type: "all" },
  mcpServers: [],
  availability: { type: "everywhere" },
} as const;

const snapshotOf = (response: Response) => {
  assert.ok(response.type === "snapshot", JSON.stringify(response));

  return response.snapshot;
};

const botOf = (response: Response) => {
  assert.ok(response.type === "bot", JSON.stringify(response));

  return response.bot;
};

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-bot-rules-"))),
    (dataDir) =>
      Effect.gen(function* () {
        const ids = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();

            for (const starter of snapshotOf(yield* client.request({ type: "snapshot" })).bots)
              snapshotOf(
                yield* client.request({ type: "archive-bot", botId: starter.id, archived: true }),
              );

            const a = botOf(yield* client.request({ type: "create-bot", ...developer, name: "A" }));

            const b = botOf(yield* client.request({ type: "create-bot", ...developer, name: "B" }));

            yield* client.request({ type: "reorder-bots", botIds: [b.id, a.id] });
            const chosen = snapshotOf(
              yield* client.request({ type: "set-default-bot", botId: a.id }),
            );

            assert.equal(chosen.defaultBotId, a.id);

            const archived = snapshotOf(
              yield* client.request({ type: "archive-bot", botId: a.id, archived: true }),
            );

            assert.equal(archived.defaultBotId, b.id, "archiving the default falls back");

            for (const title of ["", "   "]) {
              const refused = yield* client.request({
                type: "create-bot",
                ...developer,
                name: "Untitled",
                title,
              });

              assert.equal(
                refused.type,
                "error",
                `a bot titled ${JSON.stringify(title)} is refused`,
              );
            }

            for (const title of ["", "   "]) {
              const refused = yield* client.request({ type: "update-bot", botId: b.id, title });
              assert.equal(refused.type, "error", `a title can't become ${JSON.stringify(title)}`);
            }

            const titled = botOf(
              yield* client.request({
                type: "create-bot",
                ...developer,
                name: "Titled",
                title: "  Staff  ",
              }),
            );

            assert.equal(titled.title, "Staff", "the title is trimmed");

            client.close();

            return { a: a.id, b: b.id, titled: titled.id };
          }),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const restored = snapshotOf(yield* client.request({ type: "snapshot" }));
            assert.equal(restored.defaultBotId, ids.b, "the archived default stays cleared");

            const back = snapshotOf(
              yield* client.request({ type: "archive-bot", botId: ids.a, archived: false }),
            );

            assert.deepEqual(
              back.bots.map((bot) => bot.id),
              [ids.b, ids.a, ids.titled],
              "B leads the order, so a stale default on A would show here",
            );

            assert.equal(back.defaultBotId, ids.b, "un-archiving doesn't restore the old default");

            const refusedName = (response: Response, message: string) => {
              assert.ok(response.type === "error", `${message}: ${JSON.stringify(response)}`);
              assert.equal(response.code, "name-taken", message);
              assert.equal(response.field, "name", message);
            };

            refusedName(
              yield* client.request({ type: "create-bot", ...developer, name: " b " }),
              "an active name is taken whatever its case",
            );

            yield* client.request({ type: "archive-bot", botId: ids.b, archived: true });
            const reused = botOf(
              yield* client.request({ type: "create-bot", ...developer, name: "B" }),
            );

            assert.equal(reused.name, "B", "archiving frees a name");

            refusedName(
              yield* client.request({ type: "archive-bot", botId: ids.b, archived: false }),
              "an archived bot can't come back under a taken name",
            );

            refusedName(
              yield* client.request({ type: "update-bot", botId: ids.titled, name: "a" }),
              "a rename can't take another bot's name",
            );

            const recased = snapshotOf(
              yield* client.request({ type: "update-bot", botId: ids.titled, name: "TITLED" }),
            );

            assert.ok(
              recased.bots.some((bot) => bot.name === "TITLED"),
              "a bot can change the case of its own name",
            );

            client.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Bot rules hold across restarts.");
