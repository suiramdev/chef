import {
  agentInstall,
  outdated,
  skillEntries,
  skillsInstall,
} from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import {
  AgentDetailsView,
  AgentSkillRow,
  AgentSkills,
  InstallAgentButton,
  InstalledAgentActions,
} from "./AgentDetailsView";
import { AgentMenu, AgentUpdate } from "./AgentsSection";
import { InstallAgentDialog } from "./InstallAgentDialog";
import { MissingEntry } from "./MissingEntry";

export function MarketplaceAgentDetails({ slug }: { slug: string }) {
  return (
    <MissingEntry section="agents">
      {(catalog) => {
        const agent = catalog.agents.find((item) => item.slug === slug);

        return agent && <Details key={slug} catalog={catalog} agent={agent} />;
      }}
    </MissingEntry>
  );
}

function Details({ catalog, agent }: { catalog: MarketplaceCatalog; agent: MarketplaceAgent }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const [installing, setInstalling] = useState(false);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey("agent", agent.slug)));
  const install = agentInstall(catalog, agent.slug);
  const bot =
    view.status === "ready"
      ? view.snapshot.bots.find((item) => item.id === install?.botId)
      : undefined;

  const required = skillEntries(catalog).filter((entry) => agent.requires.includes(entry.slug));
  const category = catalog.categories.find((item) => item.slug === agent.category);

  return (
    <AgentDetailsView
      avatar={bot?.avatar ?? agent.avatar}
      installing={busy}
      name={bot?.name ?? agent.name}
      edited={install !== undefined && install.edited.length > 0}
      title={bot?.title ?? agent.title}
      category={category?.label ?? agent.category}
      installedVersion={install?.version}
      version={agent.version}
      author={agent.author}
      license={agent.license}
      description={agent.description}
      ownInstructions={install?.edited.includes("instructions") ?? false}
      instructions={bot?.instructions ?? agent.instructions}
      notice={outdated(agent, install) && <AgentUpdate catalog={catalog} agent={agent} />}
      actions={
        bot ? (
          <InstalledAgentActions agentId={bot.id}>
            <AgentMenu
              bot={bot}
              install={install}
              catalog={catalog}
              onRemoved={() => void navigate({ to: "/marketplace/agents" })}
            />
          </InstalledAgentActions>
        ) : (
          <InstallAgentButton installing={busy} onInstall={() => setInstalling(true)} />
        )
      }
    >
      {required.length > 0 && (
        <AgentSkills installed={install !== undefined}>
          {required.map((entry) => (
            <AgentSkillRow
              key={entry.slug}
              slug={entry.slug}
              kind={entry.kind}
              category={entry.category}
              summary={entry.summary}
              installed={skillsInstall(catalog, entry.slug) !== undefined}
            />
          ))}
        </AgentSkills>
      )}
      {installing && (
        <InstallAgentDialog agent={agent} catalog={catalog} onClose={() => setInstalling(false)} />
      )}
    </AgentDetailsView>
  );
}
