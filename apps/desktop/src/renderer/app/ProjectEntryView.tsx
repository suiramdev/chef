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
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconHide } from "@pixilui/icons/react/hide";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import { type ComponentType, type ReactElement, type ReactNode, useState } from "react";

type ProjectMenuAction = {
  label: string;
  Icon: typeof IconEqualizer;
  link?: ReactElement;
  run?(): void;
};

function ProjectMenuItems({
  actions,
  Item,
}: {
  actions: ReadonlyArray<ProjectMenuAction>;
  Item: ComponentType<{ render?: ReactElement; onClick?(): void; children?: ReactNode }>;
}) {
  return actions.map(({ label, Icon, link, run }) => (
    <Item key={label} render={link} onClick={run}>
      <Icon aria-hidden="true" />
      {label}
    </Item>
  ));
}

export function ProjectEntryView({
  projectId,
  name,
  serverName,
  selectionKey,
  selected,
  missions,
  emptyLabel = "No missions yet",
  icon,
  bulkMenu,
  open,
  children,
  onOpenChange,
  onNavigate,
  onHide,
}: {
  projectId: string | null;
  name: string;
  serverName?: string;
  selectionKey?: string;
  selected: boolean;
  missions: number;
  emptyLabel?: string;
  icon: ReactNode;
  bulkMenu?: ReactNode;
  open: boolean;
  children?: ReactNode;
  onOpenChange(open: boolean): void;
  onNavigate(): void;
  onHide?(): void;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);

  const newMission: ProjectMenuAction = {
    label: projectId !== null ? "New mission" : "New mission without a project",
    Icon: IconAdd,
    link: (
      <Link
        to="/"
        search={{ projectId }}
        state={() => ({ newMissionDraft: crypto.randomUUID() })}
        onClick={onNavigate}
      />
    ),
  };

  const moreActions: ReadonlyArray<ProjectMenuAction> =
    projectId !== null && serverName === undefined
      ? [
          {
            label: "Project settings",
            Icon: IconEqualizer,
            link: (
              <Link
                to="/settings/projects/$projectId"
                params={{ projectId }}
                onClick={onNavigate}
              />
            ),
          },
          ...(onHide ? [{ label: "Hide", Icon: IconHide, run: onHide }] : []),
        ]
      : [];

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      <div
        className="group/project-row relative"
        data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}
      >
        <ContextMenu onOpenChange={setContextMenuOpen}>
          <SidebarMenuButton
            size="sm"
            tooltip={serverName !== undefined ? `${name} on ${serverName}` : name}
            aria-label={serverName !== undefined ? `${name} on ${serverName}` : undefined}
            aria-description={selected ? "Selected" : undefined}
            data-selection-key={selectionKey}
            isSelected={selected}
            render={<ContextMenuTrigger render={<CollapsibleTrigger />} />}
          >
            {icon}
            <span className="min-w-0 truncate">{name}</span>
            {serverName !== undefined && (
              <span className="min-w-0 shrink truncate text-caption text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
                {serverName}
              </span>
            )}
            <span
              aria-hidden="true"
              className="hidden text-sidebar-foreground/60 tabular-nums group-data-panel-open/menu-button:inline group-data-[collapsible=icon]:hidden!"
            >
              {missions}
            </span>
            {serverName === undefined && (
              <span
                aria-hidden="true"
                className="hidden w-12 shrink-0 group-focus-within/project-row:block group-hover/project-row:block group-data-menu-open/project-row:block group-data-[collapsible=icon]:hidden!"
              />
            )}
            <IconForward
              aria-hidden="true"
              className="ml-auto size-2! text-sidebar-foreground group-data-[collapsible=icon]:hidden"
            />
          </SidebarMenuButton>
          {serverName === undefined && (
            <ContextMenuContent>
              {bulkMenu ?? (
                <ProjectMenuItems actions={[newMission, ...moreActions]} Item={ContextMenuItem} />
              )}
            </ContextMenuContent>
          )}
        </ContextMenu>
        {serverName === undefined && (
          <div className="absolute top-0.5 right-5 hidden items-center gap-0.5 group-focus-within/project-row:flex group-hover/project-row:flex group-data-menu-open/project-row:flex group-data-[collapsible=icon]:hidden!">
            {moreActions.length > 0 && (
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
                            aria-label={`More actions for ${name}`}
                          />
                        }
                      />
                    }
                  >
                    <IconMore aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent>More actions</TooltipContent>
                </Tooltip>
                <DropdownMenuContent className="w-44">
                  <ProjectMenuItems actions={moreActions} Item={DropdownMenuItem} />
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={projectId !== null ? `New mission in ${name}` : newMission.label}
                    render={newMission.link}
                  />
                }
              >
                <IconAdd aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>{newMission.label}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
      <CollapsibleContent className="group-data-[collapsible=icon]:hidden">
        {missions === 0 ? (
          <p className="py-1 pr-2 pl-2 text-caption text-sidebar-foreground/60">{emptyLabel}</p>
        ) : (
          <SidebarMenu className="mt-1">{children}</SidebarMenu>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
