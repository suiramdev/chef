import type { AgentAccountProvider } from "@chef/domain";

type Setup = Pick<AgentAccountProvider, "installed" | "installUrl">;

export const isInstalled = ({ installed }: Setup) => installed !== false;

export const installUrl = (provider: Setup) =>
  isInstalled(provider) ? undefined : (provider.installUrl ?? undefined);
