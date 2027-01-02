import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconFolderAdd } from "@pixilui/icons/react/folder-add";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconMore } from "@pixilui/icons/react/more";
import { IconSort } from "@pixilui/icons/react/sort";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

export const missionSorts = [
  "project",
  "activity",
  "mission-status",
  "pull-request-status",
] as const;

export type MissionSort = (typeof missionSorts)[number];

const missionSortLabels: Record<MissionSort, string> = {
  project: "Project",
  activity: "Activity",
  "mission-status": "Mission status",
  "pull-request-status": "Pull request status",
};

export function StartedMissionsView({
  name,
  open,
  children,
}: {
  name: string;
  open: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} render={<li className="empty:hidden" />}>
      <CollapsibleContent>
        <SidebarMenuSub className="mr-0 ml-2.5" aria-label={`Missions started by ${name}`}>
          {children}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function MissionSectionEntryView({
  label,
  missions,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  missions: number;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      render={<SidebarMenuItem className="group-data-[collapsible=icon]:hidden" />}
    >
      <SidebarMenuButton size="sm" render={<CollapsibleTrigger />}>
        <span className="min-w-0 truncate">{label}</span>
        <span aria-hidden="true" className="text-sidebar-foreground/60 tabular-nums">
          {missions}
        </span>
        <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
      </SidebarMenuButton>
      <CollapsibleContent>
        <SidebarMenu className="mt-1">{children}</SidebarMenu>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ProjectVisibilityItemView({
  name,
  serverName,
  icon,
  shown,
  onShownChange,
}: {
  name: string;
  serverName?: string;
  icon: ReactNode;
  shown: boolean;
  onShownChange(shown: boolean): void;
}) {
  return (
    <DropdownMenuCheckboxItem checked={shown} onCheckedChange={(next) => onShownChange(next)}>
      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
        {icon}
      </span>
      <span className="min-w-0 truncate">
        {serverName !== undefined ? `${name} on ${serverName}` : name}
      </span>
    </DropdownMenuCheckboxItem>
  );
}

export function MissionsSectionView({
  sort,
  showAgentMissions,
  projectItems,
  disabled,
  emptyLabel,
  children,
  onSortChange,
  onShowAgentMissionsChange,
  onNavigate,
  onAddProject,
  renderProjectDrawer,
}: {
  sort: MissionSort;
  showAgentMissions: boolean;
  projectItems?: ReactNode;
  disabled: boolean;
  emptyLabel?: string;
  children?: ReactNode;
  onSortChange(sort: MissionSort): void;
  onShowAgentMissionsChange(show: boolean): void;
  onNavigate(): void;
  onAddProject(): void;
  renderProjectDrawer(trigger: ReactElement): ReactNode;
}) {
  return (
    <SidebarGroup>
      <div className="flex items-center justify-between pr-1 group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel className="h-7">Missions</SidebarGroupLabel>
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="More actions for Missions"
                      />
                    }
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>More actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                disabled={disabled}
                render={
                  <Link
                    to="/"
                    search={{}}
                    state={() => ({ newMissionDraft: crypto.randomUUID() })}
                    onClick={onNavigate}
                  />
                }
              >
                <IconAdd aria-hidden="true" />
                New mission
              </DropdownMenuItem>
              <DropdownMenuItem disabled={disabled} onClick={onAddProject}>
                <IconFolderAdd aria-hidden="true" />
                Add a project
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <IconSort aria-hidden="true" />
                  Sort by
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuRadioGroup
                    value={sort}
                    onValueChange={(next: MissionSort) => onSortChange(next)}
                  >
                    {missionSorts.map((option) => (
                      <DropdownMenuRadioItem key={option} value={option} closeOnClick>
                        {missionSortLabels[option]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Show</DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={showAgentMissions}
                  onCheckedChange={onShowAgentMissionsChange}
                >
                  Agent missions
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={!projectItems}>Projects</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">{projectItems}</DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            {renderProjectDrawer(
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Add project"
                    disabled={disabled}
                  />
                }
              >
                <IconFolderAdd aria-hidden="true" />
              </TooltipTrigger>,
            )}
            <TooltipContent>Add project</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <SidebarGroupContent>
        {emptyLabel !== undefined ? (
          <p className="px-2 py-1 text-caption text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
            {emptyLabel}
          </p>
        ) : (
          <SidebarMenu aria-label={`Missions by ${missionSortLabels[sort].toLowerCase()}`}>
            {children}
          </SidebarMenu>
        )}
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
