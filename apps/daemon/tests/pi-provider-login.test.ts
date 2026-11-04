/// <reference types="bun-types" />

import { beforeAll, describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProvider,
  AgentAccountProviders,
  AgentAccountStatus,
} from "@chef/domain";
import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/errors";

const Refusal = Schema.NullOr(
  Schema.Struct({
    policy: Schema.Boolean,
    account: Schema.Boolean,
    code: Schema.NullOr(Schema.String),
    message: Schema.String,
  }),
);

const Ambient = Schema.Struct({
  listed: Schema.Boolean,
  configured: Schema.NullOr(Schema.Boolean),
  source: Schema.NullOr(Schema.String),
  apiKey: Schema.NullOr(Schema.String),
  available: Schema.Number,
});

const Proof = Schema.Struct({
  agentAccountId: Schema.String,
  providersBefore: AgentAccountProviders,
  cancel: Schema.Struct({
    start: AgentAccountLogin,
    reply: AgentAccountLogin,
    loginSawAbort: Schema.Boolean,
    published: Schema.Array(AgentAccountLogin),
    staleAnswer: Refusal,
    stored: Schema.Array(Schema.Unknown),
  }),
  oauth: Schema.Struct({
    start: AgentAccountLogin,
    selectReply: AgentAccountLogin,
    staleSelect: Refusal,
    published: Schema.Array(AgentAccountLogin),
    providers: AgentAccountProviders,
    credential: Schema.Struct({
      type: Schema.NullOr(Schema.String),
      sealedExposesToken: Schema.NullOr(Schema.Boolean),
      databaseExposesToken: Schema.Boolean,
      databaseHasProvider: Schema.Boolean,
    }),
    apiKey: Schema.NullOr(Schema.String),
    statusBefore: AgentAccountStatus,
    statusSignedIn: AgentAccountStatus,
    signedOut: AgentAccountProviders,
    storedAfterSignOut: Schema.Boolean,
    statusSignedOut: AgentAccountStatus,
  }),
  anthropic: Schema.Struct({
    subscription: Refusal,
    publishedOnRefusal: Schema.Number,
    prompt: AgentAccountLoginPrompt,
    keyResult: AgentAccountLogin,
    stored: Schema.Boolean,
    listed: AgentAccountProvider,
  }),
  ambient: Schema.Struct({
    oauthToken: Ambient,
    unprefixedOauthToken: Ambient,
    subscriptionInApiKey: Ambient,
    apiKey: Ambient,
  }),
  concurrent: Schema.Struct({
    first: AgentAccountLogin,
    second: AgentAccountLogin,
    prompt: Schema.String,
    pantrySettled: AgentAccountLogin,
    cancelled: AgentAccountLogin,
  }),
  leak: Schema.Struct({
    gatewayPrompt: AgentAccountLoginPrompt,
    gatewayResult: AgentAccountLogin,
    gateway: AgentAccountProvider,
    usesEnteredKey: Schema.Boolean,
    databaseExposesSecret: Schema.Boolean,
    echoPrompt: AgentAccountLoginPrompt,
    echoResult: AgentAccountLogin,
    echoStored: Schema.Boolean,
  }),
  published: Schema.Array(AgentAccountLogin),
});

const claudeSubscriptionMessage =
  "Chef doesn't use Claude subscriptions. Pi can use Anthropic only with an API key.";

const secret = `sk-pantry-${randomUUID()}`;
const echoedSecret = `sk-larder-${randomUUID()}`;

let proof: typeof Proof.Type;
let logs: string;

beforeAll(async () => {
  const execute = promisify(execFile);

  await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-provider-login-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "pi-provider-login.mjs");
          // SAFETY: the Pi SDK stays external; bundled, it can't find its own package data.
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/pi-provider-login.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@napi-rs/keyring",
            "--external",
            "@earendil-works/pi-coding-agent",
            "--external",
            "@earendil-works/pi-ai",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          // SAFETY: only PATH and a temp HOME reach the fixture, so no provider key or Pi config from the developer's machine configures a provider.
          const { stdout, stderr } = await execute("node", [outfile, secret, echoedSecret], {
            env: { PATH: process.env.PATH ?? "", HOME: directory },
            timeout: 60_000,
            maxBuffer: 4 * 1024 * 1024,
          });

          const lines = stdout.trim().split("\n");

          proof = Schema.decodeUnknownSync(Schema.fromJsonString(Proof))(lines.at(-1) ?? "");
          logs = [...lines.slice(0, -1), stderr].join("\n");
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}, 90_000);

