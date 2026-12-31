import { effortLabels } from "@chef/client-runtime/agent-models";
import type { AgentAvatarId, EffortLevel } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconCalendar } from "@pixilui/icons/react/calendar";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconMore } from "@pixilui/icons/react/more";
import { IconServer } from "@pixilui/icons/react/server";
import { IconSidebarRight } from "@pixilui/icons/react/sidebar-right";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { AgentAvatarBadge, type AgentMood } from "../../../shared/ui/agent-avatar";
import { DetailRow } from "../../../shared/ui/detail-row";
import { CopyAgentItemView } from "../../../widgets/agent-form";

export function MissingAgentView() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconAgent />
        </EmptyMedia>
        <EmptyTitle>
          <h1>Agent not found</h1>
        </EmptyTitle>
        <EmptyDescription>This agent was deleted or never existed.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Go home
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function AgentTitleView({
  agentId,
  name,
  avatar,
  mood,
  description,
  model,
  effort,
  asksFirst,
  everywhere,
  availability,
  added,
  serverName,
  copyBlocker,
  onCopy,
  onDelete,
}: {
  agentId: string;
  name: string;
  avatar: AgentAvatarId;
  mood: AgentMood | undefined;
  description: string;
  model: string;
  effort: EffortLevel | null;
  asksFirst: boolean;
  everywhere: boolean;
  availability: string;
  added: string;
  serverName?: string;
  copyBlocker?: string;
  onCopy(): void;
  onDelete(): void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <h1 className="flex min-w-0">
        <WithTooltip label={name}>
          <PopoverTrigger
            render={<Button type="button" variant="ghost" size="sm" className="min-w-0 shrink" />}
          >
            <AgentAvatarBadge avatar={avatar} mood={mood} className="size-5 shrink-0" />
            <span className="truncate weight-semibold text-foreground">{name}</span>
          </PopoverTrigger>
        </WithTooltip>
      </h1>
      <PopoverContent align="start" className="w-84 max-w-(--available-width)">
        <div className="flex items-start gap-2">
          <PopoverTitle className="my-1 min-w-0 flex-1 wrap-anywhere">{name}</PopoverTitle>
          <DropdownMenu>
            <WithTooltip label="More actions">
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="More actions" />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-52">
              {serverName === undefined && (
                <DropdownMenuItem
                  render={<Link to="/settings/agents/$agentId" params={{ agentId }} />}
                >
                  <IconEqualizer aria-hidden="true" />
                  Edit agent
                </DropdownMenuItem>
              )}
              <CopyAgentItemView
                Item={DropdownMenuItem}
                blocker={copyBlocker}
                onCopy={() => {
                  setOpen(false);
                  onCopy();
                }}
              />
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                <IconDelete aria-hidden="true" />
                Delete agent
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {description && <PopoverDescription>{description}</PopoverDescription>}
        <dl>
          <DetailRow Icon={IconAiBrain} label="Model">
            <WithTooltip label={model}>
              <span className="truncate">{model}</span>
            </WithTooltip>
            {effort && <span className="shrink-0">· {effortLabels[effort]}</span>}
          </DetailRow>
          <DetailRow Icon={IconGuardrail} label="Approvals">
            {asksFirst ? "Asks first" : "Follows the mission"}
          </DetailRow>
          <DetailRow Icon={IconKnowledge} label="Works in">
            <WithTooltip label={availability}>
              <span className="truncate">{everywhere ? "Every project" : availability}</span>
            </WithTooltip>
          </DetailRow>
          {serverName !== undefined && (
            <DetailRow Icon={IconServer} label="Server">
              {serverName}
            </DetailRow>
          )}
          <DetailRow Icon={IconCalendar} label="Added">
            {added}
          </DetailRow>
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export function AgentPageView({
  title,
  sidebarId,
  sidebarOpen,
  onToggleSidebar,
  chat,
  sidebar,
  children,
}: {
  title: ReactNode;
  sidebarId: string;
  sidebarOpen: boolean;
  onToggleSidebar(): void;
  chat: ReactNode;
  sidebar?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-1 border-b px-2">
        {title}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Agent sidebar"
                aria-expanded={sidebarOpen}
                aria-controls={sidebarOpen ? sidebarId : undefined}
                onClick={onToggleSidebar}
              />
            }
          >
            <IconSidebarRight aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{sidebarOpen ? "Hide sidebar" : "Show sidebar"}</TooltipContent>
        </Tooltip>
      </header>
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{chat}</div>
        {sidebar}
      </div>
      {children}
    </div>
  );
}
