import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import { IconMerged } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMerged";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconPullRequestClosedSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequestClosedSimple";
import type { PullRequest, Thread, ThreadActivity } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { SidebarMenuSubButton, SidebarMenuSubItem, useSidebar } from "@chef/ui/components/sidebar";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";

import { usePullRequestStore, workspacesKey } from "../shared/model";

type ActivityStatus = ThreadActivity["status"];

const activityLabels: Record<ActivityStatus, string> = {
  preparing: "Agent starting",
  running: "Agent working",
  "awaiting-approval": "Waiting for your approval",
};

const pullRequestStates: Record<
  PullRequest["state"],
  { label: string; variant: "default" | "secondary" | "outline"; Icon: typeof IconPullRequest }
> = {
  open: { label: "Open", variant: "secondary", Icon: IconPullRequest },
  draft: { label: "Draft", variant: "outline", Icon: IconPullRequest },
  merged: { label: "Merged", variant: "default", Icon: IconMerged },
  closed: { label: "Closed", variant: "outline", Icon: IconPullRequestClosedSimple },
};

const statusChangeFade =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

function ActivityIndicator({ status }: { status: ActivityStatus | undefined }) {
  const [statusAtMount] = useState(status);
  const fade = status === statusAtMount ? "" : statusChangeFade;

  return (
    <span aria-hidden="true" className="flex h-4 w-3.5 shrink-0 items-center justify-center">
      {status === "awaiting-approval" ? (
        <span key="approval" className={`size-2 rounded-full bg-sidebar-primary ${fade}`} />
      ) : status ? (
        <span key="working" className={`flex text-sidebar-foreground/70 ${fade}`}>
          <span className="flex motion-reduce:hidden">
            <Spinner className="size-3.5" />
          </span>
          <IconLoader className="hidden size-3.5 motion-reduce:block" />
        </span>
      ) : null}
    </span>
  );
}

function useFoundPullRequests(thread: Thread): ReadonlyArray<PullRequest> {
  const workspaces = workspacesKey(thread);
  const load = usePullRequestStore((store) => store.threads[thread.id]);
  const stale = !load || load.workspaces !== workspaces || load.stale;

  useEffect(() => {
    if (workspaces && stale) usePullRequestStore.getState().load(thread.id, workspaces);
  }, [thread.id, workspaces, stale]);

  if (load?.workspaces !== workspaces) return [];

  return (
    load.pullRequests?.flatMap((entry) =>
      entry.result.status === "found" ? [entry.result.pullRequest] : [],
    ) ?? []
  );
}

function PullRequestBadge({ pullRequests }: { pullRequests: ReadonlyArray<PullRequest> }) {
  const [first, ...others] = pullRequests;

  if (!first) return null;
  const { variant, Icon } = pullRequestStates[first.state];

  return (
    <Tooltip>
      <TooltipTrigger render={<Badge variant={variant} aria-hidden="true" />}>
        <Icon data-icon="inline-start" />
        {others.length > 0 ? `#${first.number} +${others.length}` : `#${first.number}`}
      </TooltipTrigger>
      <TooltipContent side="right">
        <div className="space-y-0.5">
          {pullRequests.map((pullRequest) => (
            <p key={pullRequest.url}>
              {`#${pullRequest.number} ${pullRequest.title} · ${pullRequestStates[pullRequest.state].label}`}
            </p>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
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
  const [workspace, ...otherWorkspaces] = thread.workspaces;
  const branch = workspace ? (workspace.branch ?? "Detached HEAD") : undefined;
  const description = [
    activity && activityLabels[activity],
    branch &&
      `${workspace?.branch ? `Branch ${branch}` : branch}${otherWorkspaces.length > 0 ? ` and ${otherWorkspaces.length} more ${otherWorkspaces.length === 1 ? "repository" : "repositories"}` : ""} in ${thread.mode === "checkout" ? "your existing checkout" : "a worktree"}`,
    ...pullRequests.map(
      (pullRequest) =>
        `Pull request #${pullRequest.number} ${pullRequestStates[pullRequest.state].label.toLowerCase()}`,
    ),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        size="sm"
        isActive={current}
        className="h-auto min-h-7 py-1"
        aria-describedby={description ? descriptionId : undefined}
        render={
          <Link
            to="/threads/$threadId"
            params={{ threadId: thread.id }}
            aria-current={current ? "page" : undefined}
            onClick={() => setOpenMobile(false)}
          />
        }
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <ActivityIndicator status={activity} />
            <span className="truncate">{thread.name}</span>
          </span>
          {branch && (
            <span
              aria-hidden="true"
              className="flex min-w-0 items-center gap-1 pl-5 text-sidebar-foreground/70"
            >
              <IconBranch className="size-3 shrink-0" />
              <span className="truncate">{branch}</span>
              {otherWorkspaces.length > 0 && (
                <span className="shrink-0">{`+${otherWorkspaces.length}`}</span>
              )}
              {thread.mode === "checkout" && <span className="shrink-0">· checkout</span>}
            </span>
          )}
        </span>
        {pullRequests.length > 0 && <PullRequestBadge pullRequests={pullRequests} />}
      </SidebarMenuSubButton>
      {description && (
        <span id={descriptionId} hidden>
          {description}
        </span>
      )}
    </SidebarMenuSubItem>
  );
}
