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
  isThreadUnread,
  type PullRequest,
  type Thread,
  type ThreadActivity,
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
import { SidebarMenuSubButton, SidebarMenuSubItem, useSidebar } from "@chef/ui/components/sidebar";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link } from "@tanstack/react-router";
import { type ComponentType, Fragment, type ReactNode, useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { ArchiveThreadDialog } from "../features/archive-thread";
import { DeleteThreadDialog } from "../features/delete-thread";
import { RenameThreadDialog } from "../features/rename-thread";
import { desktop } from "../shared/api";
import { changeRequestReference, forgeCopy } from "../shared/lib/forge-copy";
import {
  formatCompactRelativeTime,
  formatFullDate,
  useMinuteClock,
} from "../shared/lib/relative-time";
import { usePullRequestStore, workspacesKey } from "../shared/model";

type ActivityStatus = ThreadActivity["status"];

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

function useFoundPullRequests(thread: Thread): ReadonlyArray<FoundPullRequest> {
  const workspaces = workspacesKey(thread);
  const load = usePullRequestStore((store) => store.threads[thread.id]);
  const stale = !load || load.workspaces !== workspaces || load.stale;

  useEffect(() => {
    if (workspaces && stale) usePullRequestStore.getState().load(thread.id, workspaces);
  }, [thread.id, workspaces, stale]);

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

type ThreadMenuAction = {
  label: string;
  Icon: typeof IconArchive;
  separated?: boolean;
  destructive?: boolean;
  onSelect(): void;
};

function ThreadMenuItems({
  actions,
  Item,
  Separator,
}: {
  actions: ReadonlyArray<ThreadMenuAction>;
  Item: ComponentType<{
    variant?: "default" | "destructive";
    onClick?: () => void;
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}) {
  return actions.map(({ label, Icon, separated, destructive, onSelect }) => (
    <Fragment key={label}>
      {separated && <Separator />}
      <Item variant={destructive ? "destructive" : "default"} onClick={onSelect}>
        <Icon aria-hidden="true" />
        {label}
      </Item>
    </Fragment>
  ));
}

export function ThreadNavigationItem({
  thread,
  activity,
  current,
}: {
  thread: Thread;
  activity: ActivityStatus | undefined;
  current: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  const descriptionId = useId();
  const pullRequests = useFoundPullRequests(thread);
  const now = useMinuteClock();
  const [dialog, setDialog] = useState<"rename" | "archive" | "delete" | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const unread = isThreadUnread(thread);
  const showUnread = unread && !current;
  const [workspace, ...otherWorkspaces] = thread.workspaces;
  const branch = workspace ? (workspace.branch ?? "Detached HEAD") : undefined;
  const description = [
    showUnread && "Unread",
    activity && activityLabels[activity],
    branch &&
      `${workspace?.branch ? `Branch ${branch}` : branch}${otherWorkspaces.length > 0 ? ` and ${otherWorkspaces.length} more ${otherWorkspaces.length === 1 ? "repository" : "repositories"}` : ""} in ${thread.mode === "checkout" ? "your existing checkout" : "a worktree"}`,
    ...pullRequests.map(
      (pullRequest) =>
        `${forgeCopy(pullRequest.provider).Request} ${changeRequestReference(pullRequest.provider, pullRequest.number)} ${pullRequestStates[pullRequest.state].label.toLowerCase()}`,
    ),
    `Last activity ${formatFullDate(thread.lastActivityAt)}`,
  ]
    .filter(Boolean)
    .join(". ");

  const actions: ReadonlyArray<ThreadMenuAction> = [
    { label: "Rename", Icon: IconPencil, onSelect: () => setDialog("rename") },
    {
      label: unread ? "Mark as read" : "Mark as unread",
      Icon: unread ? IconEmail2Check : IconEmail2Unread,
      onSelect: () =>
        void desktop
          .request({ type: "set-thread-read", threadId: thread.id, read: unread })
          .catch(() =>
            toast.error(
              unread ? "Couldn't mark the thread as read." : "Couldn't mark the thread as unread.",
            ),
          ),
    },
    { label: "Archive", Icon: IconArchive, separated: true, onSelect: () => setDialog("archive") },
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
                  to="/threads/$threadId"
                  params={{ threadId: thread.id }}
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
                (thread.mode === "checkout" ? (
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
            {thread.name}
          </span>
          {branch && (
            <span
              aria-hidden="true"
              className="max-w-2/5 min-w-0 shrink-1000 truncate text-sidebar-foreground/60"
            >
              {otherWorkspaces.length > 0 ? `${branch} +${otherWorkspaces.length}` : branch}
            </span>
          )}
          <span
            aria-hidden="true"
            className="flex shrink-0 items-center justify-end gap-1.5 text-sidebar-foreground/60 tabular-nums group-focus-within/menu-sub-item:invisible group-focus-within/menu-sub-item:w-12 group-hover/menu-sub-item:invisible group-hover/menu-sub-item:w-12 group-data-menu-open/menu-sub-item:invisible group-data-menu-open/menu-sub-item:w-12"
          >
            <ActivityIndicator status={activity} />
            {showUnread && <span className="size-1.5 shrink-0 rounded-full bg-sidebar-primary" />}
            {!activity && (
              <time dateTime={thread.lastActivityAt}>
                {formatCompactRelativeTime(thread.lastActivityAt, now)}
              </time>
            )}
          </span>
        </SidebarMenuSubButton>
        <ContextMenuContent>
          <ThreadMenuItems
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
                aria-label={`Archive ${thread.name}`}
                onClick={() => setDialog("archive")}
              />
            }
          >
            <IconArchive aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Archive</TooltipContent>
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
                      aria-label={`More actions for ${thread.name}`}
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
            <ThreadMenuItems
              actions={actions}
              Item={DropdownMenuItem}
              Separator={DropdownMenuSeparator}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <RenameThreadDialog
        thread={thread}
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
      />
      <ArchiveThreadDialog
        thread={thread}
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
      />
      <DeleteThreadDialog
        thread={thread}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
      />
    </SidebarMenuSubItem>
  );
}
