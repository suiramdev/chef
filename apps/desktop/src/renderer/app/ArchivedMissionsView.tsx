import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@chef/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconUndo } from "@pixilui/icons/react/undo";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";

export function ArchivedMissionsView({
  open,
  onOpenChange,
  count,
  prune,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  count: number;
  prune: ReactNode;
  children: ReactNode;
}) {
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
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
            {count}
          </span>
          <IconForward aria-hidden="true" className="ml-auto size-2! text-sidebar-foreground" />
        </SidebarGroupLabel>
        {prune}
      </div>
      <CollapsibleContent className="flex min-h-0 flex-col">
        <ScrollArea className="flex min-h-0 flex-col">
          <div className="px-2 pt-0.5 pb-2">
            {count === 0 ? (
              <p className="px-2 py-1 text-caption text-sidebar-foreground/60">
                No archived missions
              </p>
            ) : (
              <SidebarMenu aria-label="Archived missions">{children}</SidebarMenu>
            )}
          </div>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ArchivedMissionItemView({
  missionId,
  name,
  title,
  current,
  selected,
  pending,
  badges,
  badgesId,
  contextMenu,
  renderMoreActions,
  dialog,
  onOpen,
  onUnarchive,
  onDelete,
}: {
  missionId: string;
  name: string;
  title: string;
  current: boolean;
  selected: boolean;
  pending: boolean;
  badges?: ReactNode;
  badgesId?: string;
  contextMenu: ReactNode;
  renderMoreActions?(onOpenChange: (open: boolean) => void): ReactNode;
  dialog?: ReactNode;
  onOpen(): void;
  onUnarchive(): void;
  onDelete(): void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const descriptionId = useId();
  const description = [selected && descriptionId, badgesId].filter(Boolean).join(" ");

  return (
    <SidebarMenuItem className="group/archived-row" data-menu-open={menuOpen ? "" : undefined}>
      <ContextMenu onOpenChange={setMenuOpen}>
        <SidebarMenuButton
          size="sm"
          isActive={current}
          isSelected={selected}
          title={title}
          render={
            <ContextMenuTrigger
              render={
                <Link
                  to="/missions/$missionId"
                  params={{ missionId }}
                  aria-current={current ? "page" : undefined}
                  data-selection-key={`archived:${missionId}`}
                  aria-label={name}
                  aria-describedby={description || undefined}
                  onClick={onOpen}
                />
              }
            />
          }
        >
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span aria-hidden="true" className="flex shrink-0">
            {badges}
          </span>
          <span
            aria-hidden="true"
            className={
              renderMoreActions
                ? "shrink-0 group-focus-within/archived-row:w-18 group-hover/archived-row:w-18 group-data-menu-open/archived-row:w-18"
                : "shrink-0 group-focus-within/archived-row:w-12 group-hover/archived-row:w-12 group-data-menu-open/archived-row:w-12"
            }
          />
        </SidebarMenuButton>
        <ContextMenuContent>{contextMenu}</ContextMenuContent>
      </ContextMenu>
      <span id={descriptionId} hidden>
        Selected
      </span>
      <div className="absolute top-0.5 right-1 flex items-center gap-0.5 opacity-0 group-focus-within/archived-row:opacity-100 group-hover/archived-row:opacity-100 group-data-menu-open/archived-row:opacity-100">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Unarchive ${name}`}
                disabled={pending}
                onClick={onUnarchive}
              />
            }
          >
            <IconUndo aria-hidden="true" />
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
                aria-label={`Delete ${name}`}
                disabled={pending}
                onClick={onDelete}
              />
            }
          >
            <IconDelete aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Delete permanently</TooltipContent>
        </Tooltip>
        {renderMoreActions?.(setMenuOpen)}
      </div>
      {dialog}
    </SidebarMenuItem>
  );
}
