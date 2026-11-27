import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconEmail2Check } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEmail2Check";
import { IconEmail2Unread } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEmail2Unread";
import { IconForkCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconForkCode";
import { IconHome } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconHome";
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import { IconMerged } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMerged";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconPullRequestClosedSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequestClosedSimple";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import {
  isMissionUnread,
  type PullRequest,
  type Mission,
  type MissionActivity,
  type WorkspacePullRequest,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Kbd } from "@chef/ui/components/kbd";
import { SidebarMenuSubButton, SidebarMenuSubItem, useSidebar } from "@chef/ui/components/sidebar";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link } from "@tanstack/react-router";
import {
  type ComponentType,
  Fragment,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { toast } from "sonner";

import { ArchiveMissionDialog, useArchiveMission } from "../features/archive-mission";
import { DeleteMissionDialog } from "../features/delete-mission";
import { RenameMissionDialog } from "../features/rename-mission";
import { desktop, useDesktopState } from "../shared/api";
import { changeRequestReference, forgeCopy } from "../shared/lib/forge-copy";
import {
  formatCompactRelativeTime,
  formatFullDate,
  useMinuteClock,
} from "../shared/lib/relative-time";
import {
  clickShortcutLabel,
  matchesClickShortcut,
  useKeybinds,
  usePullRequestStore,
  workspacesKey,
  type ClickShortcut,
} from "../shared/model";

type ActivityStatus = MissionActivity["status"];

const activityLabels: Record<ActivityStatus, string> = {
  preparing: "Agent starting",
  running: "Agent working",
  "awaiting-approval": "Waiting for your approval",
};

const pullRequestStates: Record<
  PullRequest["state"],
  { label: string; color: string; Icon: typeof IconPullRequest }
> = {
  open: { label: "Open", color: "text-diff-added-foreground", Icon: IconPullRequest },
  draft: { label: "Draft", color: "text-sidebar-foreground/50", Icon: IconPullRequest },
  merged: { label: "Merged", color: "text-sidebar-primary", Icon: IconMerged },
  closed: {
    label: "Closed",
    color: "text-sidebar-foreground/50",
    Icon: IconPullRequestClosedSimple,
  },
};

const statusChangeFade =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

function ActivityIndicator({ status }: { status: ActivityStatus | undefined }) {
  const [statusAtMount] = useState(status);
  const fade = status === statusAtMount ? "" : statusChangeFade;

  if (!status) return null;

  return (
    <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
      {status === "awaiting-approval" ? (
        <span key="approval" className={`size-2 rounded-full bg-sidebar-primary ${fade}`} />
      ) : (
        <span key="working" className={`flex text-sidebar-foreground/70 ${fade}`}>
          <span className="flex motion-reduce:hidden">
            <Spinner className="size-3.5" />
          </span>
          <IconLoader className="hidden size-3.5 motion-reduce:block" />
        </span>
      )}
    </span>
  );
}

type FoundPullRequest = PullRequest & { provider: WorkspacePullRequest["provider"] };

function useFoundPullRequests(mission: Mission): ReadonlyArray<FoundPullRequest> {
  const workspaces = workspacesKey(mission);
  const load = usePullRequestStore((store) => store.missions[mission.id]);
  const stale = !load || load.workspaces !== workspaces || load.stale;

  useEffect(() => {
    if (workspaces && stale) usePullRequestStore.getState().load(mission.id, workspaces);
  }, [mission.id, workspaces, stale]);

  if (load?.workspaces !== workspaces) return [];

  return (
    load.pullRequests?.flatMap((entry) =>
      entry.result.status === "found"
        ? [{ ...entry.result.pullRequest, provider: entry.provider }]
        : [],
    ) ?? []
  );
}

function PullRequestIcon({ pullRequests }: { pullRequests: ReadonlyArray<FoundPullRequest> }) {
  const [first] = pullRequests;

  if (!first) return null;
  const { color, Icon } = pullRequestStates[first.state];

  return (
    <Tooltip>
      <TooltipTrigger
        render={<span aria-hidden="true" className="flex size-3.5 shrink-0 items-center" />}
      >
        <Icon key={first.state} className={`size-3.5 ${color} ${statusChangeFade}`} />
      </TooltipTrigger>
      <TooltipContent side="right">
        <div className="space-y-0.5">
          {pullRequests.map((pullRequest) => (
            <p key={pullRequest.url}>
              {`${changeRequestReference(pullRequest.provider, pullRequest.number)} ${pullRequest.title} · ${pullRequestStates[pullRequest.state].label}`}
            </p>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

type MissionMenuAction = {
  label: string;
  Icon: typeof IconArchive;
  separated?: boolean;
  destructive?: boolean;
  onSelect(event: MouseEvent): void;
  onContextMenu?(event: MouseEvent): void;
};

function modifierClick(shortcut: ClickShortcut, normal: () => void, quick: () => void) {
  return {
    onClick: (event: MouseEvent) => (matchesClickShortcut(event, shortcut) ? quick() : normal()),
    onContextMenu: (event: MouseEvent) => {
      const macControlClick =
        shortcut.includes("ctrl") && event.button === 0 && matchesClickShortcut(event, shortcut);

      if (!macControlClick) return;
      event.preventDefault();
      quick();
    },
  };
}

function MissionMenuItems({
  actions,
  Item,
  Separator,
}: {
  actions: ReadonlyArray<MissionMenuAction>;
  Item: ComponentType<{
    variant?: "default" | "destructive";
    onClick?: (event: MouseEvent) => void;
    onContextMenu?: (event: MouseEvent) => void;
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}) {
  return actions.map(({ label, Icon, separated, destructive, onSelect, onContextMenu }) => (
    <Fragment key={label}>
      {separated && <Separator />}
      <Item
        variant={destructive ? "destructive" : "default"}
        onClick={onSelect}
        onContextMenu={onContextMenu}
      >
        <Icon aria-hidden="true" />
        {label}
      </Item>
    </Fragment>
  ));
}

export function MissionNavigationItem({
  mission,
  activity,
  current,
  projectLabel,
}: {
  mission: Mission;
  activity: ActivityStatus | undefined;
  current: boolean;
  // SAFETY: a list mixing Missions of several Projects names each one's Project here, in place of its branch.
  projectLabel?: string;
}) {
  const { setOpenMobile } = useSidebar();
  const descriptionId = useId();
  const pullRequests = useFoundPullRequests(mission);
  const now = useMinuteClock();
  const [dialog, setDialog] = useState<"rename" | "archive" | "delete" | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const { view } = useDesktopState();
  const { keybinds } = useKeybinds();
  const { archive } = useArchiveMission(mission);
  const archiveClick = modifierClick(
    keybinds.quickArchive,
    () => setDialog("archive"),
    () => void archive(),
  );

  const unread = isMissionUnread(mission, view.status === "ready" ? view.snapshot.threads : []);
  const showUnread = unread && !current;
  const [workspace, ...otherWorkspaces] = mission.workspaces;
  const branch = workspace ? (workspace.branch ?? "Detached HEAD") : undefined;
  const description = [
    projectLabel,
    showUnread && "Unread",
    activity && activityLabels[activity],
    branch &&
      `${workspace?.branch ? `Branch ${branch}` : branch}${otherWorkspaces.length > 0 ? ` and ${otherWorkspaces.length} more ${otherWorkspaces.length === 1 ? "repository" : "repositories"}` : ""} in ${mission.mode === "checkout" ? "your existing checkout" : "a worktree"}`,
    ...pullRequests.map(
      (pullRequest) =>
        `${forgeCopy(pullRequest.provider).Request} ${changeRequestReference(pullRequest.provider, pullRequest.number)} ${pullRequestStates[pullRequest.state].label.toLowerCase()}`,
    ),
    `Last activity ${formatFullDate(mission.lastActivityAt)}`,
  ]
    .filter(Boolean)
    .join(". ");

  const actions: ReadonlyArray<MissionMenuAction> = [
    { label: "Rename", Icon: IconPencil, onSelect: () => setDialog("rename") },
    {
      label: unread ? "Mark as read" : "Mark as unread",
      Icon: unread ? IconEmail2Check : IconEmail2Unread,
      onSelect: () =>
        void desktop
          .navigate({ type: "set-mission-read", missionId: mission.id, read: unread })
          .catch(() =>
            toast.error(
              unread
                ? "Couldn't mark the mission as read."
                : "Couldn't mark the mission as unread.",
            ),
          ),
    },
    {
      label: "Archive",
      Icon: IconArchive,
      separated: true,
      onSelect: archiveClick.onClick,
      onContextMenu: archiveClick.onContextMenu,
    },
    { label: "Delete", Icon: IconTrashCan, destructive: true, onSelect: () => setDialog("delete") },
  ];

  return (
    <SidebarMenuSubItem data-menu-open={dropdownOpen || contextMenuOpen ? "" : undefined}>
      <ContextMenu onOpenChange={setContextMenuOpen}>
        <SidebarMenuSubButton
          size="sm"
          isActive={current}
          aria-describedby={descriptionId}
          render={
            <ContextMenuTrigger
              render={
                <Link
                  to="/missions/$missionId"
                  params={{ missionId: mission.id }}
                  aria-current={current ? "page" : undefined}
                  onClick={() => setOpenMobile(false)}
                />
              }
            />
          }
        >
          {pullRequests.length > 0 ? (
            <PullRequestIcon pullRequests={pullRequests} />
          ) : (
            <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center">
              {workspace &&
                (mission.mode === "checkout" ? (
                  <IconHome className="size-3.5" />
                ) : (
                  <IconForkCode className="size-3.5" />
                ))}
            </span>
          )}
          <span
            className={
              showUnread ? "min-w-0 flex-auto truncate font-medium" : "min-w-0 flex-auto truncate"
            }
          >
            {mission.name}
          </span>
          {(projectLabel ?? branch) && (
            <span
              aria-hidden="true"
              className={
                projectLabel
                  ? "max-w-2/5 min-w-0 shrink-0 truncate text-sidebar-foreground/60"
                  : "max-w-2/5 min-w-0 shrink-1000 truncate text-sidebar-foreground/60"
              }
            >
              {projectLabel ??
                (otherWorkspaces.length > 0 ? `${branch} +${otherWorkspaces.length}` : branch)}
            </span>
          )}
          <span
            aria-hidden="true"
            className="flex shrink-0 items-center justify-end gap-1.5 text-sidebar-foreground/60 tabular-nums group-focus-within/menu-sub-item:invisible group-focus-within/menu-sub-item:w-12 group-hover/menu-sub-item:invisible group-hover/menu-sub-item:w-12 group-data-menu-open/menu-sub-item:invisible group-data-menu-open/menu-sub-item:w-12"
          >
            <ActivityIndicator status={activity} />
            {showUnread && <span className="size-1.5 shrink-0 rounded-full bg-sidebar-primary" />}
            {!activity && (
              <time dateTime={mission.lastActivityAt}>
                {formatCompactRelativeTime(mission.lastActivityAt, now)}
              </time>
            )}
          </span>
        </SidebarMenuSubButton>
        <ContextMenuContent>
          <MissionMenuItems
            actions={actions}
            Item={ContextMenuItem}
            Separator={ContextMenuSeparator}
          />
        </ContextMenuContent>
      </ContextMenu>
      <span id={descriptionId} hidden>
        {description}
      </span>
      <div className="absolute top-0.5 right-1 hidden items-center gap-0.5 group-focus-within/menu-sub-item:flex group-hover/menu-sub-item:flex group-data-menu-open/menu-sub-item:flex">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Archive ${mission.name}`}
                {...archiveClick}
              />
            }
          >
            <IconArchive aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>
            Archive · <Kbd>{clickShortcutLabel(keybinds.quickArchive)}</Kbd> skips confirmation
          </TooltipContent>
        </Tooltip>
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
                      aria-label={`More actions for ${mission.name}`}
                    />
                  }
                />
              }
            >
              <IconDotGrid1x3Horizontal aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>More actions</TooltipContent>
          </Tooltip>
          <DropdownMenuContent className="w-44">
            <MissionMenuItems
              actions={actions}
              Item={DropdownMenuItem}
              Separator={DropdownMenuSeparator}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <RenameMissionDialog
        mission={mission}
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
      />
      <ArchiveMissionDialog
        mission={mission}
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
      />
      <DeleteMissionDialog
        mission={mission}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
      />
    </SidebarMenuSubItem>
  );
}
