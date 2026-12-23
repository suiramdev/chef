import { IconArrowUndoUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUndoUp";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { Mission } from "@chef/domain";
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
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { useUnarchiveMission } from "../features/archive-mission";
import { DeleteMissionDialog } from "../features/delete-mission";
import { busyMissionIds, type DesktopView, useDesktopState } from "../shared/api";
import { PruneAllArchived } from "./PruneAllArchived";
import { InServer, listedServers } from "./ServerScope";
import { useSidebarSelection } from "./sidebar-selection";
import { SelectionMenuItems } from "./SidebarSelection";

type ArchivedMission = { mission: Mission; projectName: string; archivedAt: string };

function archivedMissions(
  snapshots: ReadonlyArray<Extract<DesktopView, { status: "ready" }>["snapshot"]>,
): ReadonlyArray<ArchivedMission> {
  return snapshots
    .flatMap(({ missions, projects }) => {
      const names = new Map(
        projects.flatMap((project) =>
          project.archivedAt === null ? [[project.id, project.name] as const] : [],
        ),
      );

      return missions.flatMap((mission) => {
        const projectName =
          mission.projectId === null ? "No project" : names.get(mission.projectId);

        return mission.archivedAt === null || projectName === undefined
          ? []
          : [{ mission, projectName, archivedAt: mission.archivedAt }];
      });
    })
    .toSorted((left, right) => right.archivedAt.localeCompare(left.archivedAt));
}

export function ArchivedMissions({ view }: { view: DesktopView }) {
  const { servers } = useDesktopState();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [open, setOpen] = useState(false);

  if (view.status !== "ready") return null;

  const snapshots = [
    view.snapshot,
    ...listedServers(servers).flatMap((server) => (server.snapshot ? [server.snapshot] : [])),
  ];

  const archived = archivedMissions(snapshots);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={
        <nav
          aria-label="Archived missions"
          className="flex max-h-1/2 shrink-0 flex-col group-data-[collapsible=icon]:hidden"
        />
      }
    >
      <div className="relative shrink-0 p-2">
        <SidebarGroupLabel
          className="group/archived-trigger h-7 w-full"
          render={<CollapsibleTrigger />}
        >
          Archived
          <span aria-hidden="true" className="tabular-nums">
            {archived.length}
          </span>
          <IconChevronRight
            aria-hidden="true"
            className="ml-auto size-1.5! text-sidebar-foreground transition-transform group-data-panel-open/archived-trigger:rotate-90 motion-reduce:transition-none"
          />
        </SidebarGroupLabel>
        <PruneAllArchived
          missions={archived.map(({ mission }) => mission)}
          busy={busyMissionIds(snapshots)}
        />
      </div>
      <CollapsibleContent className="flex min-h-0 flex-col">
        <ScrollArea className="flex min-h-0 flex-col">
          <div className="px-2 pt-0.5 pb-2">
            {archived.length === 0 ? (
              <p className="px-2 py-1 text-xs text-sidebar-foreground/60">No archived missions</p>
            ) : (
              <SidebarMenu aria-label="Archived missions">
                {archived.map(({ mission, projectName }) => (
                  <InServer key={mission.id} id={mission.id}>
                    <ArchivedMissionItem
                      mission={mission}
                      projectName={projectName}
                      current={pathname === `/missions/${mission.id}`}
                    />
                  </InServer>
                ))}
              </SidebarMenu>
            )}
          </div>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  );
}

function ArchivedMissionItem({
  mission,
  projectName,
  current,
}: {
  mission: Mission;
  projectName: string;
  current: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  const { server } = useDesktopState();
  const { selected, bulk } = useSidebarSelection(`archived:${mission.id}`);
  const { unarchive, pending } = useUnarchiveMission(mission);
  const [deleting, setDeleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <SidebarMenuItem className="group/archived-row" data-menu-open={menuOpen ? "" : undefined}>
      <ContextMenu onOpenChange={setMenuOpen}>
        <SidebarMenuButton
          size="sm"
          isActive={current}
          isSelected={selected}
          title={[mission.name, projectName, server?.name].filter(Boolean).join(" · ")}
          render={
            <ContextMenuTrigger
              render={
                <Link
                  to="/missions/$missionId"
                  params={{ missionId: mission.id }}
                  aria-current={current ? "page" : undefined}
                  data-selection-key={`archived:${mission.id}`}
                  aria-label={mission.name}
                  aria-description={selected ? "Selected" : undefined}
                  onClick={() => setOpenMobile(false)}
                />
              }
            />
          }
        >
          <span className="min-w-0 flex-1 truncate">{mission.name}</span>
          <span
            aria-hidden="true"
            className="shrink-0 group-focus-within/archived-row:w-12 group-hover/archived-row:w-12 group-data-menu-open/archived-row:w-12"
          />
        </SidebarMenuButton>
        <ContextMenuContent>
          {bulk ? (
            <SelectionMenuItems />
          ) : (
            <>
              <ContextMenuItem disabled={pending} onClick={() => void unarchive()}>
                <IconArrowUndoUp aria-hidden="true" />
                Unarchive
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant="destructive"
                disabled={pending}
                onClick={() => setDeleting(true)}
              >
                <IconTrashCan aria-hidden="true" />
                Delete permanently
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      <div className="absolute top-0.5 right-1 flex items-center gap-0.5 opacity-0 group-focus-within/archived-row:opacity-100 group-hover/archived-row:opacity-100 group-data-menu-open/archived-row:opacity-100">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Unarchive ${mission.name}`}
                disabled={pending}
                onClick={() => void unarchive()}
              />
            }
          >
            <IconArrowUndoUp aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Unarchive</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${mission.name}`}
                disabled={pending}
                onClick={() => setDeleting(true)}
              />
            }
          >
            <IconTrashCan aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Delete permanently</TooltipContent>
        </Tooltip>
      </div>
      <DeleteMissionDialog mission={mission} open={deleting} onOpenChange={setDeleting} />
    </SidebarMenuItem>
  );
}
