import type {
  DiffSession,
  Project,
  Mission,
  WorkspaceChanges as WorkspaceChangesData,
  WorkspaceGitAction,
  WorkspacePullRequest,
} from "@chef/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";
import { ChangedFileRow, fileKey, type FileChange } from "./ChangedFileRow";
import { BranchCard, CommitBox, DiscardDialog } from "./git-panel-parts";
import {
  ChangedFileGroupView,
  ChangedFilesView,
  ChangesErrorView,
  MissionChangesView,
  NoChangesView,
  NoWorkspaceChangesView,
  OnlyWorkspaceView,
  OpeningChangesView,
  RefreshChangesView,
  WorkspaceChangesView,
  WorkspaceTabPanelView,
  WorkspaceTabsView,
  WorkspaceTabView,
} from "./MissionChangesView";

type WorkspaceLabel = { name: string };

type Pending = { kind: WorkspaceGitAction["kind"]; paths?: ReadonlySet<string> };

const doneMessages: Record<WorkspaceGitAction["kind"], string> = {
  stage: "Staged.",
  unstage: "Unstaged.",
  discard: "Changes discarded.",
  commit: "Committed.",
  push: "Pushed.",
  pull: "Pulled.",
  fetch: "Fetched.",
};

export function MissionChanges({
  mission,
  project,
  sessions,
  selected,
  revision,
  onSelect,
  onShowPullRequest,
  children,
}: {
  mission: Mission;
  project: Project | null;
  sessions: ReadonlyArray<DiffSession>;
  selected: string | null;
  revision?: string;
  onSelect(repositoryId: string): void;
  onShowPullRequest(): void;
  children?: ReactNode;
}) {
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const pullRequests = useMissionPullRequests(mission);
  const active = mission.workspaces.some((workspace) => workspace.repositoryId === selected)
    ? selected
    : (mission.workspaces[0]?.repositoryId ?? null);

  const repositoryName = (repositoryId: string) =>
    (project?.repositories ?? []).find((repository) => repository.id === repositoryId)?.name ??
    "Repository unavailable";

  const workspaceChanges = (workspace: Mission["workspaces"][number], label?: WorkspaceLabel) => (
    <WorkspaceChanges
      key={`${mission.id}:${workspace.repositoryId}`}
      missionId={mission.id}
      repositoryId={workspace.repositoryId}
      label={label}
      revision={revision}
      readOnly={mission.archivedAt !== null}
      session={sessions.find((item) => item.repositoryId === workspace.repositoryId)}
      pullRequest={pullRequests.pullRequests?.find(
        (entry) => entry.repositoryId === workspace.repositoryId,
      )}
      onShowPullRequest={onShowPullRequest}
      onBranchChanged={() =>
        usePullRequestStore.getState().load(mission.id, workspacesKey(mission), 0)
      }
      onCount={(count) =>
        setCounts((current) =>
          current[workspace.repositoryId] === count
            ? current
            : { ...current, [workspace.repositoryId]: count },
        )
      }
    />
  );

  return (
    <MissionChangesView>
      {children}
      {mission.workspaces.length === 0 ? (
        <NoWorkspaceChangesView />
      ) : mission.workspaces.length === 1 ? (
        <OnlyWorkspaceView>{workspaceChanges(mission.workspaces[0]!)}</OnlyWorkspaceView>
      ) : (
        <WorkspaceTabsView
          value={active}
          onValueChange={(value) => {
            const workspace = mission.workspaces.find((item) => item.repositoryId === value);

            if (workspace) onSelect(workspace.repositoryId);
          }}
          tabs={mission.workspaces.map((workspace) => (
            <WorkspaceTabView
              key={workspace.repositoryId}
              value={workspace.repositoryId}
              name={repositoryName(workspace.repositoryId)}
              count={counts[workspace.repositoryId]}
            />
          ))}
        >
          {mission.workspaces.map((workspace) => (
            <WorkspaceTabPanelView key={workspace.repositoryId} value={workspace.repositoryId}>
              {workspaceChanges(workspace, { name: repositoryName(workspace.repositoryId) })}
            </WorkspaceTabPanelView>
          ))}
        </WorkspaceTabsView>
      )}
    </MissionChangesView>
  );
}

