import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { Effect } from "effect";

import { PiRuntime } from "../../src/engines/pi/runtime";
import { EngineRegistry } from "../../src/engines/registry";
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

const signal = () => new AbortController().signal;

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-discovery-")))),
    (directory) =>
      attempt(async () => {
        // SAFETY: provider keys in the developer's environment would also configure Pi; only the stored credential may count here.
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|OPENAI_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
            delete process.env[key];

        process.env.HOME = directory;

        const secret = `sk-chef-${randomUUID()}`;
        const requests: Array<{ url: string; key: string | undefined }> = [];
        // SAFETY: stands in for the provider's list endpoint: a revision Pi doesn't ship, a model it does, a family it has never seen and a variant whose capabilities can't be inherited.
        const provider = createServer((request, response) => {
          requests.push({
            url: request.url ?? "",
            key: [request.headers["x-api-key"]].flat()[0],
          });

          response.setHeader("content-type", "application/json");
          response.end(
            JSON.stringify({
              data: [
                { id: "claude-fable-5-2", display_name: "Claude Fable 5.2", type: "model" },
                { id: "claude-fable-5-1", display_name: "Renamed upstream", type: "model" },
                { id: "claude-zephyr-1", display_name: "Claude Zephyr 1", type: "model" },
                { id: "claude-fable-5-2-fast", display_name: "Fast", type: "model" },
              ],
              has_more: false,
              last_id: "claude-fable-5-2-fast",
            }),
          );
        });

        provider.listen(0, "127.0.0.1");
        await once(provider, "listening");

        // SAFETY: the address of a listening TCP server is always an AddressInfo.
        const { port } = provider.address() as AddressInfo;
        const baseUrl = `http://127.0.0.1:${port}`;
        const dataDirectory = path.join(directory, "data");

        await mkdir(path.join(dataDirectory, "pi"), { recursive: true, mode: 0o700 });
        await writeFile(
          path.join(dataDirectory, "pi", "models.json"),
          JSON.stringify({ providers: { anthropic: { baseUrl } } }),
        );

        const database = await openDatabase(path.join(dataDirectory, "chef.sqlite"));
        const agentAccountId = (await database.snapshot()).agentAccounts.find(
          (account) => account.harnessId === "pi",
        )?.id;

        assert.ok(agentAccountId, "a fresh database holds the Pi account");

        await runPromise(
          attempt(async () => {
            const accounts = EngineRegistry.driver("pi").accounts;
            const first = runtimeFor(database, dataDirectory);

            await first
              .credentials(agentAccountId)
              .modify("anthropic", async () => ({ type: "api_key", key: secret }));

            const pi = first.account(agentAccountId);
            const listed = await accounts.models({ pi, signal: signal() });
            const byId = new Map(listed?.models.map((model) => [model.id, model]));
            const discovered = byId.get("anthropic/claude-fable-5-2");
            const sibling = byId.get("anthropic/claude-fable-5-1");

            assert.deepEqual(requests, [{ url: "/v1/models?limit=1000", key: secret }]);
            assert.ok(
              discovered,
              "A revision Pi doesn't ship is listed once the provider reports it.",
            );

            assert.ok(sibling);
            assert.equal(discovered.name, "Claude Fable 5.2");
            assert.equal(discovered.reasoning, true);
            assert.deepEqual(discovered.effortLevels, sibling.effortLevels);
            assert.notEqual(
              sibling.name,
              "Renamed upstream",
              "A model Pi ships keeps Pi's own row.",
            );

            assert.equal(byId.has("anthropic/claude-zephyr-1"), false);
            assert.equal(byId.has("anthropic/claude-fable-5-2-fast"), false);

            const native = await pi.availableModel("anthropic", "claude-fable-5-2");
            const nativeSibling = await pi.availableModel("anthropic", "claude-fable-5-1");

            assert.ok(native);
            assert.ok(nativeSibling);
            assert.equal(native.baseUrl, baseUrl);
            assert.equal(native.contextWindow, nativeSibling.contextWindow);
            assert.equal(native.maxTokens, nativeSibling.maxTokens);
            assert.deepEqual(native.input, nativeSibling.input);
            assert.deepEqual(native.compat, nativeSibling.compat);
            assert.deepEqual(
              {
                input: native.cost.input,
                output: native.cost.output,
                cacheRead: native.cost.cacheRead,
                cacheWrite: native.cost.cacheWrite,
              },
              { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
            );

            assert.equal(nativeSibling.cost.input, 10, "The price cut stays on the new revision.");

            await accounts.models({ pi, signal: signal() });

            assert.equal(requests.length, 1, "A fresh listing is not fetched again.");

            provider.close();
            await once(provider, "close");

            const restarted = await accounts.models({
              pi: runtimeFor(database, dataDirectory).account(agentAccountId),
              signal: signal(),
            });

            assert.ok(
              restarted?.models.some((model) => model.id === "anthropic/claude-fable-5-2"),
              "A discovered model is still listed after a restart, without the network.",
            );
          }).pipe(
            Effect.ensuring(
              attempt(async () => {
                provider.close();
                await database.close();
              }).pipe(Effect.orDie),
            ),
          ),
        );

        console.log(JSON.stringify({ discovery: "listed" }));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
