import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import type { AgentAccountLogin, AgentAccountLoginPrompt } from "@chef/domain";
import { envApiKeyAuth, fauxProvider, type Provider } from "@earendil-works/pi-ai";
import { Effect } from "effect";
import { initLogger } from "evlog";

import { AgentAccountLogins } from "../../src/agent-account-login";
import { AgentAccountError, AgentAccountManager } from "../../src/agent-accounts";
import { PiProviderPolicyError } from "../../src/engines/pi/PiProviderPolicy";
import { PiRuntime } from "../../src/engines/pi/PiRuntime";
import { attempt, runPromise } from "../../src/errors";
import { SecretStore } from "../../src/secrets";

const [secret = "", echoedSecret = ""] = process.argv.slice(2);

if (!secret || !echoedSecret) throw new Error("Pass the API key and the echoed key to enter.");

// SAFETY: the daemon's own logger setup, so the log lines a sign-in writes reach this process's output and are searched for secrets.
initLogger({ env: { service: "chef-daemon" } });

const fake = (id: string, name: string, auth: Provider["auth"]): Provider => ({
  ...fauxProvider({ provider: id, models: [{ id: `${id}-1` }] }).provider,
  name,
  auth,
});

let abortSeen = Promise.withResolvers<boolean>();

const pantry = fake("pantry", "Pantry AI", {
  apiKey: envApiKeyAuth("Pantry API key", ["PANTRY_API_KEY"]),
  oauth: {
    name: "Pantry account",
    loginLabel: "Sign in with Pantry",
    login: async (interaction) => {
      const plan = await interaction
        .prompt({
          type: "select",
          message: "Choose how to sign in to Pantry",
          options: [
            { id: "browser", label: "Browser", description: "Opens Pantry in your browser" },
            { id: "device", label: "Device code" },
          ],
        })
        .catch((cause: unknown) => {
          abortSeen.resolve(interaction.signal.aborted);

          throw cause;
        });

      interaction.notify({
        type: "auth_url",
        url: `https://auth.pantry.example/authorize?plan=${plan}`,
        instructions: "Approve Chef in the browser.",
      });

      interaction.notify({
        type: "device_code",
        userCode: "PANT-RY42",
        verificationUri: "https://auth.pantry.example/device",
      });

      interaction.notify({ type: "progress", message: "Waiting for Pantry to approve…" });
      const code = await interaction.prompt({
        type: "manual_code",
        message: "Paste the code Pantry shows",
      });

      return {
        type: "oauth",
        access: `pantry-access-${code}`,
        refresh: "pantry-refresh",
        expires: Date.now() + 60 * 60 * 1000,
      };
    },
    refresh: async (credential) => credential,
    toAuth: async (credential) => ({ apiKey: credential.access }),
  },
});

// SAFETY: models an upstream provider whose error message repeats the key it was given.
const larder = fake("larder", "Larder", {
  apiKey: {
    name: "Larder API key",
    login: async (interaction) => {
      const key = await interaction.prompt({ type: "secret", message: "Enter Larder API key" });

      throw new Error(`Larder rejected the key ${key}`);
    },
    resolve: async () => undefined,
  },
});

const refusal = (cause: unknown) => ({
  policy: cause instanceof PiProviderPolicyError,
  account: cause instanceof AgentAccountError,
  code: cause instanceof PiProviderPolicyError ? cause.code : null,
  message: cause instanceof Error ? cause.message : String(cause),
});

const refused = <A>(run: () => A) =>
  Effect.runSync(
    Effect.try({ try: run, catch: (cause) => cause }).pipe(
      Effect.match({ onSuccess: () => null, onFailure: refusal }),
    ),
  );

const databaseBytes = async (filename: string) =>
  Buffer.concat(
    await Promise.all(
      [filename, `${filename}-wal`].map((file) => readFile(file).catch(() => Buffer.alloc(0))),
    ),
  );

// SAFETY: also decodes each base64 part of the envelope, so a "seal" that only encodes the credential still counts as exposing it.
const exposes = (sealed: string, value: string) =>
  sealed.includes(value) ||
  sealed.split(":").some((part) => Buffer.from(part, "base64").toString("utf8").includes(value));

const ambientAnthropic = async (
  managerFor: () => AgentAccountManager,
  agentAccountId: string,
  environment: Readonly<Record<string, string>>,
) => {
  Object.assign(process.env, environment);
  const accounts = managerFor();
  const listed = (await accounts.providers(agentAccountId)).providers.find(
    (provider) => provider.id === "anthropic",
  );

  const pi = await accounts.piAccount(agentAccountId);
  const auth = await (await pi.models()).getAuth("anthropic");
  const available = (await pi.availableModels()).filter(
    (model) => model.provider === "anthropic",
  ).length;

  for (const name of Object.keys(environment)) delete process.env[name];

  return {
    listed: listed !== undefined,
    configured: listed?.configured ?? null,
    source: listed?.source ?? null,
    apiKey: auth?.auth.apiKey ?? null,
    available,
  };
};