function WorkspaceChanges({
  missionId,
  repositoryId,
  label,
  revision,
  readOnly,
  session,
  pullRequest,
  onShowPullRequest,
  onBranchChanged,
  onCount,
}: {
  missionId: string;
  repositoryId: string;
  label: WorkspaceLabel | undefined;
  revision: string | undefined;
  readOnly: boolean;
  session?: DiffSession;
  pullRequest: WorkspacePullRequest | undefined;
  onShowPullRequest(): void;
  onBranchChanged(): void;
  onCount(count: number): void;
}) {
  const [error, setError] = useState<string>();
  const exists = session !== undefined;

  useEffect(() => {
    if (exists) return;
    let current = true;
    void desktop.request({ type: "open-diff", missionId, repositoryId }).catch((cause) => {
      if (current) setError(userMessage(cause));
    });

    return () => {
      current = false;
    };
  }, [missionId, repositoryId, exists]);

  if (session)
    return (
      <OpenWorkspaceChanges
        key={session.id}
        session={session}
        label={label}
        revision={revision}
        readOnly={readOnly}
        pullRequest={pullRequest}
        onShowPullRequest={onShowPullRequest}
        onBranchChanged={onBranchChanged}
        onCount={onCount}
      />
    );

  return <OpeningChangesView name={label?.name} error={error} />;
}

function nextExpanded(
  previous: ReadonlySet<string> | undefined,
  files: ReadonlyArray<FileChange>,
  initial: DiffSession["file"],
): ReadonlySet<string> {
  if (!previous) {
    const first =
      files.find((file) => file.path === initial?.path && file.staged === initial.staged) ??
      files[0];

    return new Set(first ? [fileKey(first)] : []);
  }

  const keys = new Set(files.map(fileKey));
  const movedPaths = new Set(
    [...previous].filter((key) => !keys.has(key)).map((key) => key.slice(key.indexOf(":") + 1)),
  );

  return new Set(
    files.filter((file) => previous.has(fileKey(file)) || movedPaths.has(file.path)).map(fileKey),
  );
}

