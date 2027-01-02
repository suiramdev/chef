import type { Database } from "@chef/database";
import type { AgentModel } from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

import type { SecretStore } from "../../shared/secrets";
import { cliAgent, cliAgents } from "./agents";
import { splitModel } from "./catalog";
import type { ProfileStore } from "./profiles";
import type { ProviderAccounts } from "./provider-accounts";

const decodeKey = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ type: Schema.Literal("api_key"), key: Schema.String })),
);

const keyTargets: Readonly<
  Record<string, { readonly agent: string; readonly variable: string } | undefined>
> = {
  anthropic: { agent: "claude", variable: "ANTHROPIC_API_KEY" },
  openai: { agent: "codex", variable: "OPENAI_API_KEY" },
  openrouter: { agent: "opencode", variable: "OPENROUTER_API_KEY" },
  google: { agent: "opencode", variable: "GOOGLE_GENERATIVE_AI_API_KEY" },
  xai: { agent: "opencode", variable: "XAI_API_KEY" },
  deepseek: { agent: "opencode", variable: "DEEPSEEK_API_KEY" },
  mistral: { agent: "opencode", variable: "MISTRAL_API_KEY" },
  groq: { agent: "opencode", variable: "GROQ_API_KEY" },
  cerebras: { agent: "opencode", variable: "CEREBRAS_API_KEY" },
  moonshotai: { agent: "opencode", variable: "MOONSHOT_API_KEY" },
};

export type MigrationDatabase = Pick<
  Database,
  "modelsInUse" | "replaceModels" | "providerSecret" | "deleteProviderAccount"
>;

const earlierContext = (agentAccountId: string, providerId: string, accountId: string | null) =>
  accountId === null
    ? `pi-credential:${agentAccountId}:${providerId}`
    : `pi-credential:${agentAccountId}:${providerId}:${accountId}`;

export async function moveEarlierKeys(
  database: MigrationDatabase,
  secrets: SecretStore,
  accounts: ProviderAccounts,
  profiles: ProfileStore,
): Promise<void> {
  const { agentAccountId } = accounts;

  for (const account of await accounts.all()) {
    if (cliAgent(account.providerId)) continue;

    const target = keyTargets[account.providerId];
    const agent = target && cliAgent(target.agent);

    if (account.type === "api_key" && target && agent) {
      const row = await database.providerSecret(account.id);

      if (!row) continue;

      const stored = decodeKey(
        await secrets.open(
          row.sealed,
          earlierContext(
            agentAccountId,
            account.providerId,
            row.sealedFor === "provider" ? null : account.id,
          ),
        ),
      );

      if (Option.isSome(stored) && !/^[!$]/.test(stored.value.key))
        await profiles.save(
          agent,
          { name: account.name },
          { type: "api_key", key: stored.value.key, variable: target.variable },
        );
    }

    await database.deleteProviderAccount(agentAccountId, account.id);
    log.info({
      action: "earlier_sign_in_replaced",
      providerId: account.providerId,
      agent: account.type === "api_key" ? (target?.agent ?? null) : null,
    });
  }
}

const vendors: Readonly<Record<string, string>> = {
  anthropic: "claude",
  "claude-bridge": "claude",
  openai: "codex",
  "openai-codex": "codex",
  "antigravity-bridge": "antigravity",
};

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !/^\d{6,}$/.test(word));

export function replacementFor(
  model: string,
  available: ReadonlyArray<Pick<AgentModel, "id" | "name">>,
): string | null {
  const selection = splitModel(model);

  if (!selection) return null;

  const agent = vendors[selection.agent] ?? "opencode";
  const wanted = words(selection.value);

  const scored = available
    .filter(({ id }) => splitModel(id)?.agent === agent)
    .flatMap(({ id, name }) => {
      const value = splitModel(id)?.value ?? "";

      if (value === selection.value || value === model) return [{ id, score: 1000 }];

      const offered = new Set([...words(value), ...words(name)]);
      const family = wanted.find((word) => /^[a-z]{4,}$/.test(word) && word !== "claude");

      if (agent === "opencode" || (family !== undefined && !offered.has(family))) return [];

      const score = wanted.filter((word) => offered.has(word)).length;

      return agent === "codex" && !wanted.every((word) => offered.has(word))
        ? []
        : score > 0
          ? [{ id, score }]
          : [];
    })
    .toSorted((left, right) => right.score - left.score);

  return scored[0]?.id ?? null;
}

export async function moveEarlierModels(
  database: MigrationDatabase,
  available: ReadonlyArray<AgentModel>,
): Promise<void> {
  const known = new Set(cliAgents().map(({ id }) => id));
  const earlier = (await database.modelsInUse()).filter(
    (model) => !known.has(splitModel(model)?.agent ?? ""),
  );

  if (earlier.length === 0 || available.length === 0) return;

  const replacements = new Map(
    earlier.map((model) => [model, replacementFor(model, available)] as const),
  );

  await database.replaceModels(replacements);
  log.info({
    action: "earlier_models_replaced",
    models: [...replacements].map(([from, to]) => `${from} → ${to ?? "default"}`),
  });
}
