import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultModelFallbacks, type ModelFallbacks } from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  type AssistantMessage,
  type FauxResponseFactory,
  type Provider,
} from "@earendil-works/pi-ai";
import SQLite from "better-sqlite3";

import type { ProviderLoginRequest } from "../../src/agents/account-logins";
import { piProviders } from "../../src/engines/pi/providers";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { SecretStore } from "../../src/shared/secrets";

const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-provider-accounts-")));

for (const key of Object.keys(process.env))
  if (/^(ANTHROPIC_|OPENAI_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
    delete process.env[key];

process.env.HOME = directory;

const dataDirectory = path.join(directory, "data");

await mkdir(dataDirectory, { mode: 0o700 });

const filename = path.join(dataDirectory, "chef.sqlite");

const calls: string[] = [];
const spent = new Map<string, string>();
const plan = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const billed = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 };

let cellarHeaders: Record<string, string> = {};

const cellar = (): Provider => {
  const { auth: _, ...provider } = fake("cellar", plan);

  return {
    ...provider,
    name: "Cellar",
    auth: { apiKey: { name: "key", resolve: async () => ({ auth: { apiKey: "cellar" } }) } },
    streamSimple: (model, context, options) =>
      provider.streamSimple(model, context, {
        ...options,
        onResponse: async (response, target) =>
          options?.onResponse?.({ ...response, headers: cellarHeaders }, target),
      }),
  };
};

const fake = (id: string, cost: typeof plan): Provider => {
  const faux = fauxProvider({ provider: id, models: [{ id: "m", name: `${id} model`, cost }] });

  faux.setResponses(
    Array.from({ length: 60 }, () => (...[, options]: Parameters<FauxResponseFactory>) => {
      const key = options?.apiKey ?? "none";
      const refusal = spent.get(key);

      calls.push(key);

      return refusal
        ? fauxAssistantMessage([], { stopReason: "error", errorMessage: refusal })
        : fauxAssistantMessage(`answered by ${key}`);
    }),
  );

  return {
    ...faux.provider,
    name: id === "pantry" ? "Pantry" : "Larder",
    auth: {
      apiKey: {
        name: "key",
        login: async (interaction) => ({
          type: "api_key",
          key: await interaction.prompt({ type: "secret", message: "Key" }),
        }),
        resolve: async ({ credential }) =>
          credential?.key ? { auth: { apiKey: credential.key } } : undefined,
      },
    },
  };
};

const runtimeFor = (database: Database) =>
  new PiRuntime({
    dataDirectory,
    database,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: () => database.hasSealedSecrets(),
    }),
    nativeProviders: [fake("pantry", plan), fake("larder", billed), cellar()],
  });

