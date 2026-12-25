import { agentInstall } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { useEntryUpdate } from "./UpdateEntryDialog";

export function useAgentUpdate(catalog: MarketplaceCatalog, agent: MarketplaceAgent) {
  const { view } = useDesktopState();
  const { start, dialog } = useEntryUpdate();
  const install = agentInstall(catalog, agent.slug);
  const bot =
    view.status === "ready"
      ? view.snapshot.bots.find((item) => item.id === install?.botId)
      : undefined;

  return {
    dialog,
    update() {
      if (!install || !bot) return;
      start({
        kind: "agent",
        slug: agent.slug,
        name: bot.name,
        version: agent.version,
        edited: install.edited,
        instructions: install.edited.includes("instructions")
          ? { yours: bot.instructions, latest: agent.instructions }
          : undefined,
      });
    },
  };
}
