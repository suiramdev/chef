import type { ProviderAccountDatabase } from "../src/engines/pi/provider-accounts";

export const noProviderAccounts: ProviderAccountDatabase = {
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
