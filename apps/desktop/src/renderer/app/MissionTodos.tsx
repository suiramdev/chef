import { IconCheckCircle2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckCircle2";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import { IconClock } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClock";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconMerged } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMerged";
import { IconPullRequestClosedSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequestClosedSimple";
import type { Mission, WorkspaceChanges, WorkspacePullRequest } from "@chef/domain";
import { useEffect, useState } from "react";

import { desktop, useDesktopState } from "../shared/api";
import { missionMeta, missionTodos, type TodoKind } from "./mission-todos";

const icons: Record<TodoKind, { Icon: typeof IconCheckCircle2; color: string }> = {
  failed: { Icon: IconCircleX, color: "text-diff-removed-foreground" },
  attention: { Icon: IconExclamationTriangle, color: "text-diff-modified-foreground" },
  waiting: { Icon: IconClock, color: "opacity-70" },
  ready: { Icon: IconCheckCircle2, color: "text-diff-added-foreground" },
  merged: { Icon: IconMerged, color: "text-sidebar-primary" },
  closed: { Icon: IconPullRequestClosedSimple, color: "text-diff-removed-foreground" },
};

function useWorkspaceChanges(mission: Mission) {
  const [changes, setChanges] = useState<Partial<Record<string, WorkspaceChanges>>>({});

  useEffect(() => {
    let current = true;

    for (const { repositoryId } of mission.workspaces)
      void desktop.workspaceChanges(mission.id, repositoryId).then(
        (read) => {
          if (current) setChanges((previous) => ({ ...previous, [repositoryId]: read }));
        },
        () => undefined,
      );

    return () => {
      current = false;
    };
  }, [mission.id, mission.workspaces]);

  return changes;
}

export function MissionTodos({
  mission,
  summary,
  pullRequests,
}: {
  mission: Mission;
  summary: string;
  pullRequests: ReadonlyArray<WorkspacePullRequest>;
}) {
  const changes = useWorkspaceChanges(mission);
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
    changes: changes[workspace.repositoryId],
  }));

  const todos = missionTodos(workspaces);
  const meta = missionMeta(mission, workspaces);

  return (
    <span className="flex w-72 flex-col">
      <span className="font-medium">{mission.name}</span>
      <span className="opacity-70">{summary}</span>
      {todos.length > 0 && (
        <ul
          aria-label="To do"
          className="mt-2 flex flex-col gap-1 border-t border-background/15 pt-2"
        >
          {todos.map(({ kind, label, detail }) => {
            const { Icon, color } = icons[kind];

            return (
              <li key={`${label}:${detail}`} className="flex items-center gap-2">
                <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${color}`} />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {detail && <span className="shrink-0 opacity-70">{detail}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {meta && <span className="mt-2 opacity-70">{meta}</span>}
    </span>
  );
}
