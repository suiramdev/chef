import { IconCheckmark1Small } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1Small";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import type { MarketplaceAgent, MarketplaceCatalog } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { packIcon, skillIcon } from "../config/icons";
import { agentInstall, outdated, skillEntries, skillsInstall } from "../lib/entries";
import { entryKey } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { AgentMenu, AgentUpdate } from "./AgentsSection";
import { InstallAgentDialog } from "./InstallAgentDialog";
import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryAvatar,
  EntryIcon,
  EntryRow,
  EntrySection,
} from "./MarketplaceLayout";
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

const shortText = 700;

export function LongText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > shortText;

  return (
    <div className="rounded-lg border px-5 py-4">
      <p className={`text-sm whitespace-pre-wrap ${long && !open ? "line-clamp-8" : ""}`}>{text}</p>
      {long && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="mt-2 -ml-2.5"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all"}
        </Button>
      )}
    </div>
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
    <DetailPage
      back={
        <Link to="/marketplace/agents">
          <BackLabel>Agents</BackLabel>
        </Link>
      }
      media={<EntryAvatar avatar={bot?.avatar ?? agent.avatar} installing={busy} large />}
      name={bot?.name ?? agent.name}
      badges={install && install.edited.length > 0 && <Badge variant="outline">Edited</Badge>}
      summary={bot?.title ?? agent.title}
      notice={outdated(agent, install) && <AgentUpdate catalog={catalog} agent={agent} />}
      actions={
        bot ? (
          <>
            <Button render={<Link to="/agents/$agentId" params={{ agentId: bot.id }} />}>
              Message
            </Button>
            <Button
              variant="outline"
              render={<Link to="/settings/agents/$agentId" params={{ agentId: bot.id }} />}
            >
              Edit
            </Button>
            <AgentMenu
              bot={bot}
              install={install}
              catalog={catalog}
              onRemoved={() => void navigate({ to: "/marketplace/agents" })}
            />
          </>
        ) : (
          <Button type="button" disabled={busy} onClick={() => setInstalling(true)}>
            <IconPlusSmall data-icon="inline-start" aria-hidden="true" />
            {busy ? "Installing…" : "Install"}
          </Button>
        )
      }
      facts={[
        ["Category", category?.label ?? agent.category],
        ...(install
          ? ([
              ["Installed", install.version],
              ["Latest", agent.version],
            ] as const)
          : ([["Version", agent.version]] as const)),
        ["Made by", agent.author],
        ["License", agent.license],
      ]}
    >
      <DetailSection title="What it does">
        <p className="text-sm">{agent.description}</p>
      </DetailSection>
      <DetailSection
        title={install?.edited.includes("instructions") ? "Your instructions" : "Instructions"}
      >
        <LongText text={bot?.instructions ?? agent.instructions} />
      </DetailSection>
      {required.length > 0 && (
        <EntrySection title={install ? "Skills it uses" : "Installed with it"} layout="list">
          {required.map((entry) => (
            <EntryRow
              key={entry.slug}
              layout="list"
              media={
                <EntryIcon icon={entry.kind === "pack" ? packIcon : skillIcon(entry.category)} />
              }
              name={entry.slug}
              badges={entry.kind === "pack" && <Badge variant="secondary">Pack</Badge>}
              description={entry.summary}
              link={(children, className) => (
                <Link
                  to="/marketplace/skills/$name"
                  params={{ name: entry.slug }}
                  className={className}
                >
                  {children}
                </Link>
              )}
            >
              {skillsInstall(catalog, entry.slug) && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <IconCheckmark1Small aria-hidden="true" className="size-4 text-gain" />
                  Installed
                </span>
              )}
            </EntryRow>
          ))}
        </EntrySection>
      )}
      {installing && (
        <InstallAgentDialog agent={agent} catalog={catalog} onClose={() => setInstalling(false)} />
      )}
    </DetailPage>
  );
}
