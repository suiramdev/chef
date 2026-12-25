import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import {
  botAvatar,
  type Bot,
  type Mission,
  type PullRequest,
  type WorkspacePullRequest,
} from "@chef/domain";
import { Speck, type SpeckState } from "@chef/ui/components/speck";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconRepository } from "@pixilui/icons/react/repository";

import { useDesktopState } from "../shared/api";
import { useMinuteClock } from "../shared/lib/relative-time";
import { AgentAvatarBadge } from "../shared/ui/agent-avatar";
import { pullRequestLook } from "./pull-request-state";

type WorkspaceEntry = {
  repository: string;
  workspace: Mission["workspaces"][number];
  pullRequest: WorkspacePullRequest | undefined;
};

function PullRequestState({
  provider,
  request,
}: {
  provider: WorkspacePullRequest["provider"];
  request: PullRequest;
}) {
  const { label, color, Icon } = pullRequestLook(request);

  return (
    <span className={`flex shrink-0 items-center gap-1 ${color}`}>
      <Icon aria-hidden="true" className="size-3.5" />
      {forgeCopy(provider).sigil}
      {request.number} {label.toLowerCase()}
    </span>
  );
}

function WorkspaceRow({ repository, workspace, pullRequest }: WorkspaceEntry) {
  const request = pullRequest?.result.status === "found" ? pullRequest.result.pullRequest : null;
  const details = (
    <>
      <IconRepository
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{repository}</span>
          {request ? (
            <PullRequestState provider={pullRequest?.provider ?? null} request={request} />
          ) : (
            workspace.branch && <span className="shrink-0 text-muted-foreground">no PR yet</span>
          )}
        </span>
        <span className="truncate text-muted-foreground">
          {workspace.branch ?? "Current checkout"}
        </span>
      </span>
    </>
  );

  if (!request) return <div className="flex items-start gap-2 px-1.5 py-1">{details}</div>;

  return (
    <a
      href={request.url}
      target="_blank"
      rel="noreferrer"
      className="flex items-start gap-2 rounded-md px-1.5 py-1 outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      {details}
      <IconArrowUpRight
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
      />
    </a>
  );
}

const statusWords: Record<SpeckState, string> = {
  idle: "Idle",
  busy: "Working",
  unread: "Finished since you last looked",
  attention: "Waiting for your approval",
};

export function MissionHoverCard({
  mission,
  state,
  owner,
  pullRequests,
}: {
  mission: Mission;
  state: SpeckState;
  owner: Pick<Bot, "id" | "name" | "avatar"> | undefined;
  pullRequests: ReadonlyArray<WorkspacePullRequest>;
}) {
  const now = useMinuteClock();
  const { view } = useDesktopState();
  const repositories =
    view.status === "ready"
      ? (view.snapshot.projects.find((project) => project.id === mission.projectId)?.repositories ??
        [])
      : [];

  const workspaces = mission.workspaces.map((workspace) => ({
    repository:
      repositories.find((repository) => repository.id === workspace.repositoryId)?.name ??
      "Repository",
    workspace,
    pullRequest: pullRequests.find((entry) => entry.repositoryId === workspace.repositoryId),
  }));

  const elapsed = formatCompactRelativeTime(mission.lastActivityAt, now);
  const tone =
    state === "attention"
      ? "min-w-0 truncate font-medium text-diff-modified-foreground"
      : state === "unread"
        ? "min-w-0 truncate font-medium text-foreground"
        : "min-w-0 truncate";

  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Speck state={state} />
        <span className={tone}>{statusWords[state]}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          {elapsed === "now" ? "now" : `${elapsed} ago`}
        </span>
      </p>
      <p className="line-clamp-2 font-medium">{mission.name}</p>
      {workspaces.length > 0 && (
        <ul aria-label="Repositories" className="-mx-1.5 flex flex-col text-xs">
          {workspaces.map((workspace) => (
            <li key={workspace.workspace.repositoryId}>
              <WorkspaceRow {...workspace} />
            </li>
          ))}
        </ul>
      )}
      {owner && (
        <p className="flex items-center gap-1.5 text-xs">
          <AgentAvatarBadge avatar={botAvatar(owner)} className="size-4" />
          {owner.name}
        </p>
      )}
    </div>
  );
}
