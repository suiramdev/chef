import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { botAvatar, type Bot, type Mission, type WorkspacePullRequest } from "@chef/domain";
import type { SpeckState } from "@chef/ui/components/speck";

import { useDesktopState } from "../shared/api";
import { useMinuteClock } from "../shared/lib/relative-time";
import { MissionBadges } from "../shared/plugins";
import {
  MissionHoverCardView,
  PullRequestStateView,
  WorkspaceRowView,
} from "./MissionHoverCardView";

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

  return (
    <MissionHoverCardView
      name={mission.name}
      state={state}
      elapsed={formatCompactRelativeTime(mission.lastActivityAt, now)}
      badges={<MissionBadges mission={mission} />}
      ownerName={owner?.name}
      ownerAvatar={owner && botAvatar(owner)}
    >
      {workspaces.length > 0
        ? workspaces.map(({ repository, workspace, pullRequest }) => {
            const request =
              pullRequest?.result.status === "found" ? pullRequest.result.pullRequest : null;

            return (
              <li key={workspace.repositoryId}>
                <WorkspaceRowView
                  repository={repository}
                  branch={workspace.branch}
                  url={request?.url}
                  pullRequest={
                    request ? (
                      <PullRequestStateView
                        reference={`${forgeCopy(pullRequest?.provider ?? null).sigil}${request.number}`}
                        state={request.state}
                        mergeable={request.mergeable}
                      />
                    ) : undefined
                  }
                />
              </li>
            );
          })
        : undefined}
    </MissionHoverCardView>
  );
}
