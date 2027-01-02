import { Button } from "@chef/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@chef/ui/components/hover-card";
import { Kbd } from "@chef/ui/components/kbd";
import { SidebarMenuButton, SidebarMenuItem } from "@chef/ui/components/sidebar";
import { Speck, type SpeckState } from "@chef/ui/components/speck";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import { type ComponentProps, type ReactNode, useId, useState } from "react";

import { pullRequestLook } from "./pull-request-state";

type LookInput = Parameters<typeof pullRequestLook>[0];

export function PullRequestIconView({
  state,
  mergeable,
}: {
  state: LookInput["state"];
  mergeable: LookInput["mergeable"];
}) {
  const { color, Icon } = pullRequestLook({ state, mergeable });

  return <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${color}`} />;
}

export function MissionNavigationItemView({
  missionId,
  name,
  state,
  current,
  selected,
  attention,
  offline,
  serverName,
  ownerName,
  description,
  quickArchiveLabel,
  badges,
  badgesId,
  pullRequestIcon,
  hoverCard,
  contextMenu,
  dropdownMenu,
  dialogs,
  startedOpen,
  onStartedOpenChange,
  onOpen,
  onArchive,
  onArchiveContextMenu,
}: {
  missionId: string;
  name: string;
  state: SpeckState;
  current: boolean;
  selected: boolean;
  attention: boolean;
  offline: boolean;
  serverName?: string;
  ownerName?: string;
  description: string;
  quickArchiveLabel: string;
  badges?: ReactNode;
  badgesId?: string;
  pullRequestIcon?: ReactNode;
  hoverCard: ReactNode;
  contextMenu: ReactNode;
  dropdownMenu: ReactNode;
  dialogs?: ReactNode;
  startedOpen?: boolean;
  onStartedOpenChange?(open: boolean): void;
  onOpen(): void;
  onArchive: ComponentProps<typeof Button>["onClick"];
  onArchiveContextMenu: ComponentProps<typeof Button>["onContextMenu"];
}) {
  const descriptionId = useId();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);

  return (
    <SidebarMenuItem
      className="group/mission-row"
      data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
    >
      <ContextMenu onOpenChange={setContextMenuOpen}>
        <HoverCard>
          <SidebarMenuButton
            size="sm"
            isActive={current}
            isSelected={selected}
            aria-describedby={badgesId ? `${descriptionId} ${badgesId}` : descriptionId}
            render={
              <HoverCardTrigger
                delay={1000}
                render={
                  <ContextMenuTrigger
                    render={
                      <Link
                        to="/missions/$missionId"
                        params={{ missionId }}
                        data-selection-key={`mission:${missionId}`}
                        aria-current={current ? "page" : undefined}
                        aria-label={ownerName ? `${name}, owned by ${ownerName}` : undefined}
                        onClick={onOpen}
                      />
                    }
                  />
                }
              />
            }
          >
            {offline ? (
              <span className="flex shrink-0 opacity-50">
                <Speck state={state} />
              </span>
            ) : (
              <Speck state={state} />
            )}
            <span
              className={
                offline
                  ? "min-w-0 flex-1 truncate text-sidebar-foreground/40"
                  : attention
                    ? "min-w-0 flex-1 truncate weight-semibold"
                    : current || selected
                      ? "min-w-0 flex-1 truncate"
                      : "min-w-0 flex-1 truncate text-sidebar-foreground/60"
              }
            >
              {name}
            </span>
            {serverName !== undefined && (
              <span
                aria-hidden="true"
                className={
                  offline
                    ? "max-w-20 shrink-0 truncate text-caption text-sidebar-foreground/40"
                    : "max-w-20 shrink-0 truncate text-caption text-sidebar-foreground/60"
                }
              >
                {serverName}
              </span>
            )}
            <span
              aria-hidden="true"
              className="flex shrink-0 items-center justify-end gap-1.5 group-focus-within/mission-row:invisible group-focus-within/mission-row:w-10 group-hover/mission-row:invisible group-hover/mission-row:w-10 group-data-menu-open/mission-row:invisible group-data-menu-open/mission-row:w-10"
            >
              {badges}
              {pullRequestIcon}
            </span>
            {startedOpen !== undefined && <span aria-hidden="true" className="w-4 shrink-0" />}
          </SidebarMenuButton>
          <HoverCardContent side="right" align="start" sideOffset={12} className="w-72">
            {hoverCard}
          </HoverCardContent>
        </HoverCard>
        <ContextMenuContent>{contextMenu}</ContextMenuContent>
      </ContextMenu>
      <span id={descriptionId} hidden>
        {description}
      </span>
      <div className="absolute top-0.5 right-1 flex items-center gap-0.5">
        <div className="hidden items-center gap-0.5 group-focus-within/mission-row:flex group-hover/mission-row:flex group-data-menu-open/mission-row:flex">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Archive ${name}`}
                  onClick={onArchive}
                  onContextMenu={onArchiveContextMenu}
                />
              }
            >
              <IconArchive aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>
              Archive · <Kbd>{quickArchiveLabel}</Kbd> skips confirmation
            </TooltipContent>
          </Tooltip>
          <DropdownMenu onOpenChange={setDropdownOpen}>
            <WithTooltip label="More actions">
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`More actions for ${name}`}
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent className="w-44">{dropdownMenu}</DropdownMenuContent>
          </DropdownMenu>
        </div>
        {startedOpen !== undefined && (
          <WithTooltip label={startedOpen ? "Hide sub-missions" : "Show sub-missions"}>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Sub-missions of ${name}`}
              aria-expanded={startedOpen}
              onClick={() => onStartedOpenChange?.(!startedOpen)}
            >
              <IconForward aria-hidden="true" className="size-2!" />
            </Button>
          </WithTooltip>
        )}
      </div>
      {dialogs}
    </SidebarMenuItem>
  );
}
