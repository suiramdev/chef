import type { AgentAvatarId } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconCheck } from "@pixilui/icons/react/check";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryAvatar,
  EntryRow,
  EntrySection,
  Fact,
  SkillEntryIcon,
  VersionFacts,
} from "./MarketplaceLayout";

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

export function InstallAgentButton({
  installing,
  onInstall,
}: {
  installing: boolean;
  onInstall(): void;
}) {
  return (
    <Button type="button" disabled={installing} onClick={onInstall}>
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      {installing ? "Installing…" : "Install"}
    </Button>
  );
}

export function InstalledAgentActions({
  agentId,
  children,
}: {
  agentId: string;
  children: ReactNode;
}) {
  return (
    <>
      <Button render={<Link to="/agents/$agentId" params={{ agentId }} />}>Message</Button>
      <Button
        variant="outline"
        render={<Link to="/settings/agents/$agentId" params={{ agentId }} />}
      >
        Edit
      </Button>
      {children}
    </>
  );
}

export function AgentSkills({ installed, children }: { installed: boolean; children: ReactNode }) {
  return (
    <EntrySection title={installed ? "Skills it uses" : "Installed with it"} layout="list">
      {children}
    </EntrySection>
  );
}

export function AgentSkillRow({
  slug,
  kind,
  category,
  summary,
  installed,
}: {
  slug: string;
  kind: "skill" | "pack";
  category: string;
  summary: string;
  installed: boolean;
}) {
  return (
    <EntryRow
      layout="list"
      media={<SkillEntryIcon kind={kind} category={category} />}
      name={slug}
      badges={kind === "pack" && <Badge variant="secondary">Pack</Badge>}
      description={summary}
      link={(children, className) => (
        <Link to="/marketplace/skills/$name" params={{ name: slug }} className={className}>
          {children}
        </Link>
      )}
    >
      {installed && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <IconCheck aria-hidden="true" className="size-4 text-gain" />
          Installed
        </span>
      )}
    </EntryRow>
  );
}

export function AgentDetailsView({
  avatar,
  installing,
  name,
  edited,
  title,
  category,
  installedVersion,
  version,
  author,
  license,
  description,
  ownInstructions,
  instructions,
  notice,
  actions,
  children,
}: {
  avatar: AgentAvatarId;
  installing: boolean;
  name: string;
  edited: boolean;
  title: string;
  category: string;
  installedVersion: string | undefined;
  version: string;
  author: string;
  license: string;
  description: string;
  ownInstructions: boolean;
  instructions: string;
  notice?: ReactNode;
  actions: ReactNode;
  children?: ReactNode;
}) {
  return (
    <DetailPage
      back={
        <Link to="/marketplace/agents">
          <BackLabel>Agents</BackLabel>
        </Link>
      }
      media={<EntryAvatar avatar={avatar} installing={installing} large />}
      name={name}
      badges={edited && <Badge variant="outline">Edited</Badge>}
      summary={title}
      notice={notice}
      actions={actions}
      facts={
        <>
          <Fact label="Category">{category}</Fact>
          <VersionFacts installed={installedVersion} latest={version} />
          <Fact label="Made by">{author}</Fact>
          <Fact label="License">{license}</Fact>
        </>
      }
    >
      <DetailSection title="What it does">
        <p className="text-sm">{description}</p>
      </DetailSection>
      <DetailSection title={ownInstructions ? "Your instructions" : "Instructions"}>
        <LongText text={instructions} />
      </DetailSection>
      {children}
    </DetailPage>
  );
}
