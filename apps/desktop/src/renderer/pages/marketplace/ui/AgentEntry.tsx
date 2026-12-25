import { agentInstall, outdated } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { InstallAgentDialog } from "./InstallAgentDialog";
import { EntryAction, EntryAvatar, EntryRow } from "./MarketplaceLayout";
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
    <EntryRow
      media={<EntryAvatar avatar={agent.avatar} installing={busy} />}
      name={agent.name}
      description={agent.summary}
      link={(children, className) => (
        <Link to="/marketplace/agents/$slug" params={{ slug: agent.slug }} className={className}>
          {children}
        </Link>
      )}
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
    </EntryRow>
  );
}