const provider = (providers: typeof AgentAccountProviders.Type, id: string) =>
  providers.providers.find((item) => item.id === id);

describe("Pi provider sign-in in Chef", () => {
  test("an OAuth sign-in relays every Pi prompt and notice in order, then stores the credential sealed and readies the account", () => {
    const { oauth } = proof;
    const signIn = "https://auth.pantry.example/authorize?plan=device";
    const deviceCode = {
      userCode: "PANT-RY42",
      verificationUri: "https://auth.pantry.example/device",
    };

    const progress = "Waiting for Pantry to approve…";

    expect(provider(proof.providersBefore, "pantry")).toMatchObject({
      name: "Pantry AI",
      oauth: true,
      oauthLabel: "Sign in with Pantry",
      configured: false,
      signedIn: false,
    });

    expect(oauth.statusBefore.authentication).toBe("required");
    expect(oauth.start).toMatchObject({
      agentAccountId: proof.agentAccountId,
      status: "waiting",
      url: null,
      provider: { providerId: "pantry", providerName: "Pantry AI", method: "oauth" },
    });

    expect(oauth.published).toMatchObject([
      {
        status: "waiting",
        url: null,
        provider: {
          prompt: {
            id: expect.any(String),
            kind: "select",
            message: "Choose how to sign in to Pantry",
            placeholder: null,
            options: [
              { id: "browser", label: "Browser", description: "Opens Pantry in your browser" },
              { id: "device", label: "Device code", description: null },
            ],
          },
        },
      },
      { status: "waiting", url: null, provider: { prompt: null } },
      {
        status: "waiting",
        url: signIn,
        provider: { prompt: null, instructions: "Approve Chef in the browser.", deviceCode: null },
      },
      { status: "waiting", url: signIn, provider: { deviceCode, progress: null } },
      { status: "waiting", url: signIn, provider: { deviceCode, progress } },
      {
        status: "waiting",
        provider: {
          prompt: {
            kind: "manual_code",
            message: "Paste the code Pantry shows",
            options: [],
          },
          deviceCode,
          progress,
        },
      },
      { status: "waiting", provider: { prompt: null } },
      {
        status: "completed",
        url: null,
        message: null,
        provider: {
          providerId: "pantry",
          prompt: null,
          instructions: null,
          deviceCode: null,
          progress: null,
        },
      },
    ]);

    expect(oauth.selectReply.provider?.prompt).toBeNull();
    expect(oauth.staleSelect).toEqual({
      policy: false,
      account: true,
      code: null,
      message: "This sign-in step has already moved on. Check the current step and try again.",
    });

    expect(oauth.apiKey).toBe("pantry-access-4242");
    expect(provider(oauth.providers, "pantry")).toMatchObject({
      configured: true,
      signedIn: true,
      authType: "oauth",
      source: "Signed in",
    });

    expect(oauth.credential).toEqual({
      type: "oauth",
      sealedExposesToken: false,
      databaseExposesToken: false,
      databaseHasProvider: true,
    });

    expect(oauth.statusSignedIn).toMatchObject({ authentication: "ready", authKind: "other" });
    expect(oauth.statusSignedIn.message).toContain("Pantry AI");
  });

  test("signing out of a provider deletes its credential, so the account needs a provider again", () => {
    const { oauth } = proof;

    expect(provider(oauth.signedOut, "pantry")).toMatchObject({
      configured: false,
      signedIn: false,
      authType: null,
      source: null,
    });

    expect(oauth.storedAfterSignOut).toBe(false);
    expect(oauth.statusSignedOut.authentication).toBe("required");
  });

  test("cancelling aborts the pending prompt inside the provider, ends cancelled, stores nothing and refuses the stale answer", () => {
    const { cancel } = proof;

    expect(cancel.start).toMatchObject({ status: "waiting", provider: { providerId: "pantry" } });
    expect(cancel.loginSawAbort).toBe(true);
    expect(cancel.reply).toMatchObject({ status: "cancelled", message: null });
    expect(cancel.published.map((login) => login.status)).toEqual(["waiting", "cancelled"]);
    expect(cancel.published.at(-1)).toMatchObject({
      status: "cancelled",
      url: null,
      message: null,
      provider: { providerId: "pantry", prompt: null },
    });

    expect(cancel.stored).toEqual([]);
    expect(cancel.staleAnswer).toMatchObject({ account: true, policy: false });
  });

  test("Anthropic is API-key only: OAuth start is refused and a Claude subscription token entered as a key fails unstored", () => {
    const { anthropic } = proof;

    expect(anthropic.subscription).toEqual({
      policy: true,
      account: false,
      code: "provider-not-allowed",
      message: claudeSubscriptionMessage,
    });

    expect(anthropic.publishedOnRefusal).toBe(0);
    expect(anthropic.listed).toMatchObject({
      oauth: false,
      oauthLabel: null,
      apiKey: true,
      configured: false,
      note: claudeSubscriptionMessage,
    });

    expect(anthropic.prompt.kind).toBe("secret");
    expect(anthropic.keyResult).toMatchObject({
      status: "failed",
      message: claudeSubscriptionMessage,
      provider: { providerId: "anthropic", method: "api_key" },
    });

    expect(anthropic.stored).toBe(false);
  });

  test.each([
    ["ANTHROPIC_OAUTH_TOKEN", "oauthToken"],
    ["ANTHROPIC_OAUTH_TOKEN without the sk-ant-oat prefix", "unprefixedOauthToken"],
    ["ANTHROPIC_API_KEY holding a subscription token", "subscriptionInApiKey"],
  ] as const)("an ambient Claude subscription in %s never configures Anthropic", (_, scenario) => {
    expect(proof.ambient[scenario]).toEqual({
      listed: true,
      configured: false,
      source: null,
      apiKey: null,
      available: 0,
    });
  });

  test("a real ANTHROPIC_API_KEY in the environment configures Anthropic", () => {
    expect(proof.ambient.apiKey).toMatchObject({
      listed: true,
      configured: true,
      source: "From ANTHROPIC_API_KEY",
      apiKey: "sk-ant-api03-test",
    });

    expect(proof.ambient.apiKey.available).toBeGreaterThan(0);
  });

  test("a start for another provider made while one is starting gets its own sign-in, which replaces the first", () => {
    const { concurrent } = proof;

    expect(concurrent.first).toMatchObject({
      status: "waiting",
      provider: { providerId: "pantry", method: "oauth" },
    });

    expect(concurrent.second).toMatchObject({
      status: "waiting",
      provider: { providerId: "pantry-gateway", method: "api_key" },
    });

    expect(concurrent.prompt).toBe("Enter API key");
    expect(concurrent.pantrySettled).toMatchObject({
      status: "cancelled",
      provider: { providerId: "pantry" },
    });

    expect(concurrent.cancelled).toMatchObject({
      status: "cancelled",
      provider: { providerId: "pantry-gateway" },
    });
  });

  test("an entered API key never reaches published logins, logs or the database in the clear, even when the provider echoes it", () => {
    const { leak } = proof;
    const published = JSON.stringify(proof.published);

    expect(leak.gatewayPrompt).toMatchObject({ kind: "secret", message: "Enter API key" });
    expect(leak.gatewayResult.status).toBe("completed");
    expect(leak.gateway).toMatchObject({
      configured: true,
      signedIn: true,
      authType: "api_key",
      source: "API key saved in Chef",
    });

    expect(leak.usesEnteredKey).toBe(true);
    expect(leak.databaseExposesSecret).toBe(false);

    expect(leak.echoPrompt.kind).toBe("secret");
    expect(leak.echoResult).toMatchObject({
      status: "failed",
      message: "Sign-in to Larder didn't complete. Try again.",
    });

    expect(leak.echoStored).toBe(false);

    expect(logs).toContain("pi_credential_saved");
    expect(logs).toContain("pantry-gateway");

    for (const value of [secret, echoedSecret, "sk-ant-oat01-chef-subscription-token"]) {
      expect(published).not.toContain(value);
      expect(logs).not.toContain(value);
    }
  });
});
