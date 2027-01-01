import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { defaultModelFallbacks, type ModelFallbacks } from "@chef/domain";
import { Effect, Option, Stream } from "effect";

import type { ProviderLoginRequest } from "../../src/agents/account-logins";
import { cliAgent } from "../../src/engines/adapter/agents";
import { AdapterRuntime } from "../../src/engines/adapter/runtime";
import { openAdapterSession } from "../../src/engines/adapter/session";
import { quotaWindows } from "../../src/engines/adapter/usage";
import { SecretStore } from "../../src/shared/secrets";
import { isolate } from "../controlled-agent";
import { type AssistantMessage, assistantMessage, startFakeAgent } from "../fake-agent/model";

const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-provider-accounts-")));

await isolate(directory);

const dataDirectory = path.join(directory, "data");

await mkdir(dataDirectory, { mode: 0o700 });

const filename = path.join(dataDirectory, "chef.sqlite");
const calls: string[] = [];
const prompts: string[] = [];
const spent = new Map<string, AssistantMessage>();
const openCode = cliAgent("opencode")!;

const minutes = (count: number) => new Date(Date.now() + count * 60_000).toISOString();

const usedUp = (resetsAt?: string) =>
  assistantMessage([], {
    stopReason: "error",
    errorMessage: "You have hit your usage limit.",
    ...(resetsAt ? { resetsAt } : undefined),
  });

const environment = {
  ...process.env,
  ...(await startFakeAgent(
    path.join(directory, "agent"),
    [{ id: "m" }, { id: "spare" }],
    (context, options, _state, model) => {
      const key = options.apiKey ?? "the subscription";

      calls.push(`${model.id}:${key}`);
      prompts.push(JSON.stringify(context.messages));

      return spent.get(`${model.id}:${key}`) ?? spent.get(key) ?? assistantMessage(`by ${key}`);
    },
  )),
};

const runtimeFor = (database: Database) =>
  new AdapterRuntime({
    dataDirectory,
    database,
    environment: () => environment,
    secrets: new SecretStore({
      directory: dataDirectory,
      backend: "file",
      hasSealedSecrets: () => database.hasSealedSecrets(),
    }),
  });

