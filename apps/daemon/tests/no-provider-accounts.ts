import type { MigrationDatabase } from "../src/engines/adapter/migrate";
import type { ProviderAccountDatabase } from "../src/engines/adapter/provider-accounts";

export const noProviderAccounts: ProviderAccountDatabase & MigrationDatabase = {
  modelsInUse: async () => [],
  replaceModels: async () => undefined,
  agentAccountSettings: async (agentAccountId) => ({
    agentAccountId,
    models: [],
    defaultModel: null,
    defaultEffort: null,
    titleModel: null,
  }),
  providerAccounts: async () => [],
  providerSecret: async () => null,
  saveProviderSecret: async () => false,
  saveProviderAccountState: async () => undefined,
  providerUsage: async () => new Map(),
  saveProviderUsage: async () => undefined,
  deleteProviderAccount: async () => undefined,
};
