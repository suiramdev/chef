import { formatFullDate } from "@chef/client-runtime/relative-time";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@chef/ui/components/popover";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconDollar } from "@pixilui/icons/react/dollar";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconMore } from "@pixilui/icons/react/more";
import { IconReceipt } from "@pixilui/icons/react/receipt";
import { IconServer } from "@pixilui/icons/react/server";
import { IconSidebarRight } from "@pixilui/icons/react/sidebar-right";
import { IconTokens } from "@pixilui/icons/react/tokens";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { DetailRow } from "../../../shared/ui/detail-row";

export function MissionHeaderView({
  name,
  number,
  serverName,
  open,
  details,
  buttons,
  dialogs,
  sidebarId,
  sidebarOpen,
  onOpenChange,
  onSidebarOpenChange,
}: {
  name: string;
  number?: number;
  serverName?: string;
  open: boolean;
  details: ReactNode;
  buttons?: ReactNode;
  dialogs?: ReactNode;
  sidebarId: string;
  sidebarOpen: boolean;
  onOpenChange(open: boolean): void;
  onSidebarOpenChange(open: boolean): void;
}) {
  return (
    <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-1 border-b px-2">
      <Popover open={open} onOpenChange={onOpenChange}>
        <h1 className="flex min-w-0">
          <WithTooltip label={name} side="bottom" align="start">
            <PopoverTrigger
              render={<Button type="button" variant="ghost" size="sm" className="min-w-0 shrink" />}
            >
              <span className="truncate weight-semibold text-foreground">{name}</span>
            </PopoverTrigger>
          </WithTooltip>
        </h1>
        <PopoverContent
          align="start"
          className="max-h-(--available-height) w-84 max-w-(--available-width)"
        >
          {details}
        </PopoverContent>
      </Popover>
      {number !== undefined && (
        <span className="shrink-0 font-mono text-caption text-muted-foreground">M-{number}</span>
      )}
      {serverName !== undefined && (
        <WithTooltip label={`This mission runs on ${serverName}`}>
          <span className="flex min-w-0 items-center gap-1 px-1 text-caption text-muted-foreground">
            <IconServer aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">{"This mission runs on "}</span>
            <span className="truncate">{serverName}</span>
          </span>
        </WithTooltip>
      )}
      <div className="ml-auto flex items-center gap-1">
        {buttons}
        <HeaderButtonView
          label="Mission sidebar"
          hint={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          aria-expanded={sidebarOpen}
          aria-controls={sidebarOpen ? sidebarId : undefined}
          onClick={() => onSidebarOpenChange(!sidebarOpen)}
        >
          <IconSidebarRight aria-hidden="true" />
        </HeaderButtonView>
      </div>
      {dialogs}
    </header>
  );
}

export function HeaderButtonView({
  label,
  hint = label,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string; hint?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props} />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export function MissionPanelView({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ScrollArea
      className="-m-3 flex min-h-0 flex-col"
      viewportProps={label === undefined ? undefined : { role: "region", "aria-label": label }}
    >
      {children}
    </ScrollArea>
  );
}

export function MissionDetailsView({
  name,
  menu,
  workspaces,
  children,
}: {
  name: string;
  menu?: ReactNode;
  workspaces?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-start gap-2">
        <PopoverTitle className="my-1 min-w-0 flex-1 wrap-anywhere">{name}</PopoverTitle>
        {menu && (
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
            <DropdownMenuContent align="end" className="w-44">
              {menu}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <dl>{children}</dl>
      {workspaces && (
        <>
          <Separator />
          {workspaces}
        </>
      )}
    </div>
  );
}

export function ReceiptMenuItemView({ onSelect }: { onSelect(): void }) {
  return (
    <>
      <DropdownMenuItem onClick={onSelect}>
        <IconReceipt aria-hidden="true" />
        View receipt
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}

export function OwnerRowView({
  agentId,
  name,
  icon,
}: {
  agentId: string;
  name: string;
  icon: ReactNode;
}) {
  return (
    <DetailRow Icon={IconAgent} label="Owner">
      <WithTooltip label={`Open ${name}'s chat`}>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Owner: ${name}`}
          aria-description={`Open ${name}'s chat`}
          className="-mr-3 min-w-0 shrink"
          render={<Link to="/agents/$agentId" params={{ agentId }} />}
        >
          {icon}
          <span className="truncate text-foreground">{name}</span>
        </Button>
      </WithTooltip>
    </DetailRow>
  );
}

export function ModelRowView({ name, effort }: { name: string; effort?: string }) {
  return (
    <DetailRow Icon={IconAiBrain} label="Model">
      <WithTooltip label={name}>
        <span className="truncate">{name}</span>
      </WithTooltip>
      {effort !== undefined && <span className="shrink-0">· {effort}</span>}
    </DetailRow>
  );
}

export function ParentRowView({ missionId, name }: { missionId: string; name: string }) {
  return (
    <DetailRow Icon={IconGitFork} label="Started by">
      <WithTooltip label={name}>
        <Link
          to="/missions/$missionId"
          params={{ missionId }}
          className="truncate rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
        >
          {name}
        </Link>
      </WithTooltip>
    </DetailRow>
  );
}

export function CreatedRowView({ createdAt, elapsed }: { createdAt: string; elapsed: string }) {
  return (
    <DetailRow Icon={IconElapsed} label="Created">
      <WithTooltip label={formatFullDate(createdAt)}>
        <time dateTime={createdAt}>{elapsed === "now" ? "Just now" : `${elapsed} ago`}</time>
      </WithTooltip>
    </DetailRow>
  );
}

export function CostRowView({ children }: { children: ReactNode }) {
  return (
    <DetailRow Icon={IconDollar} label="Cost">
      {children}
    </DetailRow>
  );
}

export function TokensRowView({ tokens }: { tokens: string }) {
  return (
    <DetailRow Icon={IconTokens} label="Tokens">
      {tokens}
    </DetailRow>
  );
}