const check = async () => {
  const database = await openDatabase(filename);
  const agentAccountId = (await database.snapshot()).agentAccounts[0]!.id;
  const runtime = runtimeFor(database);
  const account = runtime.account(agentAccountId);

  const { AgentAccountManager } = await import("../../src/agents/accounts");
  const { AgentAccountLogins } = await import("../../src/agents/account-logins");
  const manager = new AgentAccountManager(database, dataDirectory, runtime);
  const settled: Array<() => void> = [];
  let answers: string[] = [];

  const logins: InstanceType<typeof AgentAccountLogins> = new AgentAccountLogins(
    manager,
    (login) => {
      const prompt = login.provider?.prompt;

      if (prompt)
        queueMicrotask(() => logins.answer(agentAccountId, prompt.id, answers.shift() ?? ""));

      if (login.status !== "waiting") for (const done of settled.splice(0)) done();
    },
  );

  const add = async (key: string, chosen: NonNullable<ProviderLoginRequest["account"]>) => {
    answers = ["OPENROUTER_API_KEY", key];
    const done = new Promise<void>((resolve) => settled.push(resolve));

    await logins.start(agentAccountId, {
      providerId: "opencode",
      method: "api_key",
      account: chosen,
    });

    await done;
  };

  const accountsOf = async () =>
    (await manager.providers(agentAccountId)).providers.find(({ id }) => id === "opencode")!
      .accounts!;

  const states = async () =>
    (await accountsOf()).map(({ name, hint, state }) => ({ name, hint, state }));

  await add("pantry-key-number-one", { type: "new", name: "First" });
  await add("pantry-key-number-two", { type: "new", name: "Work" });
  assert.deepEqual(await states(), [
    { name: "First", hint: "-one", state: "ready" },
    { name: "Work", hint: "-two", state: "ready" },
  ]);

  await manager.models(agentAccountId, AbortSignal.timeout(20_000));

  const fallbacks = (change: Partial<ModelFallbacks>) =>
    manager.setFallbacks(agentAccountId, { ...defaultModelFallbacks, ...change });

  const notices: string[] = [];
  const questions: string[] = [];
  let spend = false;

  const ask = async (
    turns: ReadonlyArray<string> = ["hi"],
    signal = new AbortController().signal,
    tools?: ReadonlyArray<string>,
  ) => {
    calls.length = 0;

    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const session = yield* openAdapterSession({
            runtime: account,
            environment,
            workspace: { cwd: directory },
            options: { model: "opencode/m", effort: null },
            resume: Option.none(),
            ...(tools ? { tools } : undefined),
          });

          let said = "";

          signal.addEventListener("abort", () =>
            Effect.runFork(session.interrupt(new Error("Stopped."))),
          );

          for (const prompt of turns) {
            said = "";
            yield* session.startTurn({ prompt });
            yield* Stream.runForEach(session.events, (event) => {
              if (event.type === "message.delta") said += event.text;
              if (event.type === "notice") notices.push(event.text);

              if (event.type !== "approval.requested") return Effect.void;

              const [question] = event.request.questions ?? [];

              assert.ok(question, "Chef only asks before it spends.");
              questions.push(question.question);

              return session.respond(
                event.requestId,
                Effect.succeed({
                  decision: "allow" as const,
                  answers: { [question.question]: question.options[spend ? 0 : 1]!.label },
                }),
              );
            });
          }

          return said;
        }),
      ),
    ).catch((cause: unknown) => String(cause instanceof Error ? (cause.cause ?? cause) : cause));
  };

  assert.equal(await ask(), "by pantry-key-number-one");

  spent.set("pantry-key-number-one", usedUp(minutes(90)));
  assert.equal(await ask(["hi", "again"]), "by pantry-key-number-two");
  assert.deepEqual(
    calls,
    ["m:pantry-key-number-one", "m:pantry-key-number-two", "m:pantry-key-number-two"],
    "A used-up account isn't tried again.",
  );

  assert.match(notices[0]!, /^First \(OpenCode\) is used up until .* continues with Work/);
  assert.equal(notices.length, 1, "A switch is announced once.");
  assert.deepEqual(
    (await accountsOf()).map(({ state }) => state),
    ["used-up", "ready"],
  );

  spent.set(
    "m:pantry-key-number-two",
    assistantMessage([], {
      stopReason: "error",
      errorMessage: "500 internal server error",
    }),
  );

  assert.match(await ask(), /500 internal server error/, "Other errors stay the agent's own.");
  spent.delete("m:pantry-key-number-two");

  spent.set("pantry-key-number-two", usedUp(minutes(100)));
  notices.length = 0;
  const waiting = ask();

  while (notices.length < 1) await new Promise((resolve) => setImmediate(resolve));

  assert.match(notices[0]!, /^Everything is used up\. Chef continues at .* First/);
  const [first, second] = await accountsOf();
  spent.delete("pantry-key-number-two");
  await add("pantry-key-number-two", { type: "existing", id: second!.id });
  assert.equal(
    await waiting,
    "by pantry-key-number-two",
    "A waiting turn resumes as soon as an account works again.",
  );

  spent.set("pantry-key-number-two", usedUp(minutes(100)));
  notices.length = 0;
  const stop = new AbortController();
  const stopped = ask(["hi"], stop.signal);

  while (notices.length < 1) await new Promise((resolve) => setImmediate(resolve));

  stop.abort();
  assert.match(await stopped, /stopped/i, "Stop ends the wait.");
  assert.match(await ask(["hi"], undefined, []), /used up|limit/, "A background run never waits.");

  spent.clear();
  await add("pantry-key-number-six", { type: "existing", id: first!.id });
  await add("pantry-key-number-two", { type: "existing", id: second!.id });
  await manager.orderProviderAccounts(agentAccountId, "opencode", [second!.id, first!.id]);
  assert.equal(await ask(), "by pantry-key-number-two");
  await manager.updateProviderAccount(agentAccountId, second!.id, { paused: true, name: "Office" });
  assert.equal(await ask(), "by pantry-key-number-six");
  assert.deepEqual(
    (await accountsOf()).map(({ name, state }) => ({ name, state })),
    [
      { name: "Office", state: "paused" },
      { name: "First", state: "ready" },
    ],
  );

  await assert.rejects(
    manager.orderProviderAccounts(agentAccountId, "opencode", [first!.id]),
    /have changed/,
  );

  await manager.updateProviderAccount(agentAccountId, second!.id, { paused: false });
  const plan = await account.profiles.save(
    openCode,
    { name: "Plan" },
    { type: "oauth", directory: null },
  );

  const resets = quotaWindows([]);

  assert.deepEqual(resets, [], "An agent that reports no limits has none.");
  spent.set("the subscription", usedUp(minutes(90)));
  questions.length = 0;
  assert.match(await ask(), /used up/, "Saying no never spends.");
  assert.deepEqual(calls, ["m:the subscription"], "A plan goes before a billed key.");
  assert.match(questions[0]!, /Office \(OpenCode\) is billed per use/);

  spend = true;
  questions.length = 0;
  assert.equal(await ask(["hi", "again"]), "by pantry-key-number-two");
  assert.equal(questions.length, 1, "One yes covers the conversation.");
  spend = false;
  assert.match(await ask(["hi"], undefined, []), /used up|limit|spend/);

  await manager.signOutProvider(agentAccountId, "opencode", plan);
  await fallbacks({ models: [{ model: "opencode/spare", effort: null }] });
  spent.clear();
  spent.set("m:pantry-key-number-two", usedUp());
  spent.set("m:pantry-key-number-six", usedUp());
  await fallbacks({ switchModels: false, models: [{ model: "opencode/spare", effort: null }] });
  assert.match(await ask(["hi"], undefined, []), /used up|limit/);
  assert.ok(!calls.some((call) => call.startsWith("spare")), "Model fallbacks can be turned off.");

  await database.close();
  const reopened = await openDatabase(filename);

  assert.deepEqual(
    (await runtimeFor(reopened).account(agentAccountId).providerAccounts.all()).map(
      ({ name }) => name,
    ),
    ["Office", "First"],
    "Accounts survive a restart.",
  );

  await reopened.close();

  console.log(JSON.stringify({ accounts: "switch" }));
};

await check().finally(async () => {
  await rm(directory, { recursive: true, force: true });
});
