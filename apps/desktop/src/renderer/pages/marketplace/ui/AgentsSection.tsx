import { IconArrowUpCircle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpCircle";
import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { type Bot, botAvatar, type MarketplaceAgent, type MarketplaceCatalog } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { addAgent } from "../../../widgets/agent-form";
import { type AgentInstall, editedText, matches, outdated } from "../lib/entries";
import type { SectionSearch } from "../lib/search";
import { ready, useMarketplaceStore } from "../model/store";
import { AgentEntry } from "./AgentEntry";
import { CategorizedEntries } from "./CategoryFilter";
import { EntryAvatar, EntryRow, EntrySection, UpdateNotice } from "./MarketplaceLayout";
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
      add={
        <Button type="button" variant="outline" onClick={addAgent}>
          <IconPlusMedium data-icon="inline-start" aria-hidden="true" />
          New agent
        </Button>
      }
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
    <section
      aria-label={agent.name}
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-muted px-6 py-5"
    >
      <AgentAvatarBadge avatar={agent.avatar} mood="idle" large className="size-16" />
      <div className="min-w-56 flex-1">
        <h2 className="text-base font-semibold">Need an agent that isn’t here?</h2>
        <p className="text-sm text-muted-foreground">
          Tell {agent.name} the job. It asks a few questions, then builds the agent for you.
        </p>
      </div>
      {install?.kind === "agent" ? (
        <Button render={<Link to="/agents/$agentId" params={{ agentId: install.botId }} />}>
          Message {agent.name}
        </Button>
      ) : (
        <Button
          variant="outline"
          render={<Link to="/marketplace/agents/$slug" params={{ slug: agent.slug }} />}
        >
          View {agent.name}
        </Button>
      )}
    </section>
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
  const edited = install.edited.length > 0;

  return (
    <UpdateNotice
      title={`${agent.name} ${agent.version} is available`}
      action={
        <Button type="button" variant="outline" size="sm" onClick={update}>
          {edited ? "Review update" : "Update"}
        </Button>
      }
    >
      {edited
        ? `You changed its ${editedText(install.edited)}. They stay unless you replace them.`
        : `You have ${install.version}.`}
      {dialog}
    </UpdateNotice>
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
        <div className="space-y-2 empty:hidden">
          {catalog.agents.map((agent) => (
            <AgentUpdate key={agent.slug} catalog={catalog} agent={agent} />
          ))}
        </div>
      )}
      {agents.length === 0 && (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No agents yet. Install one from Browse, or make your own.
        </p>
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
    <EntryRow
      layout="list"
      media={<EntryAvatar avatar={botAvatar(bot)} />}
      name={bot.name}
      badges={
        <>
          {install && install.edited.length > 0 && <Badge variant="outline">Edited</Badge>}
          {outdated(entry, install) && <Badge variant="secondary">Update available</Badge>}
          {install && !entry && <Badge variant="outline">Retired</Badge>}
        </>
      }
      description={install ? `${bot.title} · ${install.version}` : bot.title}
      link={
        entry &&
        ((children, className) => (
          <Link to="/marketplace/agents/$slug" params={{ slug: entry.slug }} className={className}>
            {children}
          </Link>
        ))
      }
    >
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Edit ${bot.name}`}
        render={<Link to="/settings/agents/$agentId" params={{ agentId: bot.id }} />}
      >
        Edit
      </Button>
      <AgentMenu bot={bot} install={install} catalog={catalog} />
    </EntryRow>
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${bot.name}`}
            />
          }
        >
          <IconDotGrid1x3Horizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {update && (
            <DropdownMenuItem onClick={update}>
              <IconArrowUpCircle aria-hidden="true" />
              Update
            </DropdownMenuItem>
          )}
          <DropdownMenuItem render={<Link to="/agents/$agentId" params={{ agentId: bot.id }} />}>
            <IconChatBubble7 aria-hidden="true" />
            Message
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
            <IconTrashCan aria-hidden="true" />
            Remove…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
