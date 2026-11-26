import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Response } from "@chef/protocol";
import { Effect, Schedule } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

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
  harnessId: "pi",
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  skills: { type: "all" },
  mcpServers: [],
  availability: { type: "everywhere" },
} as const;

const devops = {
  name: "Ops",
  title: "DevOps Engineer",
  description: "Handles infrastructure, deployments and CI.",
  instructions:
    "You are a DevOps engineer. Keep infrastructure reproducible and observable, prefer reversible changes, confirm before anything destructive or outward-facing, and never expose secrets in logs or output.",
  image: null,
  avatar: null,
  harnessId: "pi",
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  skills: { type: "all" },
  mcpServers: [],
  availability: { type: "outside-projects" },
} as const;

const snapshotOf = (response: Response) => {
  assert.ok(response.type === "snapshot", JSON.stringify(response));

  return response.snapshot;
};

const names = (bots: ReadonlyArray<{ name: string }>) => bots.map((bot) => bot.name);

const nthPush = (client: DaemonClient, count: number) =>
  Effect.suspend(() =>
    client.pushes.length >= count
      ? Effect.succeed(client.pushes[count - 1])
      : Effect.fail(new Error(`Still waiting for push ${count}`)),
  ).pipe(
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 200 }),
    Effect.map((push) => {
      assert.ok(push?.type === "snapshot-changed", JSON.stringify(push));

      return push.snapshot;
    }),
  );

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-bots-"))),
    (dataDir) =>
      Effect.gen(function* () {
        const ids = yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();

            const seeded = snapshotOf(yield* client.request({ type: "snapshot" }));
            assert.deepEqual(
              names(seeded.bots),
              ["Lead", "Dev", "Reviewer", "Eggbot"],
              "a new database starts with the starter agents",
            );

            assert.ok(
              seeded.bots.every(
                (bot) =>
                  bot.harnessId === "pi" &&
                  bot.agentAccountId === null &&
                  bot.approvalMode === "auto" &&
                  bot.availability.type === "everywhere" &&
                  bot.instructions.length > 0,
              ),
              "starter agents run on the default account and follow the thread's approvals",
            );

            assert.deepEqual(
              seeded.bots.map((bot) => bot.avatar),
              ["crown", "laptop", "magnifier", "hatching-egg"],
              "each starter agent wears an avatar of its own",
            );

            assert.equal(seeded.defaultBotId, seeded.bots[0]?.id);
            assert.deepEqual(
              seeded.bots.map((bot) => bot.skills),
              [
                { type: "all" },
                { type: "all" },
                { type: "all" },
                { type: "selected", names: ["manage-agents"] },
              ],
              "Lead is the default, and Eggbot loads only the agent-management skill",
            );

            for (const starter of seeded.bots)
              snapshotOf(
                yield* client.request({ type: "archive-bot", botId: starter.id, archived: true }),
              );

            const watcher = yield* daemon.unix();
            const empty = snapshotOf(yield* client.request({ type: "snapshot" }));
            assert.deepEqual(empty.bots, [], "deleted starters leave the list");
            assert.equal(empty.defaultBotId, null);

            const created = yield* client.request({
              type: "create-bot",
              ...developer,
              name: "  Dev  ",
            });

            assert.ok(created.type === "bot", JSON.stringify(created));
            const dev = created.bot;
            assert.equal(
              dev.name,
              "Dev",
              "the name is trimmed, and a deleted starter's name is free",
            );

            assert.equal(dev.position, 4, "a new bot goes after the deleted starters");
            assert.equal(dev.archivedAt, null);

            const pushed = yield* nthPush(watcher, 1);
            assert.deepEqual(names(pushed.bots), ["Dev"], "other clients see the new bot");
            assert.equal(pushed.defaultBotId, dev.id, "the only bot is the default");

            const listed = yield* client.request({ type: "list-bots" });
            assert.ok(listed.type === "bots");
            assert.deepEqual(listed.bots, [dev]);

            const patched = snapshotOf(
              yield* client.request({
                type: "update-bot",
                botId: dev.id,
                title: "Staff engineer",
                avatar: "cat",
              }),
            );

            assert.deepEqual(
              patched.bots[0],
              { ...dev, title: "Staff engineer", avatar: "cat" },
              "a patch changes only the fields it carries",
            );

            yield* nthPush(watcher, 2);

            const ops = yield* client.request({ type: "create-bot", ...devops });
            assert.ok(ops.type === "bot");
            assert.equal(ops.bot.position, 5, "a new bot goes last");
            assert.deepEqual(ops.bot.availability, { type: "outside-projects" });

            const third = yield* client.request({
              type: "create-bot",
              ...developer,
              name: "Third",
              availability: { type: "selected-projects", projectIds: [randomUUID()] },
            });

            assert.ok(third.type === "bot");
            assert.equal(third.bot.position, 6, "positions stay dense");

            const reordered = snapshotOf(
              yield* client.request({
                type: "reorder-bots",
                botIds: [third.bot.id, ops.bot.id, dev.id],
              }),
            );

            assert.deepEqual(names(reordered.bots), ["Third", "Ops", "Dev"]);
            assert.equal(reordered.defaultBotId, third.bot.id, "the fallback follows the order");

            const partial = yield* client.request({
              type: "reorder-bots",
              botIds: [ops.bot.id, dev.id],
            });

            assert.equal(partial.type, "error", "a reorder missing an active bot is refused");

            const duplicated = yield* client.request({
              type: "reorder-bots",
              botIds: [ops.bot.id, ops.bot.id, dev.id],
            });

            assert.equal(duplicated.type, "error", "a reorder repeating a bot is refused");

            const archived = snapshotOf(
              yield* client.request({ type: "archive-bot", botId: third.bot.id, archived: true }),
            );

            assert.deepEqual(names(archived.bots), ["Ops", "Dev"], "archived bots leave the list");
            assert.equal(archived.defaultBotId, ops.bot.id);

            const afterArchive = yield* client.request({ type: "list-bots" });
            assert.ok(afterArchive.type === "bots");
            assert.deepEqual(names(afterArchive.bots), ["Ops", "Dev"]);

            const withArchived = yield* client.request({
              type: "reorder-bots",
              botIds: [third.bot.id, dev.id, ops.bot.id],
            });

            assert.equal(withArchived.type, "error", "archived bots can't be reordered");

            const remaining = snapshotOf(
              yield* client.request({ type: "reorder-bots", botIds: [dev.id, ops.bot.id] }),
            );

            assert.deepEqual(names(remaining.bots), ["Dev", "Ops"]);

            const toArchived = yield* client.request({
              type: "set-default-bot",
              botId: third.bot.id,
            });

            assert.equal(toArchived.type, "error", "an archived bot can't be the default");

            const chosen = snapshotOf(
              yield* client.request({ type: "set-default-bot", botId: ops.bot.id }),
            );

            assert.equal(chosen.defaultBotId, ops.bot.id, "an explicit default wins over order");

            const unknown = randomUUID();

            for (const command of [
              { type: "update-bot", botId: unknown, name: "Ghost" },
              { type: "archive-bot", botId: unknown, archived: true },
              { type: "set-default-bot", botId: unknown },
            ] as const) {
              const refused = yield* client.request(command);
              assert.ok(refused.type === "error", `${command.type} refuses an unknown bot`);
              assert.equal(refused.message.includes("no longer exists"), true, refused.message);
            }

            const foreignAccount = yield* client.request({
              type: "update-bot",
              botId: dev.id,
              agentAccountId: unknown,
            });

            assert.ok(foreignAccount.type === "error");
            assert.equal(foreignAccount.field, "account", "an unknown account is refused");

            const blank = yield* client.request({ type: "update-bot", botId: dev.id, name: "  " });
            assert.equal(blank.type, "error", "a blank name is refused");

            yield* client.request({ type: "update-bot", botId: dev.id, description: "Ships" });
            const afterRefusals = yield* nthPush(watcher, 9);
            assert.equal(
              afterRefusals.bots[0]?.description,
              "Ships",
              "refused commands push nothing",
            );

            client.close();
            watcher.close();

            return { dev: dev.id, ops: ops.bot.id, third: third.bot.id };
          }),
        );

        yield* withDaemon(dataDir, environment, (daemon) =>
          Effect.gen(function* () {
            const client = yield* daemon.unix();
            const restored = snapshotOf(yield* client.request({ type: "snapshot" }));
            assert.deepEqual(
              names(restored.bots),
              ["Dev", "Ops"],
              "order survives a restart, and deleted starters are never seeded again",
            );

            assert.equal(restored.bots[0]?.title, "Staff engineer", "patches survive a restart");
            assert.equal(restored.defaultBotId, ids.ops, "the default survives a restart");

            const cleared = snapshotOf(
              yield* client.request({ type: "set-default-bot", botId: null }),
            );

            assert.equal(cleared.defaultBotId, ids.dev, "clearing falls back to the first bot");

            const restoredBot = snapshotOf(
              yield* client.request({ type: "archive-bot", botId: ids.third, archived: false }),
            );

            assert.ok(
              restoredBot.bots.some((bot) => bot.id === ids.third),
              "an archived bot can come back",
            );

            client.close();
          }),
        );
      }),
    (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
  ),
);

console.log("Bots are created, patched, reordered, archived and restored across restarts.");
