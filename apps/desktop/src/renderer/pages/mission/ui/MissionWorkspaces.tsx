import { repositoryWebUrl } from "@chef/client-runtime/repository-web-url";
import type { Mission, Project } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { writeClipboard } from "../../../shared/lib/clipboard";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";
import { refreshMissionWorkspaces } from "../model/workspace-refresh";
import {
  FoldedWorkspaceView,
  MissionWorkspacesView,
  SingleWorkspaceView,
  WorkspacePathView,
} from "./MissionWorkspacesView";

export function MissionWorkspaces({
  mission,
  project,
}: {
  mission: Mission;
  project: Project | null;
}) {
  const { connectionLost } = useDesktopState();
  const { pullRequests } = useMissionPullRequests(mission);
  const repositories = project?.repositories ?? [];
  const [refresh, setRefresh] = useState(0);
  const forceRefresh = useRef(false);
  const [inspection, setInspection] = useState<{
    pending: boolean;
    error?: string;
    source?: "request" | "service";
  }>({ pending: true });

  useEffect(() => {
    if (connectionLost)
      setInspection((current) => (current.source === "service" ? { pending: false } : current));
  }, [connectionLost, inspection.source]);

  useEffect(() => {
    let current = true;
    const refreshing = refreshMissionWorkspaces(mission.id, forceRefresh.current);
    forceRefresh.current = false;

    if (!refreshing) {
      setInspection((state) => (state.pending ? { pending: false } : state));

      return;
    }

    setInspection({ pending: true });
    void refreshing.then(
      () => {
        if (current) setInspection({ pending: false });
      },
      (failure) => {
        if (current)
          setInspection({
            pending: false,
            error: userMessage(failure),
            source: failure instanceof RequestError ? "request" : "service",
          });
      },
    );

    return () => {
      current = false;
    };
  }, [mission.id, refresh]);

  const showError =
    Boolean(inspection.error) && (inspection.source === "request" || !connectionLost);

  return (
    <MissionWorkspacesView
      several={mission.workspaces.length !== 1}
      checkout={mission.mode === "checkout"}
      refreshing={inspection.pending}
      disabled={inspection.pending || connectionLost}
      error={showError ? inspection.error : undefined}
      source={inspection.source}
      onRefresh={() => {
        forceRefresh.current = true;
        setRefresh((value) => value + 1);
      }}
    >
      {mission.workspaces.map((workspace) => {
        const repository = repositories.find((item) => item.id === workspace.repositoryId);
        const found = pullRequests?.find(
          (entry) => entry.repositoryId === workspace.repositoryId,
        )?.result;

        const target =
          found?.status === "found"
            ? found.pullRequest.baseBranch
            : (repository?.baseBranch ?? null);

        const name = repository?.name ?? "Repository";
        const url = repository ? repositoryWebUrl(repository.remoteUrl) : null;
        const path = <WorkspacePath path={workspace.workspacePath} />;

        return mission.workspaces.length === 1 ? (
          <SingleWorkspaceView
            key={workspace.repositoryId}
            name={name}
            url={url}
            branch={workspace.branch}
            target={target}
            path={path}
          />
        ) : (
          <FoldedWorkspaceView
            key={workspace.repositoryId}
            name={name}
            branch={workspace.branch}
            target={target}
            path={path}
          />
        );
      })}
    </MissionWorkspacesView>
  );
}

function WorkspacePath({ path }: { path: string }) {
  const { server } = useDesktopState();
  const folder = desktop.folderLabel();
  const copy = () =>
    void writeClipboard(path).then(
      () => toast.success("Path copied."),
      () => toast.error("Couldn't copy the path."),
    );

  const show = () =>
    void desktop.showInFolder(path).catch((cause: unknown) => toast.error(userMessage(cause)));

  return (
    <WorkspacePathView
      path={path}
      folder={server === null ? folder : undefined}
      onShow={show}
      onCopy={copy}
    />
  );
}
