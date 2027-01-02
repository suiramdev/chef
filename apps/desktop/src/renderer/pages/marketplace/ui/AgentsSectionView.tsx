import type { AgentAvatarId } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { EntryAvatar, EntryRow, UpdateNotice } from "./MarketplaceLayout";

export function NewAgentButton({ onAdd }: { onAdd(): void }) {
  return (
    <Button type="button" variant="outline" onClick={onAdd}>
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      New agent
    </Button>
  );
}

export function DesignerBannerView({
  slug,
  name,
  avatar,
  agentId,
}: {
  slug: string;
  name: string;
  avatar: AgentAvatarId;
  agentId: string | undefined;
}) {
  return (
    <section
      aria-label={name}
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-container bg-muted px-6 py-5"
    >
      <AgentAvatarBadge avatar={avatar} mood="idle" large className="size-16" />
      <div className="min-w-56 flex-1">
        <h2 className="text-title weight-semibold">Need an agent that isn’t here?</h2>
        <p className="text-body text-muted-foreground">
          Tell {name} the job. It asks a few questions, then builds the agent for you.
        </p>
      </div>
      {agentId === undefined ? (
        <Button
          variant="outline"
          render={<Link to="/marketplace/agents/$slug" params={{ slug }} />}
        >
          View {name}
        </Button>
      ) : (
        <Button render={<Link to="/agents/$agentId" params={{ agentId }} />}>Message {name}</Button>
      )}
    </section>
  );
}

export function AgentUpdateNoticeView({
  name,
  version,
  installedVersion,
  edited,
  onUpdate,
  children,
}: {
  name: string;
  version: string;
  installedVersion: string;
  edited: string | undefined;
  onUpdate(): void;
  children?: ReactNode;
}) {
  return (
    <UpdateNotice
      title={`${name} ${version} is available`}
      action={
        <Button type="button" variant="outline" size="sm" onClick={onUpdate}>
          {edited === undefined ? "Update" : "Review update"}
        </Button>
      }
    >
      {edited === undefined
        ? `You have ${installedVersion}.`
        : `You changed its ${edited}. They stay unless you replace them.`}
      {children}
    </UpdateNotice>
  );
}

export function InstalledAgentView({
  agentId,
  slug,
  avatar,
  name,
  title,
  version,
  edited,
  outdated,
  retired,
  children,
}: {
  agentId: string;
  slug: string | undefined;
  avatar: AgentAvatarId;
  name: string;
  title: string;
  version: string | undefined;
  edited: boolean;
  outdated: boolean;
  retired: boolean;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryAvatar avatar={avatar} />}
      name={name}
      badges={
        <>
          {edited && <Badge variant="outline">Edited</Badge>}
          {outdated && <Badge variant="secondary">Update available</Badge>}
          {retired && <Badge variant="outline">Retired</Badge>}
        </>
      }
      description={version === undefined ? title : `${title} · ${version}`}
      link={
        slug === undefined
          ? undefined
          : (label, className) => (
              <Link to="/marketplace/agents/$slug" params={{ slug }} className={className}>
                {label}
              </Link>
            )
      }
    >
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Edit ${name}`}
        render={<Link to="/settings/agents/$agentId" params={{ agentId }} />}
      >
        Edit
      </Button>
      {children}
    </EntryRow>
  );
}

export function AgentMenuView({
  agentId,
  name,
  onUpdate,
  onRemove,
}: {
  agentId: string;
  name: string;
  onUpdate?(): void;
  onRemove(): void;
}) {
  return (
    <DropdownMenu>
      <WithTooltip label={`More actions for ${name}`}>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
      </WithTooltip>
      <DropdownMenuContent align="end" className="w-48">
        {onUpdate && (
          <DropdownMenuItem onClick={onUpdate}>
            <IconArrowUpCircle aria-hidden="true" />
            Update
          </DropdownMenuItem>
        )}
        <DropdownMenuItem render={<Link to="/agents/$agentId" params={{ agentId }} />}>
          <IconChat aria-hidden="true" />
          Message
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <IconDelete aria-hidden="true" />
          Remove…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
