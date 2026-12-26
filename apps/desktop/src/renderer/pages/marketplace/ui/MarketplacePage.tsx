import { connectorMatches, connectorServer } from "@chef/client-runtime/marketplace-connectors";
import {
  agentMatches,
  pluginMatches,
  skillEntries,
  skillMatches,
} from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceCatalog } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@chef/ui/components/input-group";
import { Tabs, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconSearch } from "@pixilui/icons/react/search";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { desktop, useDesktopState } from "../../../shared/api";
import type { SectionSearch } from "../lib/search";
import { hosted, ready, useMarketplaceStore } from "../model/store";
import { AgentEntry } from "./AgentEntry";
import { ConnectorEntry } from "./ConnectorEntry";
import { EntrySection, Loaded } from "./MarketplaceLayout";
import { PluginEntry } from "./PluginEntry";
import { SkillEntryRow } from "./SkillEntryRow";

export type Section = "agents" | "skills" | "connectors" | "plugins";

const sections: Record<Section, { title: string; description: string }> = {
  agents: {
    title: "Agents",
    description: "Teammates with one job each. Install one, then mention it with @ in a mission.",
  },
  skills: {
    title: "Skills",
    description:
      "Instructions your agents load when a task needs them. Call one with / in the composer.",
  },
  connectors: {
    title: "Connectors",
    description: "Connect the tools and services your agents work with. Each one is an MCP server.",
  },
  plugins: {
    title: "Plug-ins",
    description:
      "Changes to Chef’s interface, and tools, commands and model providers for every new conversation. They run with your permissions, so only add ones you trust.",
  },
};

export function useMarketplaceData() {
  const { view } = useDesktopState();
  const agents = view.status === "ready" ? view.snapshot.bots : [];

  const connectors = view.status === "ready" ? view.snapshot.connectorUpdates?.revision : undefined;

  const marketplace = view.status === "ready" ? view.snapshot.marketplaceRevision : undefined;

  const revision = agents
    .map((bot) => `${bot.id}:${bot.title}:${bot.description}:${bot.instructions}`)
    .join("\n");

  useEffect(() => {
    if (view.status === "ready") useMarketplaceStore.getState().refreshCatalog();
  }, [view.status, revision, connectors, marketplace]);

  useEffect(() => {
    if (view.status !== "ready") return;
    useMarketplaceStore.getState().refreshSkills();
    useMarketplaceStore.getState().refreshPlugins();

    return desktop.onPluginsChanged(() => useMarketplaceStore.getState().refreshPlugins());
  }, [view.status]);
}

export function MarketplacePage({
  section,
  search,
  installedCount,
  add,
  browse,
  installed,
}: {
  section: Section;
  search: SectionSearch;
  installedCount: number | undefined;
  add: ReactNode;
  browse(catalog: MarketplaceCatalog): ReactNode;
  installed(query: string): ReactNode;
}) {
  const navigate = useNavigate();
  const catalog = useMarketplaceStore((state) => state.catalog);
  const query = useMarketplaceStore((state) => state.query);
  const { searched, retryCatalog } = useMarketplaceStore.getState();
  const { title, description } = sections[section];
  const tab = search.view ?? "browse";
  const searchLabel =
    tab === "browse" ? "Search the Marketplace" : `Search installed ${title.toLowerCase()}`;

  const typed = query.trim();

  useEffect(() => {
    const store = useMarketplaceStore.getState();

    if (section === "skills") store.refreshSkills();

    if (section === "plugins") store.refreshPlugins();
  }, [section, tab]);

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pt-10 pb-16 sm:pt-12">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Tabs
          value={tab}
          onValueChange={(next) =>
            void navigate({
              to: `/marketplace/${section}`,
              search: next === "installed" ? { view: "installed" } : {},
              replace: true,
            })
          }
        >
          <TabsList aria-label={title}>
            <TabsTrigger value="browse">Browse</TabsTrigger>
            <TabsTrigger value="installed">
              Installed
              {installedCount !== undefined && (
                <span className="tabular-nums">{installedCount}</span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <InputGroup className="min-w-48 flex-1">
          <InputGroupAddon>
            <IconSearch aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            role="searchbox"
            value={query}
            spellCheck={false}
            aria-label={searchLabel}
            placeholder={searchLabel}
            onChange={(event) => searched(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                searched("");
              }
            }}
          />
        </InputGroup>
        {add}
      </div>
      <div className="mt-6 space-y-8">
        {tab === "installed" ? (
          installed(typed)
        ) : (
          <Loaded
            resource={section === "connectors" ? catalog : hosted(catalog)}
            title="Couldn’t load the Marketplace"
            retry={retryCatalog}
          >
            {(value) =>
              typed ? (
                <SearchResults catalog={value} query={typed} section={section} />
              ) : (
                browse(value)
              )
            }
          </Loaded>
        )}
      </div>
    </div>
  );
}

function SearchResults({
  catalog,
  query,
  section,
}: {
  catalog: MarketplaceCatalog;
  query: string;
  section: Section;
}) {
  const plugins = ready(useMarketplaceStore((state) => state.plugins));
  const { view, connectionLost } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : [];
  const connectors = catalog.connectors.filter((item) => connectorMatches(query, item));
  const agents = catalog.agents.filter((agent) => agentMatches(query, agent));
  const skills = skillEntries(catalog).filter((entry) => skillMatches(query, entry));
  const found = catalog.plugins.filter((plugin) => pluginMatches(query, plugin));

  const groups: Record<Section, ReactNode> = {
    agents: agents.length > 0 && (
      <EntrySection key="agents" title="Agents" count={agents.length}>
        {agents.map((agent) => (
          <AgentEntry key={agent.slug} catalog={catalog} agent={agent} />
        ))}
      </EntrySection>
    ),
    skills: skills.length > 0 && (
      <EntrySection key="skills" title="Skills" count={skills.length}>
        {skills.map((entry) => (
          <SkillEntryRow key={entry.slug} catalog={catalog} entry={entry} />
        ))}
      </EntrySection>
    ),
    connectors: connectors.length > 0 && (
      <EntrySection key="connectors" title="Connectors" count={connectors.length}>
        {connectors.map((connector) => (
          <ConnectorEntry
            key={connector.slug}
            connector={connector}
            server={connectorServer(connector, servers)}
            offline={connectionLost}
          />
        ))}
      </EntrySection>
    ),
    plugins: found.length > 0 && (
      <EntrySection key="plugins" title="Plug-ins" count={found.length}>
        {found.map((plugin) => (
          <PluginEntry key={plugin.slug} plugin={plugin} plugins={plugins} />
        ))}
      </EntrySection>
    ),
  };

  if (agents.length + skills.length + connectors.length + found.length === 0)
    return <NothingFound query={query} />;

  const order: ReadonlyArray<Section> = ["agents", "skills", "connectors", "plugins"];

  return [section, ...order.filter((item) => item !== section)].map((item) => groups[item]);
}

export function NothingFound({
  query,
  hint = "Try another word, or add your own from npm, Git or a folder.",
}: {
  query: string;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-dashed">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconSearch />
          </EmptyMedia>
          <EmptyTitle>Nothing matches “{query}”</EmptyTitle>
          <EmptyDescription>{hint}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => useMarketplaceStore.getState().searched("")}
          >
            Clear search
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