try {
  let database = await openDatabase(filename);
  const agentAccountId = (await database.snapshot()).agentAccounts[0]!.id;
  let pi = runtimeFor(database);

  await pi.credentials(agentAccountId).modify("pantry", async () => ({
    type: "api_key",
    key: "pantry-key-number-one",
  }));

  const [migrating] = await database.providerAccounts(agentAccountId);

  assert.equal(migrating?.hint, "-one");
  await database.close();

  const legacy = await new SecretStore({
    directory: dataDirectory,
    backend: "file",
    hasSealedSecrets: async () => true,
  }).seal(
    JSON.stringify({ type: "api_key", key: "legacy-key-number-one" }),
    `pi-credential:${agentAccountId}:pantry`,
  );

  const raw = new SQLite(filename);
  raw.exec(`DROP TABLE pi_credentials;
    CREATE TABLE pi_credentials (
      agent_account_id TEXT NOT NULL REFERENCES agent_accounts(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
      sealed TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (agent_account_id, provider_id)
    );
    ALTER TABLE agent_account_settings DROP COLUMN fallbacks;
    PRAGMA user_version = 28;`);

  raw
    .prepare("INSERT INTO pi_credentials VALUES (?, 'pantry', 'api_key', ?, '2026-01-01')")
    .run(agentAccountId, legacy);

  raw.close();

  database = await openDatabase(filename);
  pi = runtimeFor(database);

  assert.deepEqual(await pi.credentials(agentAccountId).read("pantry"), {
    type: "api_key",
    key: "legacy-key-number-one",
  });

  const { AgentAccountManager } = await import("../../src/agents/accounts");
  const { AgentAccountLogins } = await import("../../src/agents/account-logins");
  const manager = new AgentAccountManager(database, dataDirectory, pi);
  const settled: Array<() => void> = [];
  const logins: InstanceType<typeof AgentAccountLogins> = new AgentAccountLogins(
    manager,
    (login) => {
      const prompt = login.provider?.prompt;

      if (prompt) queueMicrotask(() => logins.answer(agentAccountId, prompt.id, answer));
      if (login.status !== "waiting") for (const done of settled.splice(0)) done();
    },
  );

  let answer = "";

  const add = async (
    providerId: string,
    key: string,
    account: NonNullable<ProviderLoginRequest["account"]>,
  ) => {
    answer = key;
    const done = new Promise<void>((resolve) => settled.push(resolve));

    await logins.start(agentAccountId, { providerId, method: "api_key", account });
    await done;
  };

  const accountsOf = async (providerId: string) =>
    (await manager.providers(agentAccountId)).providers.find(({ id }) => id === providerId)!
      .accounts!;

  await add("pantry", "pantry-key-number-two", { type: "new", name: "Work" });
  await add("larder", "larder-key-number-one", { type: "new", name: "Company key" });

  assert.deepEqual(
    (await accountsOf("pantry")).map(({ name, hint, state }) => ({ name, hint, state })),
    [
      { name: "Account 1", hint: null, state: "ready" },
      { name: "Work", hint: "-two", state: "ready" },
    ],
  );

  const account = pi.account(agentAccountId);
  const runtime = await account.models();
  const model = runtime.getModel("pantry", "m")!;
  const fallbacks = (change: Partial<ModelFallbacks>) =>
    manager.setFallbacks(agentAccountId, { ...defaultModelFallbacks, ...change });

  const notices: string[] = [];
  const questions: string[] = [];
  let spend = false;

  const attach = (sessionId: string) =>
    account.attachRun(sessionId, {
      notify: (text) => notices.push(text),
      ask: async (question, options) => {
        questions.push(question);

        return spend ? options[0] : options[1];
      },
    });

  const ask = async (sessionId?: string, signal?: AbortSignal) => {
    calls.length = 0;
    const message: AssistantMessage = await runtime
      .streamSimple(
        model,
        { messages: [{ role: "user", content: "hi", timestamp: 0 }] },
        { sessionId, signal },
      )
      .result();

    const [block] = message.content;

    return block?.type === "text" ? block.text : (message.errorMessage ?? message.stopReason);
  };

  assert.equal(await ask(), "answered by legacy-key-number-one");

  spent.set("legacy-key-number-one", "429 You have hit your usage limit. Try again in 90 min.");
  let detach = attach("s1");

  assert.equal(await ask("s1"), "answered by pantry-key-number-two");
  assert.deepEqual(calls, ["legacy-key-number-one", "pantry-key-number-two"]);
  assert.match(notices[0]!, /^Account 1 \(Pantry\) is used up until .* continues with Work/);
  assert.equal(await ask("s1"), "answered by pantry-key-number-two");
  assert.deepEqual(calls, ["pantry-key-number-two"], "A used-up account isn't tried again.");
  assert.equal(notices.length, 1, "A switch is announced once.");
  assert.deepEqual(
    (await accountsOf("pantry")).map(({ state }) => state),
    ["used-up", "ready"],
  );

  spent.set("pantry-key-number-two", "usage limit reached. Try again in 100 min");
  await fallbacks({ models: [{ model: "larder/m", effort: null }] });
  assert.match(await ask(), /used up/, "Without a user to ask, Chef never spends.");
  assert.equal(calls.includes("larder-key-number-one"), false);

  detach();
  spend = true;
  detach = attach("s2");
  assert.equal(await ask("s2"), "answered by larder-key-number-one");
  assert.match(questions[0]!, /Company key \(Larder\) is billed per use/);
  assert.equal(await ask("s2"), "answered by larder-key-number-one");
  assert.equal(questions.length, 1, "One yes covers the conversation.");
  detach();

  spend = false;
  detach = attach("s3");
  notices.length = 0;
  const stop = new AbortController();
  const waiting = ask("s3", stop.signal);

  while (notices.length === 0) await new Promise((resolve) => setImmediate(resolve));

  assert.match(notices[0]!, /^Everything is used up\. Chef continues at .* Account 1/);
  const third = accountsOf("pantry").then(([, work]) => work!);
  spent.delete("pantry-key-number-two");
  await add("pantry", "pantry-key-number-two", { type: "existing", id: (await third).id });
  assert.equal(
    await waiting,
    "answered by pantry-key-number-two",
    "A waiting request resumes as soon as an account works again.",
  );

  spent.set("pantry-key-number-two", "usage limit reached. Try again in 100 min");
  notices.length = 0;
  const stopped = ask("s3", stop.signal);

  while (notices.length === 0) await new Promise((resolve) => setImmediate(resolve));

  stop.abort();
  assert.match(await stopped, /abort/i, "Stop ends the wait.");
  detach();

  await fallbacks({ billedLast: false, models: [{ model: "larder/m", effort: null }] });
  assert.equal(await ask(), "answered by larder-key-number-one");
  await fallbacks({ switchModels: false, models: [{ model: "larder/m", effort: null }] });
  assert.match(await ask(), /used up/);

  spent.clear();
  const [first, second] = await accountsOf("pantry");

  await add("pantry", "pantry-key-number-six", { type: "existing", id: first!.id });
  await manager.orderProviderAccounts(agentAccountId, "pantry", [second!.id, first!.id]);
  await add("pantry", "pantry-key-number-two", { type: "existing", id: second!.id });
  assert.equal(await ask(), "answered by pantry-key-number-two");
  await manager.updateProviderAccount(agentAccountId, second!.id, { paused: true, name: "Office" });
  assert.equal(await ask(), "answered by pantry-key-number-six");
  assert.deepEqual(
    (await accountsOf("pantry")).map(({ name, state }) => ({ name, state })),
    [
      { name: "Office", state: "paused" },
      { name: "Account 1", state: "ready" },
    ],
  );

  await assert.rejects(
    manager.orderProviderAccounts(agentAccountId, "pantry", [first!.id]),
    /have changed/,
  );

  spent.set("pantry-key-number-six", "500 internal server error");
  assert.equal(await ask(), "500 internal server error", "Other errors stay the provider's own.");
  spent.clear();

  await manager.signOutProvider(agentAccountId, "pantry", first!.id);
  await manager.updateProviderAccount(agentAccountId, second!.id, { paused: false });
  assert.equal(await ask(), "answered by pantry-key-number-two");

  spent.set("pantry-key-number-two", "usage limit reached. Try again in 8 h");
  detach = attach("s4");
  notices.length = 0;
  assert.match(await ask("s4"), /^Office \(Pantry\) reached its plan's limit\. Resets .*\d/);
  assert.match(notices[0]!, /^Office \(Pantry\) reached its plan's limit/);
  detach();

  const usageOf = async (providerId: string) =>
    (await piProviders(pi.account(agentAccountId))).find(({ id }) => id === providerId)?.usage;

  const askCellar = async () => {
    const message = await runtime
      .streamSimple(runtime.getModel("cellar", "m")!, {
        messages: [{ role: "user", content: "hi", timestamp: 0 }],
      })
      .result();

    return message.errorMessage ?? message.stopReason;
  };

  assert.equal(await usageOf("cellar"), null, "A provider that reports no limits has none.");
  const reset = Math.floor(Date.now() / 1000) + 3600;

  cellarHeaders = {
    "anthropic-ratelimit-unified-5h-status": "allowed_warning",
    "anthropic-ratelimit-unified-5h-reset": String(reset),
  };

  assert.equal(await askCellar(), "stop");
  cellarHeaders = {
    "anthropic-ratelimit-unified-7d-utilization": "1",
    "anthropic-ratelimit-unified-7d-status": "rejected",
    "anthropic-ratelimit-unified-7d-reset": String(reset + 90_000),
  };

  spent.set("cellar", "Claude AI usage limit reached");
  assert.match(await askCellar(), /^Cellar reached its weekly limit\. Resets /);

  await database.close();
  database = await openDatabase(filename);
  pi = runtimeFor(database);
  assert.deepEqual(
    (await usageOf("cellar"))?.windows,
    [
      { label: "5-hour", usedPercent: null, resetsAt: reset * 1000, status: "warning" },
      { label: "Weekly", usedPercent: 100, resetsAt: (reset + 90_000) * 1000, status: "reached" },
    ],
    "The last known limits survive a restart, one window at a time.",
  );

  await database.close();

  console.log(JSON.stringify({ accounts: "switch" }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
