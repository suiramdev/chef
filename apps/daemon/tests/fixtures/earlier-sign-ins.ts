import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { AgentModel } from "@chef/domain";
import Sqlite from "better-sqlite3";

import { cliAgent } from "../../src/engines/adapter/agents";
import { moveEarlierKeys, moveEarlierModels } from "../../src/engines/adapter/migrate";
import { ProfileStore } from "../../src/engines/adapter/profiles";
import { ProviderAccounts } from "../../src/engines/adapter/provider-accounts";
import { SecretStore } from "../../src/shared/secrets";
import { isolate } from "../controlled-agent";

const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-earlier-sign-ins-")));

await isolate(directory);

const dataDirectory = path.join(directory, "data");
const filename = path.join(dataDirectory, "chef.sqlite");

await mkdir(dataDirectory, { mode: 0o700 });

const database = await openDatabase(filename);

async function check(): Promise<void> {
  const agentAccountId = (await database.snapshot()).agentAccounts[0]?.id;

  assert.ok(agentAccountId);

  const secrets = new SecretStore({
    directory: dataDirectory,
    backend: "file",
    hasSealedSecrets: () => database.hasSealedSecrets(),
  });

  const accounts = new ProviderAccounts(database, agentAccountId);
  const profiles = new ProfileStore(
    database,
    secrets,
    accounts,
    path.join(dataDirectory, "profiles"),
  );

  const earlier = async (
    providerId: string,
    name: string,
    credential: { readonly type: "api_key" | "oauth"; readonly key?: string },
    sealedFor: "account" | "provider" = "account",
  ) => {
    const id = randomUUID();
    const context = `pi-credential:${agentAccountId}:${providerId}`;

    await database.saveProviderSecret({
      id,
      agentAccountId,
      providerId,
      name,
      type: credential.type,
      sealed: await secrets.seal(
        JSON.stringify(credential),
        sealedFor === "provider" ? context : `${context}:${id}`,
      ),
    });

    if (sealedFor === "account") return;

    const sqlite = new Sqlite(filename);

    sqlite.prepare("UPDATE provider_accounts SET sealed_for = 'provider' WHERE id = ?").run(id);
    sqlite.close();
  };

  await earlier("anthropic", "Work", { type: "api_key", key: "anthropic-key" });
  await earlier("anthropic", "Plan", { type: "oauth" });
  await earlier("openai", "OpenAI", { type: "api_key", key: "openai-key" }, "provider");
  await earlier("openai", "From a command", { type: "api_key", key: "!pass openai" });
  await earlier("openrouter", "Router", { type: "api_key", key: "openrouter-key" });
  await earlier("openai-codex", "ChatGPT", { type: "oauth" });
  await earlier("together", "Together", { type: "api_key", key: "together-key" });

  const moved = async () =>
    Object.fromEntries(
      await Promise.all(
        ["claude", "codex", "opencode", "antigravity"]
          .map((id) => cliAgent(id)!)
          .map(async (agent) => [
            agent.id,
            await Promise.all(
              (await accounts.of(agent.id)).map(async (account) => ({
                name: account.name,
                profile: await profiles.read(account),
              })),
            ),
          ]),
      ),
    );

  const expected = {
    claude: [
      {
        name: "Work",
        profile: { type: "api_key", key: "anthropic-key", variable: "ANTHROPIC_API_KEY" },
      },
    ],
    codex: [
      {
        name: "OpenAI",
        profile: { type: "api_key", key: "openai-key", variable: "OPENAI_API_KEY" },
      },
    ],
    opencode: [
      {
        name: "Router",
        profile: { type: "api_key", key: "openrouter-key", variable: "OPENROUTER_API_KEY" },
      },
    ],
    antigravity: [],
  };

  await moveEarlierKeys(database, secrets, accounts, profiles);
  assert.deepEqual(await moved(), expected);
  assert.equal((await accounts.all()).length, 3, "Nothing of the earlier providers is left.");

  await moveEarlierKeys(database, secrets, accounts, profiles);
  assert.deepEqual(await moved(), expected, "A second start moves nothing again.");

  const model = (id: string, name: string): AgentModel => ({
    id,
    name,
    description: "",
    reasoning: false,
    effortLevels: [],
  });

  await database.setAgentAccountDefault(agentAccountId, "anthropic/claude-opus-4-1", null, false);
  await database.setAgentAccountTitleModel(agentAccountId, "together/llama");
  await database.setAgentAccountExplorationModel(agentAccountId, "codex/gpt-5");

  const models = async () => {
    const { defaultModel, titleModel, explorationModel } =
      await database.agentAccountSettings(agentAccountId);

    return { defaultModel, titleModel, explorationModel };
  };

  const before = await models();

  await moveEarlierModels(database, []);
  assert.deepEqual(await models(), before, "Without an installed agent, choices wait.");

  await moveEarlierModels(database, [
    model("claude/sonnet", "Sonnet 4.5"),
    model("claude/opus", "Opus 4.1"),
  ]);

  assert.deepEqual(await models(), {
    defaultModel: "claude/opus",
    titleModel: null,
    explorationModel: "codex/gpt-5",
  });

  console.log(JSON.stringify({ signIns: "moved" }));
}

await check().finally(async () => {
  await database.close();
  await rm(directory, { recursive: true, force: true });
});
