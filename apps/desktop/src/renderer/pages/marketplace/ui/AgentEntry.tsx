import { agentInstall, outdated } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";
import { useState } from "react";

import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { AgentEntryView } from "./AgentEntryView";
import { InstallAgentDialog } from "./InstallAgentDialog";
import { EntryAction } from "./MarketplaceLayout";
import { useAgentUpdate } from "./use-agent-update";

export function AgentEntry({
  catalog,
  agent,
}: {
  catalog: MarketplaceCatalog;
  agent: MarketplaceAgent;
}) {
  const [installing, setInstalling] = useState(false);
  const { update, dialog } = useAgentUpdate(catalog, agent);
  const install = agentInstall(catalog, agent.slug);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey("agent", agent.slug)));

  return (
    <AgentEntryView
      slug={agent.slug}
      avatar={agent.avatar}
      name={agent.name}
      summary={agent.summary}
      installing={busy}
    >
      <EntryAction
        name={agent.name}
        installed={install !== undefined}
        update={outdated(agent, install)}
        busy={busy}
        onInstall={() => setInstalling(true)}
        onUpdate={update}
      />
      {installing && (
        <InstallAgentDialog agent={agent} catalog={catalog} onClose={() => setInstalling(false)} />
      )}
      {dialog}
    </AgentEntryView>
  );
}
