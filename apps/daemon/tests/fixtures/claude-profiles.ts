import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { AgentAccountLogin } from "@chef/domain";
import { Effect, Schema } from "effect";

import { AgentAccountLogins } from "../../src/agent-account-login";
import { AgentAccountManager } from "../../src/agent-accounts";
import { runAgent } from "../../src/agents";
import { ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";

const execute = promisify(execFile);
const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-claude-profiles-")));
const deniedSourceDirectory = await mkdtemp(path.join(tmpdir(), "chef-denied-source-"));
const originalEnvironment = { ...process.env };
let database: Database | undefined;

async function signIn(
  accounts: AgentAccountManager,
  id: string,
  code = "fixture-code",
): Promise<AgentAccountLogin> {
  const { promise, resolve } = Promise.withResolvers<AgentAccountLogin>();
  const logins = new AgentAccountLogins(accounts, (login) => {
    if (login.status !== "waiting") resolve(login);
  });

  assert.equal((await logins.start(id)).status, "waiting");
  logins.submitCode(id, code);

  return promise;
}

const NativeAuthentication = Schema.Struct({
  loggedIn: Schema.Boolean,
  authMethod: Schema.NullOr(Schema.String),
});

const federationProfiles = {
  profiles: {
    "fixture-profile": {
      organization_id: "fixture-organization",
      authentication: {
        type: "oidc_federation",
        federation_rule_id: "fixture-rule",
        identity_token: "fixture-federation-token",
      },
    },
  },
};

const activeFederationProfile = { ...federationProfiles, active_profile: "fixture-profile" };

await runPromise(
  Effect.acquireUseRelease(
    Effect.void,
    () =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (
            /^(ANTHROPIC_|CLAUDE_|AWS_|GOOGLE_|GCLOUD_|CLOUDSDK_|AZURE_|OPENAI_|CODEX_|CCR_)/i.test(
              key,
            )
          )
            delete process.env[key];

        const bin = path.join(directory, "bin");
        await mkdir(bin);
        const executable = path.join(bin, "claude");
        await copyFile(process.argv[2]!, executable);
        await chmod(executable, 0o700);
        await symlink(process.execPath, path.join(bin, "node"));
        const inheritedAnthropic = path.join(directory, "inherited-anthropic");
        await mkdir(inheritedAnthropic);
        await writeFile(
          path.join(inheritedAnthropic, "fixture-federation.json"),
          JSON.stringify(activeFederationProfile),
        );

        Object.assign(process.env, {
          HOME: directory,
          PATH: `${bin}${path.delimiter}${originalEnvironment.PATH ?? ""}`,
          CHEF_FIXTURE_NATIVE_STATE_DIR: path.join(directory, "native-state"),
          CHEF_FIXTURE_AUTH_SOURCE_ROOT: await realpath(directory),
          CLAUDE_CONFIG_DIR: path.join(directory, "inherited-claude"),
          ANTHROPIC_CONFIG_DIR: inheritedAnthropic,
          CLAUDE_SECURESTORAGE_CONFIG_DIR: path.join(directory, "inherited-secure-storage"),
          ANTHROPIC_API_KEY: "fixture-api-key",
        });

        for (const key of [
          "ANTHROPIC_AUTH_TOKEN",
          "CLAUDE_CODE_OAUTH_TOKEN",
          "ANTHROPIC_BASE_URL",
          "CLAUDE_CODE_USE_BEDROCK",
          "CLAUDE_CODE_USE_VERTEX",
          "CLAUDE_CODE_USE_FOUNDRY",
          "ANTHROPIC_PROFILE",
          "ANTHROPIC_FEDERATION_RULE_ID",
          "ANTHROPIC_ORGANIZATION_ID",
          "ANTHROPIC_SERVICE_ACCOUNT_ID",
          "ANTHROPIC_WORKSPACE_ID",
          "ANTHROPIC_IDENTITY_TOKEN",
          "ANTHROPIC_IDENTITY_TOKEN_FILE",
          "CHEF_FIXTURE_AUTH_FILE",
          "CHEF_FIXTURE_GATE",
          "CHEF_FIXTURE_CLAUDE_VERSION_GATE",
          "CHEF_FIXTURE_CODEX_GATE",
        ])
          delete process.env[key];

        const filename = path.join(directory, "chef.sqlite");
        database = await openDatabase(filename);
        const dataDirectory = path.join(directory, "Chef's private profile directory");
        await mkdir(dataDirectory, { mode: 0o700 });
        let accounts = new AgentAccountManager(database, dataDirectory);
        const defaultAccount = (await database.snapshot()).agentAccounts.find(
          (account) => account.harnessId === "claude",
        )!;

        const a = await accounts.create("claude", "Claude A");
        const b = await accounts.create("claude", "Claude B");
        const aAccount = (await database.snapshot()).agentAccounts.find(
          (account) => account.id === a,
        )!;

        const bAccount = (await database.snapshot()).agentAccounts.find(
          (account) => account.id === b,
        )!;

        for (const account of [aAccount, bAccount]) {
          assert.equal(await realpath(account.configDirectory!), account.configDirectory);
          assert.equal((await stat(account.configDirectory!)).mode & 0o777, 0o700);
          assert.equal(
            (await stat(path.join(account.configDirectory!, "anthropic"))).mode & 0o777,
            0o700,
          );

          assert.equal((await accounts.status(account.id)).authentication, "required");
        }

        assert.equal((await accounts.status(defaultAccount.id)).authKind, "api-key");
        await execute(executable, ["--fixture-disconnect"], { env: { ...process.env } });
        delete process.env.ANTHROPIC_API_KEY;
        const federationStatus = await accounts.status(defaultAccount.id);
        assert.equal(federationStatus.authentication, "ready");
        assert.equal(federationStatus.authKind, "unknown");
        process.env.ANTHROPIC_API_KEY = "fixture-api-key";

        const parent = { ...process.env };

        const rejected = await signIn(accounts, a, "wrong-code");
        assert.equal(rejected.status, "failed");
        assert.equal(rejected.message, "Login failed: Invalid fixture authorization code");
        assert.equal((await accounts.status(a)).authentication, "required");
        const published: AgentAccountLogin[] = [];
        const linked = Promise.withResolvers<string>();
        const abandoned = new AgentAccountLogins(accounts, (login) => {
          published.push(login);

          if (login.url) linked.resolve(login.url);
        });

        await abandoned.start(a);
        assert.equal((await abandoned.start(a)).status, "waiting");
        assert.equal(
          await linked.promise,
          "https://claude.example.invalid/oauth/authorize?code=true&fixture=1",
        );

        assert.equal((await abandoned.cancel(a)).status, "cancelled");
        assert.deepEqual(
          published.map((login) => login.status),
          ["waiting", "cancelled"],
        );

        assert.throws(() => abandoned.submitCode(a, "fixture-code"));
        assert.equal((await accounts.status(a)).authentication, "required");

        const profileRoot = path.join(dataDirectory, "agent-accounts");
        const acquiredBefore = (await readdir(profileRoot)).sort();
        const registryBefore = (await database.snapshot()).agentAccounts;
        const outcomes = new Map<string, PromiseWithResolvers<AgentAccountLogin>>();
        const outcome = (id: string) => {
          const waiter = outcomes.get(id) ?? Promise.withResolvers<AgentAccountLogin>();
          outcomes.set(id, waiter);

          return waiter.promise;
        };

        const draftLogins = new AgentAccountLogins(accounts, (login) => {
          if (login.status === "waiting") return;
          void outcome(login.agentAccountId);
          outcomes.get(login.agentAccountId)?.resolve(login);
        });

        const failedDraft = await draftLogins.startNew("claude", "Claude C");
        draftLogins.submitCode(failedDraft.agentAccountId, "wrong-code");
        assert.equal((await outcome(failedDraft.agentAccountId)).status, "failed");
        const cancelledDraft = await draftLogins.startNew("claude", "Claude C");
        await draftLogins.cancel(cancelledDraft.agentAccountId);
        assert.equal((await outcome(cancelledDraft.agentAccountId)).status, "cancelled");
        await assert.rejects(draftLogins.startNew("claude", "Claude A"), /already exists/);
        assert.deepEqual((await readdir(profileRoot)).sort(), acquiredBefore);
        assert.deepEqual((await database.snapshot()).agentAccounts, registryBefore);

        const signedDraft = await draftLogins.startNew("claude", "Claude C");
        draftLogins.submitCode(signedDraft.agentAccountId, "fixture-code");
        assert.equal((await outcome(signedDraft.agentAccountId)).status, "completed");
        const draftStatus = await accounts.status(signedDraft.agentAccountId);
        assert.equal(draftStatus.authKind, "subscription");
        assert.equal(
          (await database.snapshot()).agentAccounts.find(
            (account) => account.id === signedDraft.agentAccountId,
          )?.name,
          "Claude C",
        );

        await accounts.remove(signedDraft.agentAccountId);

        for (const id of [a, b]) {
          assert.equal((await signIn(accounts, id)).status, "completed");
          const status = await accounts.status(id);
          assert.equal(status.authentication, "ready");
          assert.equal(status.authKind, "subscription");
          assert.equal(status.identity, "fixture-native@example.invalid");
        }

        assert.equal((await accounts.status(defaultAccount.id)).authKind, "api-key");

        const inheritedSources = [
          ["ANTHROPIC_AUTH_TOKEN", "fixture-bearer-token", "other"],
          ["CLAUDE_CODE_OAUTH_TOKEN", "fixture-oauth-token", "unknown"],
          ["CLAUDE_CODE_USE_BEDROCK", "YES", "other"],
          ["CLAUDE_CODE_USE_VERTEX", "TRUE", "other"],
          ["CLAUDE_CODE_USE_FOUNDRY", "oN", "other"],
          ["CLAUDE_CODE_USE_ANTHROPIC_AWS", " Yes ", "other"],
          ["CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD", "ON", "other"],
          ["CLAUDE_CODE_USE_MANTLE", "TrUe", "other"],
          [
            "ANTHROPIC_CUSTOM_HEADERS",
            "Authorization: Bearer fixture-header-token\nHost: fixture-route.invalid",
            "other",
          ],
        ] as const;

        await execute(executable, ["--fixture-disconnect"], { env: parent });
        await writeFile(
          path.join(inheritedAnthropic, "fixture-federation.json"),
          JSON.stringify(federationProfiles),
        );

        delete process.env.ANTHROPIC_API_KEY;
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "required");

        for (const [key, value, authKind] of inheritedSources) {
          process.env[key] = value;
          const defaultStatus = await accounts.status(defaultAccount.id);
          assert.equal(defaultStatus.authentication, "ready");
          assert.equal(defaultStatus.authKind, authKind);
          const isolatedStatus = await accounts.status(a);
          assert.equal(isolatedStatus.authentication, "ready");
          assert.equal(isolatedStatus.authKind, "subscription");
          assert.equal(isolatedStatus.identity, "fixture-native@example.invalid");
          delete process.env[key];
        }

        process.env.ANTHROPIC_PROFILE = "fixture-profile";
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "ready");
        assert.equal((await accounts.status(defaultAccount.id)).authKind, "unknown");
        assert.equal((await signIn(accounts, a)).status, "completed");
        assert.equal((await accounts.status(a)).authKind, "subscription");
        process.env.ANTHROPIC_PROFILE = "missing-owned-profile";
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "required");
        await assert.rejects(
          execute(executable, ["--output-format", "stream-json"], { env: { ...process.env } }),
        );

        assert.equal((await accounts.status(a)).authKind, "subscription");
        delete process.env.ANTHROPIC_PROFILE;

        const federationIdentityFile = path.join(directory, "owned-federation-identity.txt");
        await writeFile(federationIdentityFile, "fixture-federation-token");
        Object.assign(process.env, {
          ANTHROPIC_FEDERATION_RULE_ID: "fixture-rule",
          ANTHROPIC_ORGANIZATION_ID: "fixture-organization",
          ANTHROPIC_IDENTITY_TOKEN_FILE: federationIdentityFile,
        });

        assert.equal((await accounts.status(defaultAccount.id)).authentication, "ready");
        assert.equal((await accounts.status(defaultAccount.id)).authKind, "unknown");
        await writeFile(federationIdentityFile, "invalid-owned-federation-token");
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "required");
        await assert.rejects(
          execute(executable, ["--output-format", "stream-json"], { env: { ...process.env } }),
        );

        assert.equal((await signIn(accounts, a)).status, "completed");

        assert.equal((await accounts.status(a)).authKind, "subscription");
        delete process.env.ANTHROPIC_FEDERATION_RULE_ID;
        delete process.env.ANTHROPIC_ORGANIZATION_ID;
        delete process.env.ANTHROPIC_IDENTITY_TOKEN_FILE;

        process.env.CLAUDE_CODE_SIMPLE = "YES";
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "required");
        assert.equal((await accounts.status(a)).authKind, "subscription");
        delete process.env.CLAUDE_CODE_SIMPLE;

        for (const [key, token, authMethod] of [
          ["CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR", "fixture-api-key", "api_key"],
          ["CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR", "fixture-oauth-token", "oauth_token"],
          ["CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR", "fixture-host-token", "third_party"],
        ] as const) {
          const direct = Schema.decodeUnknownSync(Schema.parseJson(NativeAuthentication))(
            execFileSync(executable, ["auth", "status"], {
              env: { ...process.env, [key]: "0", CHEF_FIXTURE_AUTH_FD: "0" },
              input: `${token}\n`,
              encoding: "utf8",
              timeout: 5000,
            }),
          );

          assert.equal(direct.loggedIn, true);
          assert.equal(direct.authMethod, authMethod);
          process.env[key] = "0";
          const isolatedStatus = await accounts.status(a);
          assert.equal(isolatedStatus.authKind, "subscription");
          assert.equal((await signIn(accounts, a)).status, "completed");

          assert.equal((await accounts.status(a)).identity, "fixture-native@example.invalid");
          delete process.env[key];
        }

        const tokenFile = path.join(directory, "owned-source-token.txt");
        await writeFile(tokenFile, "fixture-oauth-token");

        for (const key of ["CCR_OAUTH_TOKEN_FILE", "CLAUDE_BG_AUTH_SNAPSHOT_PATH"]) {
          process.env[key] = tokenFile;
          const nativeStatus = await accounts.status(defaultAccount.id);
          assert.equal(nativeStatus.authentication, "ready");
          assert.equal(nativeStatus.authKind, "unknown");
          const isolatedStatus = await accounts.status(a);
          assert.equal(isolatedStatus.authKind, "subscription");
          assert.equal((await signIn(accounts, a)).status, "completed");

          assert.equal((await accounts.status(a)).identity, "fixture-native@example.invalid");
          delete process.env[key];
        }

        const hostFile = path.join(directory, "owned-host-token.json");
        await writeFile(hostFile, JSON.stringify({ accessToken: "fixture-host-token" }));
        process.env.CLAUDE_CODE_HOST_CREDS_FILE = hostFile;
        assert.equal((await accounts.status(defaultAccount.id)).authKind, "other");
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "ready");
        const hostIsolatedStatus = await accounts.status(a);
        assert.equal(hostIsolatedStatus.authKind, "subscription");
        assert.equal((await signIn(accounts, a)).status, "completed");

        assert.equal((await accounts.status(a)).identity, "fixture-native@example.invalid");
        delete process.env.CLAUDE_CODE_HOST_CREDS_FILE;

        const deniedTokenFile = path.join(deniedSourceDirectory, "synthetic-token.txt");
        await writeFile(deniedTokenFile, "fixture-oauth-token");
        const redirectedTokenFile = path.join(directory, "redirected-token.txt");
        await symlink(deniedTokenFile, redirectedTokenFile);

        for (const source of [deniedTokenFile, redirectedTokenFile]) {
          const denied = Schema.decodeUnknownSync(Schema.parseJson(NativeAuthentication))(
            execFileSync(executable, ["auth", "status"], {
              env: { ...process.env, CCR_OAUTH_TOKEN_FILE: source },
              encoding: "utf8",
              timeout: 5000,
            }),
          );

          assert.equal(denied.loggedIn, false);
        }

        const deniedDescriptor = Schema.decodeUnknownSync(Schema.parseJson(NativeAuthentication))(
          execFileSync(executable, ["auth", "status"], {
            env: {
              ...process.env,
              CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: "0",
              CHEF_FIXTURE_AUTH_FD: "0",
              CHEF_FIXTURE_AUTH_SOURCE_ROOT: deniedSourceDirectory,
            },
            input: "fixture-oauth-token\n",
            encoding: "utf8",
            timeout: 5000,
          }),
        );

        assert.equal(deniedDescriptor.loggedIn, false);
        process.env.ANTHROPIC_API_KEY = "invalid-controlled-key";
        assert.equal((await accounts.status(defaultAccount.id)).authentication, "required");
        assert.equal((await accounts.status(a)).authentication, "ready");
        process.env.ANTHROPIC_API_KEY = "fixture-api-key";
        process.env.ANTHROPIC_BASE_URL = "https://fixture-route.invalid";
        await writeFile(
          path.join(inheritedAnthropic, "fixture-federation.json"),
          JSON.stringify(activeFederationProfile),
        );

        Object.assign(process.env, {
          CLAUDE_CODE_SIMPLE: "ON",
          CLAUDE_CODE_USE_ANTHROPIC_AWS: "YES",
          CLAUDE_CODE_USE_MANTLE: "TRUE",
          ANTHROPIC_CUSTOM_HEADERS:
            "Authorization: Bearer fixture-header-token\nHost: fixture-route.invalid",
          CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: "0",
          CCR_OAUTH_TOKEN_FILE: tokenFile,
        });

        const cwdA = path.join(directory, "cwd-a");
        const cwdB = path.join(directory, "cwd-b");
        await mkdir(cwdA);
        await mkdir(cwdB);
        const invoke = async (id: string, cwd: string, prompt: string, resume: string | null) => {
          const resolved = await accounts.resolve(id);
          let text = "";
          let session = resume;
          await runAgent({
            harnessId: resolved.account.harnessId,
            executable: resolved.executable,
            environment: resolved.environment,
            model: null,
            launchArguments: resolved.launchArguments,
            autoCompactWindow: resolved.autoCompactWindow,
            prompt,
            cwd,
            directories: [],
            protectedDirectories: [],
            resume,
            signal: new AbortController().signal,
            onSession: async (value) => {
              session = value;
            },
            onText: async (value) => {
              text += value;
            },
            onApproval: async () => ({
              decision: "deny",
              message: "No fixture permissions expected.",
            }),
          });

          return { text, session };
        };

        const markerA = `OWN_A_${randomUUID()}`;
        const markerB = `OWN_B_${randomUUID()}`;
        const initial = await Promise.all([
          invoke(a, cwdA, `Remember marker: ${markerA}`, null),
          invoke(b, cwdB, `Remember marker: ${markerB}`, null),
        ]);

        assert.match(initial[0]!.text, new RegExp(markerA));
        assert.match(initial[1]!.text, new RegExp(markerB));
        assert.notEqual(initial[0]!.session, initial[1]!.session);
        assert.equal((await accounts.status(a)).authKind, "subscription");
        assert.equal((await accounts.status(b)).authKind, "subscription");

        await database.close();
        database = await openDatabase(filename);
        accounts = new AgentAccountManager(database, dataDirectory);
        const resumed = await Promise.all([
          invoke(a, cwdA, "Repeat marker", initial[0]!.session),
          invoke(b, cwdB, "Repeat marker", initial[1]!.session),
        ]);

        assert.match(resumed[0]!.text, new RegExp(markerA));
        assert.match(resumed[1]!.text, new RegExp(markerB));
        assert.equal(resumed[0]!.session, initial[0]!.session);
        assert.equal(resumed[1]!.session, initial[1]!.session);
        await assert.rejects(invoke(b, cwdA, "Repeat marker", initial[0]!.session));
        await assert.rejects(invoke(a, cwdB, "Repeat marker", initial[0]!.session));
        await assert.rejects(invoke(a, cwdA, "Repeat marker", randomUUID()));
        const authMetadataFile = path.join(directory, "owned-auth-metadata.json");
        process.env.CHEF_FIXTURE_AUTH_FILE = authMetadataFile;
        await runPromise(
          attempt(async () => {
            for (const [subscriptionType, expected] of [
              ["team", "team"],
              [42, null],
              [{ unexpected: "plan" }, null],
            ] as const) {
              await writeFile(
                authMetadataFile,
                JSON.stringify({
                  loggedIn: true,
                  authMethod: "claude.ai",
                  email: "metadata@example.invalid",
                  subscriptionType,
                }),
              );

              const status = await accounts.status(a);
              assert.equal(
                status.authentication,
                "ready",
                "invalid optional plan must not invalidate auth",
              );

              assert.equal(status.authKind, "subscription");
              assert.equal(status.identity, "metadata@example.invalid");
              assert.equal(status.subscriptionType, expected);
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                delete process.env.CHEF_FIXTURE_AUTH_FILE;
              }),
            ),
          ),
        );

        const beforeDisable = await accounts.status(a);
        const nativeGate = path.join(directory, "disabled-resolve-preflight");
        process.env.CHEF_FIXTURE_CLAUDE_VERSION_GATE = nativeGate;
        await writeFile(`${nativeGate}.armed`, "");
        await runPromise(
          attempt(async () => {
            await accounts.setEnabled(a, false);
            await assert.rejects(accounts.resolve(a), /disabled/i);
            await assert.rejects(stat(`${nativeGate}.waiting`), { code: "ENOENT" });
          }).pipe(
            Effect.ensuring(
              attempt(async () => {
                await writeFile(`${nativeGate}.released`, "");
                delete process.env.CHEF_FIXTURE_CLAUDE_VERSION_GATE;
              }).pipe(Effect.orDie),
            ),
          ),
        );

        assert.deepEqual(await accounts.status(a), beforeDisable);
        assert.equal((await signIn(accounts, a)).status, "completed");
        assert.deepEqual(await accounts.status(a), beforeDisable);
        await accounts.setEnabled(a, true);
        assert.match(
          (await invoke(a, cwdA, "Repeat marker", initial[0]!.session)).text,
          new RegExp(markerA),
        );

        const projectId = await database.createProject("Subscription guard", []);
        const conversations = new ConversationManager(database, dataDirectory, accounts, {
          publish: () => undefined,
          snapshotChanged: async () => undefined,
          reportError: (cause) => {
            throw cause;
          },
        });

        const nativeA = await accounts.resolve(a);
        await execute(nativeA.executable, ["--fixture-provider", "bedrock"], {
          env: nativeA.environment,
        });

        const cloudStatus = await accounts.status(a);
        assert.equal(cloudStatus.authentication, "ready");
        assert.equal(cloudStatus.authKind, "other");
        assert.equal(cloudStatus.identity, null);
        const beforeCloud = await database.snapshot();
        await assert.rejects(
          conversations.start({
            type: "start-conversation",
            projectId,
            agentAccountId: a,
            model: null,
            mode: "checkout",
            prompt: "Must not reserve a cloud Run",
            context: { repositoryIds: [], files: [], skill: null, attachmentIds: [] },
          }),
        );

        assert.deepEqual((await database.snapshot()).threads, beforeCloud.threads);
        await execute(nativeA.executable, ["--fixture-provider", "firstParty"], {
          env: nativeA.environment,
        });

        assert.equal((await accounts.status(a)).authKind, "subscription");
        await execute(nativeA.executable, ["--fixture-connect-api"], { env: nativeA.environment });
        assert.equal((await accounts.status(a)).authKind, "api-key");
        assert.equal((await accounts.status(b)).authKind, "subscription");
        const before = await database.snapshot();
        await assert.rejects(
          conversations.start({
            type: "start-conversation",
            projectId,
            agentAccountId: a,
            model: null,
            mode: "checkout",
            prompt: "Must not reserve a Run",
            context: { repositoryIds: [], files: [], skill: null, attachmentIds: [] },
          }),
        );

        assert.deepEqual((await database.snapshot()).threads, before.threads);
        assert.equal((await signIn(accounts, a)).status, "completed");

        const originalProfile = aAccount.configDirectory!;
        const parkedProfile = `${originalProfile}-parked`;
        await rename(originalProfile, parkedProfile);
        assert.equal((await accounts.status(a)).available, false);
        await assert.rejects(accounts.resolve(a));
        await assert.rejects(stat(originalProfile));
        await symlink(bAccount.configDirectory!, originalProfile, "dir");
        assert.equal((await accounts.status(a)).available, false);
        await assert.rejects(accounts.resolve(a));
        assert.match(
          (await invoke(b, cwdB, "Repeat marker", initial[1]!.session)).text,
          new RegExp(markerB),
        );

        await rm(originalProfile);
        await rename(parkedProfile, originalProfile);
        assert.match(
          (await invoke(a, cwdA, "Repeat marker", initial[0]!.session)).text,
          new RegExp(markerA),
        );

        const anthropicDirectory = path.join(originalProfile, "anthropic");
        const parkedAnthropic = `${anthropicDirectory}-parked`;
        await rename(anthropicDirectory, parkedAnthropic);
        await symlink(inheritedAnthropic, anthropicDirectory, "dir");
        assert.equal((await accounts.status(a)).available, false);
        await assert.rejects(accounts.resolve(a));
        await rm(anthropicDirectory);
        await rename(parkedAnthropic, anthropicDirectory);
        assert.match(
          (await invoke(a, cwdA, "Repeat marker", initial[0]!.session)).text,
          new RegExp(markerA),
        );

        assert.equal(
          await readFile(path.join(inheritedAnthropic, "fixture-federation.json"), "utf8"),
          JSON.stringify(activeFederationProfile),
        );

        console.log(
          "Native profile isolation, browser sign-in, concurrent sessions, reopen, mismatch and pre-Run guards passed.",
        );
      }),
    () =>
      Effect.promise(async () => {
        if (database) await database.close();
        for (const key of Object.keys(process.env))
          if (!Object.hasOwn(originalEnvironment, key)) delete process.env[key];

        Object.assign(process.env, originalEnvironment);
        await rm(directory, { recursive: true, force: true });
        await rm(deniedSourceDirectory, { recursive: true, force: true });
      }),
  ),
);
