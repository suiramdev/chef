import {
  type AgentInstall,
  editedText,
  isRetired,
  matches,
  outdated,
} from "@chef/client-runtime/marketplace-entries";
import { type Bot, botAvatar, type MarketplaceAgent, type MarketplaceCatalog } from "@chef/domain";
import { useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { addAgent } from "../../../widgets/agent-form";
import type { SectionSearch } from "../lib/search";
import { ready, useMarketplaceStore } from "../model/store";
import { AgentEntry } from "./AgentEntry";
import {
  AgentMenuView,
  AgentUpdateNoticeView,
  DesignerBannerView,
  InstalledAgentView,
  NewAgentButton,
} from "./AgentsSectionView";
import { CategorizedEntries } from "./CategoryFilter";
import { EntrySection, NothingInstalled, UpdateNotices } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";
import { RemoveAgentDialog } from "./RemoveAgentDialog";
import { useAgentUpdate } from "./use-agent-update";

export function MarketplaceAgents({ search }: { search: SectionSearch }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const agents = view.snapshot.bots.filter((bot) => bot.archivedAt === null);
  const designer = "dr-eggbot";

  return (
    <MarketplacePage
      section="agents"
      search={search}
      installedCount={agents.length}
      add={<NewAgentButton onAdd={addAgent} />}
      browse={(catalog) => (
        <>
          {!search.category && <DesignerBanner catalog={catalog} slug={designer} />}
          <CategorizedEntries
            section="agents"
            categories={catalog.categories}
            selected={search.category}
            entries={catalog.agents}
          >
            {(agent) => <AgentEntry key={agent.slug} catalog={catalog} agent={agent} />}
          </CategorizedEntries>
        </>
      )}
      installed={(query) => <InstalledAgents agents={agents} query={query} />}
    />
  );
}

function DesignerBanner({ catalog, slug }: { catalog: MarketplaceCatalog; slug: string }) {
  const agent = catalog.agents.find((item) => item.slug === slug);
  const install = catalog.installs.find((item) => item.kind === "agent" && item.slug === slug);

  if (!agent) return null;

  return (
    <DesignerBannerView
      slug={agent.slug}
      name={agent.name}
      avatar={agent.avatar}
      agentId={install?.kind === "agent" ? install.botId : undefined}
    />
  );
}

function AgentUpdateNotice({
  catalog,
  agent,
  install,
}: {
  catalog: MarketplaceCatalog;
  agent: MarketplaceAgent;
  install: AgentInstall;
}) {
  const { update, dialog } = useAgentUpdate(catalog, agent);

  return (
    <AgentUpdateNoticeView
      name={agent.name}
      version={agent.version}
      installedVersion={install.version}
      edited={install.edited.length > 0 ? editedText(install.edited) : undefined}
      onUpdate={update}
    >
      {dialog}
    </AgentUpdateNoticeView>
  );
}

export function AgentUpdate({
  catalog,
  agent,
}: {
  catalog: MarketplaceCatalog;
  agent: MarketplaceAgent;
}) {
  const install = catalog.installs.find(
    (item): item is AgentInstall => item.kind === "agent" && item.slug === agent.slug,
  );

  return install && outdated(agent, install) ? (
    <AgentUpdateNotice catalog={catalog} agent={agent} install={install} />
  ) : null;
}

function InstalledAgents({ agents, query }: { agents: ReadonlyArray<Bot>; query: string }) {
  const catalog = ready(useMarketplaceStore((state) => state.catalog));

  const rows = agents
    .filter((bot) => query === "" || matches(query, bot.name, bot.title, bot.description))
    .map((bot) => {
      const install = catalog?.installs.find(
        (item): item is AgentInstall => item.kind === "agent" && item.botId === bot.id,
      );

      return {
        bot,
        install,
        entry: catalog?.agents.find((agent) => agent.slug === install?.slug),
      };
    });

  if (rows.length === 0 && query) return <NothingFound query={query} />;

  const groups = [
    { title: "From the Marketplace", rows: rows.filter((row) => row.install) },
    { title: "Made by you", rows: rows.filter((row) => !row.install) },
  ];

  return (
    <>
      {catalog && !query && (
        <UpdateNotices>
          {catalog.agents.map((agent) => (
            <AgentUpdate key={agent.slug} catalog={catalog} agent={agent} />
          ))}
        </UpdateNotices>
      )}
      {agents.length === 0 && (
        <NothingInstalled>
          No agents yet. Install one from Browse, or make your own.
        </NothingInstalled>
      )}
      {groups.map(
        (group) =>
          group.rows.length > 0 && (
            <EntrySection key={group.title} title={group.title} layout="list">
              {group.rows.map(({ bot, install, entry }) => (
                <InstalledAgent
                  key={bot.id}
                  bot={bot}
                  install={install}
                  entry={entry}
                  catalog={catalog}
                />
              ))}
            </EntrySection>
          ),
      )}
    </>
  );
}

function InstalledAgent({
  bot,
  install,
  entry,
  catalog,
}: {
  bot: Bot;
  install: AgentInstall | undefined;
  entry: MarketplaceAgent | undefined;
  catalog: MarketplaceCatalog | undefined;
}) {
  return (
    <InstalledAgentView
      agentId={bot.id}
      slug={entry?.slug}
      avatar={botAvatar(bot)}
      name={bot.name}
      title={bot.title}
      version={install?.version}
      edited={install !== undefined && install.edited.length > 0}
      outdated={outdated(entry, install)}
      retired={install !== undefined && isRetired(catalog, entry)}
    >
      <AgentMenu bot={bot} install={install} catalog={catalog} />
    </InstalledAgentView>
  );
}

export function AgentMenu({
  bot,
  install,
  catalog,
  update,
  onRemoved,
}: {
  bot: Bot;
  install: AgentInstall | undefined;
  catalog: MarketplaceCatalog | undefined;
  update?: () => void;
  onRemoved?(): void;
}) {
  const [removing, setRemoving] = useState(false);

  return (
    <>
      <AgentMenuView
        agentId={bot.id}
        name={bot.name}
        onUpdate={update}
        onRemove={() => setRemoving(true)}
      />
      {install && catalog
        ? removing && (
            <RemoveAgentDialog
              bot={bot}
              install={install}
              catalog={catalog}
              onClose={() => setRemoving(false)}
              onRemoved={onRemoved}
            />
          )
        : removing && (
            <DeleteAgentDialog agent={bot} open onOpenChange={setRemoving} onDeleted={onRemoved} />
          )}
    </>
  );
}
