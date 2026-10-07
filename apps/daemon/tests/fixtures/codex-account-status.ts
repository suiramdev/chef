import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { AgentAccountStatus } from "@chef/domain";
import { Effect, Exit } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { attempt, runPromise } from "../../src/errors";

// Controlled official-style provider responses, not a real native account or AI smoke.
const execute = promisify(execFile);
const root = await realpath(await mkdtemp(path.join(tmpdir(), "chef-codex-account-status-")));
const originalEnvironment = { ...process.env };
const originalCwd = process.cwd();
let database: Database | undefined;

async function select(profile: string, provider: string): Promise<void> {
  await writeFile(path.join(profile, "selected-provider.json"), JSON.stringify({ provider }), {
    mode: 0o600,
  });
}

function expectStatus(
  status: AgentAccountStatus,
  authentication: AgentAccountStatus["authentication"],
  authKind: AgentAccountStatus["authKind"],
  identity: string | null,
): void {
  assert.equal(status.available, true);
  assert.equal(status.authentication, authentication);
  assert.equal(status.authKind, authKind);
  assert.equal(status.identity, identity);
}

await runPromise(
  Effect.acquireUseRelease(
    Effect.void,
    () =>
      attempt(async () => {
        const bin = path.join(root, "Codex's controlled bin");
        const home = path.join(root, "owned home");
        const defaultProfile = path.join(home, ".codex");
        const explicitProfile = path.join(root, "Codex's selected profile");
        const unrelatedProfile = path.join(root, "unrelated owned profile");
        const temporaryDirectory = path.join(root, "tmp");
        const dataDirectory = path.join(root, "chef-data");
        const commandCwd = path.join(root, "different command parent");

        for (const directory of [
          bin,
          defaultProfile,
          explicitProfile,
          unrelatedProfile,
          temporaryDirectory,
          dataDirectory,
          commandCwd,
        ])
          await mkdir(directory, { recursive: true, mode: 0o700 });

        await symlink(
          await realpath(
            path.resolve(path.dirname(process.argv[2]!), "../../../..", "node_modules"),
          ),
          path.join(root, "node_modules"),
          "dir",
        );

        await writeFile(
          path.join(root, ".chef-codex-fixture-owner"),
          "chef-controlled-codex-owned-root-v1\n",
          { mode: 0o600 },
        );

        const executable = path.join(bin, "codex");
        await copyFile(process.argv[2]!, executable);
        await chmod(executable, 0o700);
        await symlink(process.execPath, path.join(bin, "node"));

        // No inherited credentials or PATH candidate can select an installed agent executable.
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, {
          HOME: home,
          PATH: bin,
          TMPDIR: temporaryDirectory,
          CHEF_CODEX_FIXTURE_ROOT: root,
          CODEX_HOME: explicitProfile,
        });

        process.chdir(root);
        const filename = path.join(dataDirectory, "chef.sqlite");
        database = await openDatabase(filename);
        let accounts = new AgentAccountManager(database, dataDirectory);
        const defaultAccount = (await database.snapshot()).agentAccounts.find(
          (account) => account.harnessId === "codex" && account.configDirectory === null,
        );

        assert.ok(defaultAccount);

        const providers = [
          ["chatgpt-paid", "ready", "subscription", "owned@example.invalid"],
          ["chatgpt-free", "ready", "other", null],
          ["chatgpt-unknown", "ready", "other", null],
          ["api-key", "ready", "api-key", null],
          ["bedrock", "ready", "other", null],
          ["local", "ready", "other", null],
          ["disconnected", "required", "unknown", null],
        ] as const;

        for (const [provider, authentication, authKind, identity] of providers) {
          await select(explicitProfile, provider);
          expectStatus(
            await accounts.status(defaultAccount.id),
            authentication,
            authKind,
            identity,
          );
        }

        // A CLI exists, but a rejected/incompatible native protocol is never proof of readiness.
        await select(explicitProfile, "chatgpt-paid");

        for (const scenario of ["account-error", "account-incompatible"]) {
          process.env.CHEF_CODEX_FIXTURE_SCENARIO = scenario;
          expectStatus(await accounts.status(defaultAccount.id), "unknown", "unknown", null);
        }

        delete process.env.CHEF_CODEX_FIXTURE_SCENARIO;
        expectStatus(
          await accounts.status(defaultAccount.id),
          "ready",
          "subscription",
          "owned@example.invalid",
        );

        // The copied real login command must restore its selector snapshot, not inherit the shell's
        // unrelated profile. Both executable and explicit profile require POSIX apostrophe quoting.
        for (const selector of [undefined, "", explicitProfile]) {
          if (selector === undefined) delete process.env.CODEX_HOME;
          else process.env.CODEX_HOME = selector;

          const effectiveProfile = selector || defaultProfile;
          await select(effectiveProfile, "disconnected");
          await select(unrelatedProfile, "api-key");
          const status = await accounts.status(defaultAccount.id);
          expectStatus(status, "required", "unknown", null);
          await execute("/bin/sh", ["-c", status.loginCommand!], {
            cwd: commandCwd,
            env: { ...process.env, CODEX_HOME: unrelatedProfile },
            timeout: 10_000,
          });

          expectStatus(
            await accounts.status(defaultAccount.id),
            "ready",
            "subscription",
            "owned@example.invalid",
          );

          process.env.CODEX_HOME = unrelatedProfile;
          expectStatus(await accounts.status(defaultAccount.id), "ready", "api-key", null);

          if (selector === undefined) delete process.env.CODEX_HOME;
          else process.env.CODEX_HOME = selector;
        }

        await database.close();
        database = await openDatabase(filename);
        accounts = new AgentAccountManager(database, dataDirectory);
        expectStatus(
          await accounts.status(defaultAccount.id),
          "ready",
          "subscription",
          "owned@example.invalid",
        );
      }),
    (_, exit) =>
      attempt(async () => {
        if (database) await database.close();
        await rm(root, { recursive: true, force: true });
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            process.chdir(originalCwd);

            for (const key of Object.keys(process.env)) delete process.env[key];
            Object.assign(process.env, originalEnvironment);
          }),
        ),
        Effect.catchAll((cause) =>
          Exit.isFailure(exit)
            ? Effect.sync(() =>
                process.stderr.write(
                  "Owned status fixture cleanup failed; preserving primary failure.\n",
                ),
              )
            : Effect.fail(cause),
        ),
        Effect.orDie,
      ),
  ),
);