function OpenWorkspaceChanges({
  session,
  label,
  revision,
  readOnly,
  pullRequest,
  onShowPullRequest,
  onBranchChanged,
  onCount,
}: {
  session: DiffSession;
  label: WorkspaceLabel | undefined;
  revision: string | undefined;
  readOnly: boolean;
  pullRequest: WorkspacePullRequest | undefined;
  onShowPullRequest(): void;
  onBranchChanged(): void;
  onCount(count: number): void;
}) {
  const { missionId, repositoryId } = session;
  const [refresh, setRefresh] = useState(0);
  const [version, setVersion] = useState(0);
  const [reading, setReading] = useState(true);
  const [pending, setPending] = useState<Pending>();
  const [selectionError, setSelectionError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const [discarding, setDiscarding] = useState<ReadonlyArray<FileChange>>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>();
  const [initialSelection] = useState(session.file);
  const latest = useRef(0);
  const busy = useRef(false);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; changes: WorkspaceChangesData }
    | { status: "error"; message: string }
  >({ status: "loading" });

  function receive(changes: WorkspaceChangesData) {
    setExpanded((previous) => nextExpanded(previous, changes.files, initialSelection));
    setState({ status: "ready", changes });
    setVersion((value) => value + 1);
  }

  useEffect(() => {
    const ticket = ++latest.current;
    setReading(true);
    setSelectionError(undefined);
    void desktop.workspaceChanges(missionId, repositoryId).then(
      (changes) => {
        if (ticket !== latest.current) return;
        receive(changes);
        setReading(false);
      },
      (cause) => {
        if (ticket !== latest.current) return;
        setState({ status: "error", message: userMessage(cause) });
        setReading(false);
      },
    );
  }, [missionId, repositoryId, refresh, revision]);

  useEffect(() => {
    const onFocus = () => {
      if (!busy.current) setRefresh((value) => value + 1);
    };

    window.addEventListener("focus", onFocus);

    return () => window.removeEventListener("focus", onFocus);
  }, []);

  async function act(action: WorkspaceGitAction): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    latest.current++;
    setPending({
      kind: action.kind,
      paths:
        action.kind === "stage" || action.kind === "unstage" || action.kind === "discard"
          ? new Set(action.paths)
          : undefined,
    });

    setActionError(undefined);
    setAnnouncement("");

    try {
      receive(await desktop.workspaceGit(missionId, repositoryId, action));
      setReading(false);
      setAnnouncement(doneMessages[action.kind]);

      if (action.kind === "commit" || action.kind === "push" || action.kind === "pull")
        onBranchChanged();

      return true;
    } catch (cause) {
      setActionError(userMessage(cause));

      if (action.kind === "commit") setRefresh((value) => value + 1);

      return false;
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  function toggle(file: FileChange, open: boolean) {
    setExpanded((previous) => {
      const next = new Set(previous);

      if (open) next.add(fileKey(file));
      else next.delete(fileKey(file));

      return next;
    });

    if (!open) return;
    setSelectionError(undefined);
    void desktop
      .request({
        type: "select-diff-file",
        sessionId: session.id,
        file: { path: file.path, staged: file.staged },
      })
      .catch((cause) => setSelectionError(userMessage(cause)));
  }

  const changes = state.status === "ready" ? state.changes : undefined;
  const files = changes?.files ?? [];
  const staged = files.filter((file) => file.staged);
  const unstaged = files.filter((file) => !file.staged);
  const discardable = unstaged.filter((file) => file.status !== "conflicted");
  const allExpanded = files.length > 0 && files.every((file) => expanded?.has(fileKey(file)));
  const anyExpanded = files.some((file) => expanded?.has(fileKey(file)));
  const locked = reading || pending !== undefined;
  const count = changes ? files.length : undefined;

  useEffect(() => {
    if (count !== undefined) onCount(count);
  }, [count, onCount]);

  const paths = (group: ReadonlyArray<FileChange>) => [...new Set(group.map((file) => file.path))];

  return (
    <WorkspaceChangesView
      name={label?.name}
      busy={locked}
      reading={reading}
      loading={state.status === "loading"}
      announcement={announcement}
      actionError={actionError}
      selectionError={selectionError}
      footer={
        readOnly ? undefined : (
          <>
            {changes && (
              <BranchCard
                branch={changes.branch}
                pullRequest={pullRequest}
                pending={pending?.kind}
                disabled={locked}
                refresh={
                  <RefreshChangesView
                    disabled={locked}
                    onRefresh={() => setRefresh((value) => value + 1)}
                  />
                }
                onAction={(kind) => void act({ kind })}
                onShowPullRequest={onShowPullRequest}
              />
            )}
            {changes && files.length > 0 && (
              <CommitBox
                missionId={missionId}
                repositoryId={repositoryId}
                staged={staged.length}
                unstaged={unstaged.length}
                branch={changes.branch}
                pending={pending?.kind}
                disabled={locked}
                onCommit={(options) => act({ kind: "commit", ...options })}
              />
            )}
          </>
        )
      }
      dialog={
        <DiscardDialog
          files={discarding}
          onCancel={() => setDiscarding(undefined)}
          onConfirm={() => {
            const targets = discarding;

            setDiscarding(undefined);

            if (targets) void act({ kind: "discard", paths: paths(targets) });
          }}
        />
      }
    >
      {state.status === "error" && (
        <ChangesErrorView
          message={state.message}
          disabled={reading}
          onRefresh={() => setRefresh((value) => value + 1)}
        />
      )}
      {changes &&
        (files.length === 0 ? (
          <NoChangesView />
        ) : (
          <ChangedFilesView
            many={files.length > 1}
            canExpand={!reading && !allExpanded}
            canCollapse={!reading && anyExpanded}
            onExpandAll={() => setExpanded(new Set(files.map(fileKey)))}
            onCollapseAll={() => setExpanded(new Set())}
          >
            {[true, false].map((isStaged) => {
              const group = isStaged ? staged : unstaged;

              if (group.length === 0) return null;

              return (
                <ChangedFileGroupView
                  key={isStaged ? "Staged" : "Working tree"}
                  staged={isStaged}
                  count={group.length}
                  readOnly={readOnly}
                  disabled={locked}
                  discardable={discardable.length > 0}
                  onStageAll={() => void act({ kind: "stage", paths: paths(group) })}
                  onUnstageAll={() => void act({ kind: "unstage", paths: paths(group) })}
                  onDiscardAll={() => setDiscarding(discardable)}
                >
                  {group.map((file) => (
                    <ChangedFileRow
                      key={fileKey(file)}
                      missionId={missionId}
                      repositoryId={repositoryId}
                      file={file}
                      open={expanded?.has(fileKey(file)) ?? false}
                      version={version}
                      busy={pending?.paths?.has(file.path) ?? false}
                      disabled={locked}
                      readOnly={readOnly}
                      onOpenChange={(value) => toggle(file, value)}
                      onStage={() => void act({ kind: "stage", paths: [file.path] })}
                      onUnstage={() => void act({ kind: "unstage", paths: [file.path] })}
                      onDiscard={() => setDiscarding([file])}
                    />
                  ))}
                </ChangedFileGroupView>
              );
            })}
          </ChangedFilesView>
        ))}
    </WorkspaceChangesView>
  );
}
