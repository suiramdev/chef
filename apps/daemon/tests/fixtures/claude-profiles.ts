import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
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
import { Effect, Schema } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { runAgent } from "../../src/agents";
import { ConversationManager } from "../../src/conversations";
import { attempt, runPromise } from "../../src/errors";

const execute = promisify(execFile);
const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-claude-profiles-")));
const deniedSourceDirectory = await mkdtemp(path.join(tmpdir(), "chef-denied-source-"));
const originalEnvironment = { ...process.env };
let database: Database | undefined;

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

        for (const id of [a, b]) {
          const command = (await accounts.status(id)).loginCommand!;
          await execute("/bin/sh", ["-c", command], { env: parent });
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
        const profileCommand = (await accounts.status(a)).loginCommand!;
        await execute("/bin/sh", ["-c", profileCommand], { env: { ...process.env } });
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

        await execute("/bin/sh", ["-c", (await accounts.status(a)).loginCommand!], {
          env: { ...process.env },
        });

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
          await execute("/bin/sh", ["-c", isolatedStatus.loginCommand!], {
            env: { ...process.env },
            timeout: 5000,
          });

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
          await execute("/bin/sh", ["-c", isolatedStatus.loginCommand!], {
            env: { ...process.env },
            timeout: 5000,
          });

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
        await execute("/bin/sh", ["-c", hostIsolatedStatus.loginCommand!], {
          env: { ...process.env },
          timeout: 5000,
        });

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
            prompt,
            cwd,
            directories: [],
            untrustedDirectories: [cwd],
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
            mode: "checkout",
            prompt: "Must not reserve a cloud Run",
            repositoryIds: [],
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
            mode: "checkout",
            prompt: "Must not reserve a Run",
            repositoryIds: [],
          }),
        );

        assert.deepEqual((await database.snapshot()).threads, before.threads);
        await execute("/bin/sh", ["-c", (await accounts.status(a)).loginCommand!], { env: parent });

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
          "Native profile isolation, copied login, concurrent sessions, reopen, mismatch and pre-Run guards passed.",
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
