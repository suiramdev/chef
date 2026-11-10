import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { openDatabase, type Database } from "@chef/database";
import { Effect } from "effect";

import { PiRuntime } from "../../src/engines/pi/runtime";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";

const runtimeFor = (database: Database, dataDirectory: string) =>
  new PiRuntime({
    dataDirectory,
    database,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: () => database.hasSealedSecrets(),
    }),
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-credentials-")))),
    (directory) =>
      attempt(async () => {
        // SAFETY: provider keys in the developer's environment would also configure Pi; only stored credentials may count here.
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|OPENAI_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
            delete process.env[key];

        process.env.HOME = directory;

        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(dataDirectory, "chef.sqlite");
        const secret = `sk-chef-${randomUUID()}`;
        let database = await openDatabase(filename);
        const agentAccountId = (await database.snapshot()).agentAccounts.find(
          (account) => account.harnessId === "pi",
        )?.id;

        assert.ok(agentAccountId, "a fresh database holds the Pi account");

        await runPromise(
          attempt(async () => {
            const runtime = runtimeFor(database, dataDirectory);
            const store = runtime.credentials(agentAccountId);

            assert.equal(
              (await runtime.account(agentAccountId).availableModels()).some(
                (model) => model.provider === "openai",
              ),
              false,
            );

            assert.deepEqual(
              await store.modify("openai", async (current) => {
                assert.equal(current, undefined);

                return { type: "api_key", key: secret };
              }),
              { type: "api_key", key: secret },
            );

            const oauth = {
              type: "oauth" as const,
              refresh: "refresh-1",
              access: "access-1",
              expires: 1_800_000_000_000,
              accountId: "acct-9",
            };

            await store.modify("github-copilot", async () => oauth);

            assert.deepEqual(await store.read("openai"), { type: "api_key", key: secret });
            assert.deepEqual(await store.read("github-copilot"), oauth);
            assert.deepEqual(
              [...(await store.list())].sort((a, b) => a.providerId.localeCompare(b.providerId)),
              [
                { providerId: "github-copilot", type: "oauth" },
                { providerId: "openai", type: "api_key" },
              ],
            );

            assert.deepEqual(
              await store.modify("openai", async () => undefined),
              { type: "api_key", key: secret },
              "An update that returns nothing keeps the stored credential.",
            );

            const unknownAccount = runtime.credentials(randomUUID());

            assert.equal(await unknownAccount.read("openai"), undefined);
            assert.deepEqual(await unknownAccount.list(), []);
            await assert.rejects(
              unknownAccount.modify("openai", async () => ({ type: "api_key", key: secret })),
              /no longer exists/,
            );

            assert.ok(
              (
                await runtimeFor(database, dataDirectory).account(agentAccountId).availableModels()
              ).some((model) => model.provider === "openai"),
              "A key stored in Chef configures that provider for Pi.",
            );

            const seen: Array<string | undefined> = [];

            await Promise.all(
              Array.from({ length: 8 }, () =>
                store.modify("counter", async (current) => {
                  const previous = current?.type === "api_key" ? current.key : undefined;

                  seen.push(previous);
                  // SAFETY: yields between read and write, so an unserialized store would interleave here.
                  await setImmediate();

                  return { type: "api_key", key: String(Number(previous ?? 0) + 1) };
                }),
              ),
            );

            assert.deepEqual(seen, [undefined, "1", "2", "3", "4", "5", "6", "7"]);
            assert.deepEqual(await store.read("counter"), { type: "api_key", key: "8" });

            await store.delete("github-copilot");

            assert.equal(await store.read("github-copilot"), undefined);
            assert.deepEqual((await store.list()).map((item) => item.providerId).sort(), [
              "counter",
              "openai",
            ]);

            const raw = Buffer.concat(
              await Promise.all(
                [filename, `${filename}-wal`].map((file) =>
                  readFile(file).catch(() => Buffer.alloc(0)),
                ),
              ),
            );

            assert.ok(
              raw.includes("openai"),
              "The search covers the bytes the credential rows live in.",
            );

            assert.equal(raw.includes(secret), false);
            assert.equal(raw.includes("refresh-1"), false);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            const reopened = runtimeFor(database, dataDirectory).credentials(agentAccountId);

            assert.deepEqual(await reopened.read("openai"), { type: "api_key", key: secret });
            assert.equal(await reopened.read("github-copilot"), undefined);

            await reopened.delete("openai");

            assert.equal(await reopened.read("openai"), undefined);
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );

        console.log(JSON.stringify({ credentials: "sealed" }));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
