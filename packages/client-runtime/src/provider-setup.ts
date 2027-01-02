import type { AgentAccountProvider } from "@chef/domain";

type Setup = Pick<AgentAccountProvider, "installed" | "installUrl">;

export const isInstalled = ({ installed }: Setup) => installed !== false;

const suggested: ReadonlySet<string> = new Set([
  "claude",
  "codex",
  "copilot",
  "cursor",
  "opencode",
  "antigravity",
]);

export function suggestedFirst<Agent extends Setup & Pick<AgentAccountProvider, "id">>(
  agents: readonly Agent[],
): { readonly shown: readonly Agent[]; readonly more: readonly Agent[] } {
  const shown = agents.filter((agent) => isInstalled(agent) || suggested.has(agent.id));

  return {
    shown: shown.toSorted((left, right) => Number(isInstalled(right)) - Number(isInstalled(left))),
    more: agents.filter((agent) => !shown.includes(agent)),
  };
}

export const installUrl = (provider: Setup) =>
  isInstalled(provider) ? undefined : (provider.installUrl ?? undefined);
