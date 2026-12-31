import type { AgentAvatarId } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@chef/ui/components/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@chef/ui/components/sidebar";
import { Speck } from "@chef/ui/components/speck";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import { Fragment, type ReactNode, useId, useState } from "react";

import { MissionStatusIcon } from "../entities/mission";
import { AgentAvatarBadge, type AgentMood } from "../shared/ui/agent-avatar";
import { CopyAgentItemView } from "../widgets/agent-form";

export type AgentChatState = "working" | "waiting" | "unread";

const agentChatStateLabels: Record<AgentChatState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  unread: "Unread replies",
};

export function AgentEntryView({
  agentId,
  name,
  title,
  serverName,
  avatar,
  mood,
  shown,
  current,
  selected,
  bulkMenu,
  copyBlocker,
  onNavigate,
  onCopy,
  onDelete,
}: {
  agentId: string;
  name: string;
  title: string;
  serverName?: string;
  avatar: AgentAvatarId;
  mood: AgentMood;
  shown?: AgentChatState;
  current: boolean;
  selected: boolean;
  bulkMenu?: ReactNode;
  copyBlocker?: string;
  onNavigate(): void;
  onCopy(): void;
  onDelete(): void;
}) {
  const descriptionId = useId();
  const description = [shown && agentChatStateLabels[shown], selected && "Selected"]
    .filter(Boolean)
    .join(" · ");

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const label = serverName === undefined ? name : `${name} on ${serverName}`;
  const edit = <Link to="/settings/agents/$agentId" params={{ agentId }} onClick={onNavigate} />;

  const actions = [
    ...(serverName === undefined
      ? [
          {
            label: "Edit agent",
            Icon: IconEqualizer,
            link: edit,
            run: undefined,
            destructive: false,
          },
        ]
      : []),
    {
      label: "Delete agent",
      Icon: IconDelete,
      link: undefined,
      run: onDelete,
      destructive: true,
    },
  ];

  return (
    <SidebarMenuItem>
      <div
        className="group/agent-row relative"
        data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
      >
        <ContextMenu onOpenChange={setContextMenuOpen}>
          <SidebarMenuButton
            size="lg"
            tooltip={[label, title, shown && agentChatStateLabels[shown]]
              .filter(Boolean)
              .join(" · ")}
            isActive={current}
            isSelected={selected}
            render={
              <ContextMenuTrigger
                render={
                  <Link
                    to="/agents/$agentId"
                    params={{ agentId }}
                    aria-label={`${label}, ${title}`}
                    data-selection-key={`agent:${agentId}`}
                    aria-describedby={description ? descriptionId : undefined}
                    onClick={onNavigate}
                  />
                }
              />
            }
          >
            <AgentAvatarBadge
              avatar={avatar}
              mood={mood}
              className="size-8 group-data-[collapsible=icon]:ml-1 group-data-[collapsible=icon]:size-6 [&>svg]:size-full!"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                className={`truncate text-sidebar-foreground ${shown && shown !== "working" ? "weight-semibold" : ""}`}
              >
                {name}
              </span>
              <span className="truncate text-caption text-muted-foreground">
                {serverName === undefined ? title : `${serverName} · ${title}`}
              </span>
            </span>
            {shown && (
              <span
                aria-hidden="true"
                className="flex size-4 shrink-0 items-center justify-center group-focus-within/agent-row:invisible group-hover/agent-row:invisible group-data-menu-open/agent-row:invisible"
              >
                {shown === "working" ? (
                  <MissionStatusIcon status="In progress" />
                ) : (
                  <Speck state={shown === "waiting" ? "attention" : "unread"} />
                )}
              </span>
            )}
          </SidebarMenuButton>
          <ContextMenuContent>
            {bulkMenu ??
              actions.map(({ label, Icon, link, run, destructive }) => (
                <Fragment key={label}>
                  {destructive && (
                    <>
                      <CopyAgentItemView
                        Item={ContextMenuItem}
                        blocker={copyBlocker}
                        onCopy={onCopy}
                      />
                      <ContextMenuSeparator />
                    </>
                  )}
                  <ContextMenuItem
                    variant={destructive ? "destructive" : "default"}
                    render={link}
                    onClick={run}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </ContextMenuItem>
                </Fragment>
              ))}
          </ContextMenuContent>
        </ContextMenu>
        {description && (
          <span id={descriptionId} hidden>
            {description}
          </span>
        )}
        <div className="absolute top-3 right-2 hidden items-center group-focus-within/agent-row:flex group-hover/agent-row:flex group-data-menu-open/agent-row:flex group-data-[collapsible=icon]:hidden!">
          <DropdownMenu onOpenChange={setDropdownOpen}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`More actions for ${label}`}
                      />
                    }
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent className="w-52">
              {actions.map(({ label, Icon, link, run, destructive }) => (
                <Fragment key={label}>
                  {destructive && (
                    <>
                      <CopyAgentItemView
                        Item={DropdownMenuItem}
                        blocker={copyBlocker}
                        onCopy={onCopy}
                      />
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem
                    variant={destructive ? "destructive" : "default"}
                    render={link}
                    onClick={run}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </DropdownMenuItem>
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </SidebarMenuItem>
  );
}

export function AgentsGroupView({
  open,
  disabled,
  empty,
  dialog,
  children,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  disabled: boolean;
  empty: boolean;
  dialog?: ReactNode;
  children?: ReactNode;
  onOpenChange(open: boolean): void;
  onAdd(): void;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarGroup />}>
      <div className="relative group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel
          className="group/agents-trigger h-7 w-full"
          render={<CollapsibleTrigger />}
        >
          Agents
          <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
        </SidebarGroupLabel>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute top-0.5 right-5"
                aria-label="Add agent"
                disabled={disabled}
                onClick={onAdd}
              />
            }
          >
            <IconAdd aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Add agent</TooltipContent>
        </Tooltip>
      </div>
      <CollapsibleContent render={<SidebarGroupContent />}>
        {empty ? (
          <p className="py-1 pr-2 pl-2 text-caption text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
            No agents yet.
          </p>
        ) : (
          <SidebarMenu>{children}</SidebarMenu>
        )}
      </CollapsibleContent>
      {dialog}
    </Collapsible>
  );
}