const scenarios = async (database: Database, filename: string, dataDirectory: string) => {
  const managerFor = () =>
    new AgentAccountManager(
      database,
      dataDirectory,
      new PiRuntime({
        dataDirectory,
        database,
        secrets: new SecretStore({
          directory: dataDirectory,
          backend: "file",
          hasSealedSecrets: () => database.hasSealedSecrets(),
        }),
        nativeProviders: [pantry, larder],
      }),
    );

  const accounts = managerFor();
  const agentAccountId = (await database.snapshot()).agentAccounts.find(
    (account) => account.harnessId === "pi",
  )!.id;

  const published: AgentAccountLogin[] = [];
  const waiters = new Set<() => void>();
  const logins = new AgentAccountLogins(accounts, (login) => {
    published.push(login);

    for (const wake of waiters) wake();
  });

  const after = (mark: number, matches: (login: AgentAccountLogin) => boolean) => {
    const { promise, resolve } = Promise.withResolvers<AgentAccountLogin>();
    const check = () => {
      const found = published.slice(mark).find(matches);

      if (!found) return;
      waiters.delete(check);
      resolve(found);
    };

    waiters.add(check);
    check();

    return promise;
  };

  const promptAfter = async (mark: number, kind: AgentAccountLoginPrompt["kind"]) =>
    (await after(mark, (login) => login.provider?.prompt?.kind === kind)).provider!.prompt!;

  const settledAfter = (mark: number) => after(mark, (login) => login.status !== "waiting");

  const providersBefore = await accounts.providers(agentAccountId);
  const statusBefore = await accounts.status(agentAccountId);

  const cancelMark = published.length;
  const cancelStart = await logins.start(agentAccountId, { providerId: "pantry", method: "oauth" });
  const cancelPrompt = await promptAfter(cancelMark, "select");
  const cancelReply = await logins.cancel(agentAccountId);
  const cancel = {
    start: cancelStart,
    reply: cancelReply,
    loginSawAbort: await abortSeen.promise,
    published: published.slice(cancelMark),
    staleAnswer: refused(() => logins.answer(agentAccountId, cancelPrompt.id, "browser")),
    stored: [...(await database.piCredentialTypes(agentAccountId))],
  };

  abortSeen = Promise.withResolvers<boolean>();

  const oauthMark = published.length;
  const oauthStart = await logins.start(agentAccountId, { providerId: "pantry", method: "oauth" });
  const select = await promptAfter(oauthMark, "select");
  const selectReply = logins.answer(agentAccountId, select.id, " device ");
  const manualCode = await promptAfter(oauthMark, "manual_code");
  const staleSelect = refused(() => logins.answer(agentAccountId, select.id, "browser"));

  logins.answer(agentAccountId, manualCode.id, "  4242  ");
  await settledAfter(oauthMark);
  const oauthPublished = published.slice(oauthMark);
  const signedInProviders = await accounts.providers(agentAccountId);
  const row = await database.piCredential(agentAccountId, "pantry");
  const token = "pantry-access-4242";
  const raw = await databaseBytes(filename);
  const oauthAuth = await (
    await (await accounts.piAccount(agentAccountId)).models()
  ).getAuth("pantry");

  const statusSignedIn = await accounts.status(agentAccountId);
  const signedOut = await accounts.signOutProvider(agentAccountId, "pantry");
  const oauth = {
    start: oauthStart,
    selectReply,
    staleSelect,
    published: oauthPublished,
    providers: signedInProviders,
    credential: {
      type: row?.type ?? null,
      sealedExposesToken: row ? exposes(row.sealed, token) : null,
      databaseExposesToken: raw.includes(token),
      databaseHasProvider: raw.includes("pantry"),
    },
    apiKey: oauthAuth?.auth.apiKey ?? null,
    statusBefore,
    statusSignedIn,
    signedOut,
    storedAfterSignOut: (await database.piCredential(agentAccountId, "pantry")) !== null,
    statusSignedOut: await accounts.status(agentAccountId),
  };

  const refusalMark = published.length;
  const subscription = await logins
    .start(agentAccountId, { providerId: "anthropic", method: "oauth" })
    .then(() => null, refusal);

  const publishedOnRefusal = published.length - refusalMark;
  const keyMark = published.length;

  await logins.start(agentAccountId, { providerId: "anthropic", method: "api_key" });
  const anthropicPrompt = await promptAfter(keyMark, "secret");

  logins.answer(agentAccountId, anthropicPrompt.id, "sk-ant-oat01-chef-subscription-token");
  const anthropic = {
    subscription,
    publishedOnRefusal,
    prompt: anthropicPrompt,
    keyResult: await settledAfter(keyMark),
    stored: (await database.piCredential(agentAccountId, "anthropic")) !== null,
    listed: (await accounts.providers(agentAccountId)).providers.find(
      (provider) => provider.id === "anthropic",
    ),
  };

  const ambient = {
    oauthToken: await ambientAnthropic(managerFor, agentAccountId, {
      ANTHROPIC_OAUTH_TOKEN: "sk-ant-oat01-ambient-oauth-token",
    }),
    unprefixedOauthToken: await ambientAnthropic(managerFor, agentAccountId, {
      ANTHROPIC_OAUTH_TOKEN: "chef-ambient-oauth-token",
    }),
    subscriptionInApiKey: await ambientAnthropic(managerFor, agentAccountId, {
      ANTHROPIC_API_KEY: "sk-ant-oat01-ambient-in-api-key",
    }),
    apiKey: await ambientAnthropic(managerFor, agentAccountId, {
      ANTHROPIC_API_KEY: "sk-ant-api03-test",
    }),
  };

  const concurrentMark = published.length;
  const [pantryStart, gatewayStart] = await Promise.all([
    logins.start(agentAccountId, { providerId: "pantry", method: "oauth" }),
    logins.start(agentAccountId, { providerId: "pantry-gateway", method: "api_key" }),
  ]);

  const concurrentPrompt = await promptAfter(concurrentMark, "secret");
  const concurrent = {
    first: pantryStart,
    second: gatewayStart,
    prompt: concurrentPrompt.message,
    pantrySettled: await after(
      concurrentMark,
      (login) => login.provider?.providerId === "pantry" && login.status !== "waiting",
    ),
    cancelled: await logins.cancel(agentAccountId),
  };

  abortSeen = Promise.withResolvers<boolean>();

  const gatewayMark = published.length;

  await logins.start(agentAccountId, { providerId: "pantry-gateway", method: "api_key" });
  const gatewayPrompt = await promptAfter(gatewayMark, "secret");

  logins.answer(agentAccountId, gatewayPrompt.id, `  ${secret}  `);
  const gatewayResult = await settledAfter(gatewayMark);
  const gatewayAuth = await (
    await (await accounts.piAccount(agentAccountId)).models()
  ).getAuth("pantry-gateway");

  const echoMark = published.length;

  await logins.start(agentAccountId, { providerId: "larder", method: "api_key" });
  const echoPrompt = await promptAfter(echoMark, "secret");

  logins.answer(agentAccountId, echoPrompt.id, echoedSecret);
  const echoResult = await settledAfter(echoMark);

  await logins.close();
  const leak = {
    gatewayPrompt,
    gatewayResult,
    gateway: (await accounts.providers(agentAccountId)).providers.find(
      (provider) => provider.id === "pantry-gateway",
    ),
    usesEnteredKey: gatewayAuth?.auth.apiKey === secret,
    databaseExposesSecret: (await databaseBytes(filename)).includes(secret),
    echoPrompt,
    echoResult,
    echoStored: (await database.piCredential(agentAccountId, "larder")) !== null,
  };

  return {
    agentAccountId,
    providersBefore,
    cancel,
    oauth,
    anthropic,
    ambient,
    concurrent,
    leak,
    published,
  };
};

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-provider-login-")))),
    (directory) =>
      attempt(async () => {
        process.env.HOME = directory;

        const dataDirectory = path.join(directory, "data");
        const piDirectory = path.join(dataDirectory, "pi");

        await mkdir(piDirectory, { recursive: true, mode: 0o700 });
        // SAFETY: a models.json provider without an apiKey gets Pi's own API-key sign-in; its base URL is never called.
        await writeFile(
          path.join(piDirectory, "models.json"),
          JSON.stringify({
            providers: {
              "pantry-gateway": {
                name: "Pantry Gateway",
                baseUrl: "http://127.0.0.1:9/v1",
                api: "openai-completions",
                models: [{ id: "gateway-1" }],
              },
            },
          }),
        );

        const filename = path.join(dataDirectory, "chef.sqlite");
        const database = await openDatabase(filename);
        const proof = await runPromise(
          attempt(() => scenarios(database, filename, dataDirectory)).pipe(
            Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie)),
          ),
        );

        console.log(JSON.stringify(proof));
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
