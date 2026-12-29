import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import type {
  Mission,
  Project,
  WorkspaceBranch,
  WorkspaceChanges,
  WorkspaceGitAction,
} from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";

import { environments, type EnvironmentView } from "../model/environments";
import { messageOf, useRemote, useSend } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { Chip } from "../ui/controls";
import { toast, toastError } from "../ui/toast";
import {
  BranchSheetView,
  BranchView,
  ChangedFileView,
  ChangeRequestView,
  ChangeSectionView,
  ChangesStatusView,
  CommitSheetView,
  DiscardView,
  MissionChangesView,
  NoWorkspaceView,
  RepositoryChangesView,
} from "./changes-view";
import { openPullRequest } from "./open-pull-request";

export type ChangedFile = WorkspaceChanges["files"][number];

const doneMessages: Record<WorkspaceGitAction["kind"], string> = {
  stage: "Staged",
  unstage: "Unstaged",
  discard: "Changes discarded",
  commit: "Committed",
  push: "Pushed",
  pull: "Pulled",
  fetch: "Fetched",
};

function branchState(branch: WorkspaceBranch): string {
  if (!branch.name) return "Detached HEAD";
  if (!branch.upstream) return "Not published";
  const parts = [
    branch.ahead > 0 ? `${branch.ahead} to push` : null,
    branch.behind > 0 ? `${branch.behind} to pull` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "Up to date";
}

function syncOf(branch: WorkspaceBranch): { kind: "push" | "pull"; label: string } | null {
  if (!branch.name) return null;
  if (!branch.upstream) return branch.publishRemote ? { kind: "push", label: "Publish" } : null;
  if (branch.behind > 0) return { kind: "pull", label: `Pull ${branch.behind}` };
  if (branch.ahead > 0) return { kind: "push", label: `Push ${branch.ahead}` };

  return null;
}

function CommitSheet({
  open,
  environment,
  missionId,
  repositoryId,
  staged,
  total,
  branch,
  busy,
  onClose,
  onCommit,
}: {
  readonly open: boolean;
  readonly environment: EnvironmentView;
  readonly missionId: string;
  readonly repositoryId: string;
  readonly staged: number;
  readonly total: number;
  readonly branch: WorkspaceBranch;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onCommit: (action: Extract<WorkspaceGitAction, { kind: "commit" }>) => void;
}) {
  const [message, setMessage] = useState("");
  const [push, setPush] = useState(true);
  const [amend, setAmend] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const count = staged || total;

  const write = async () => {
    if (writing) {
      void environments
        .call(
          environment.key,
          { type: "cancel-commit-message", requestId: writing },
          "commit-message-cancelled",
        )
        .catch(() => undefined);

      setWriting(null);

      return;
    }

    const requestId = globalThis.crypto.randomUUID();
    setWriting(requestId);

    await environments
      .call(
        environment.key,
        { type: "generate-commit-message", requestId, missionId, repositoryId, draft: message },
        "commit-message-generated",
        90_000,
      )
      .then(
        (reply) => setMessage(reply.message),
        (cause: unknown) => toastError(messageOf(cause)),
      );

    setWriting(null);
  };

  return (
    <CommitSheetView
      open={open}
      count={count}
      message={message}
      push={push}
      amend={amend}
      canPush={Boolean(branch.publishRemote || branch.upstream)}
      lastCommit={branch.lastCommit?.subject}
      everything={staged === 0 && total > 0 && !amend}
      writing={writing !== null}
      busy={busy}
      onMessage={setMessage}
      onWrite={() => void write()}
      onPush={setPush}
      onAmend={(next) => {
        setAmend(next);

        if (next && message.trim() === "") setMessage(branch.lastCommit?.message ?? "");
      }}
      onCommit={() =>
        onCommit({ kind: "commit", message: message.trim(), amend, push: push && !amend })
      }
      onClose={onClose}
    />
  );
}

function RepositoryChanges({
  environment,
  mission,
  project,
  repositoryId,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
  readonly repositoryId: string;
}) {
  const [sheet, setSheet] = useState<"commit" | "branch" | "discard" | null>(null);
  const missionId = mission.id;
  const remote = useRemote(
    environment.key,
    { type: "workspace-changes", missionId, repositoryId },
    "workspace-changes",
    { timeoutMs: 30_000, refreshOn: mission.lastActivityAt },
  );

  const requests = useRemote(
    environment.key,
    { type: "mission-pull-requests", missionId },
    "mission-pull-requests",
    { timeoutMs: 30_000 },
  );

  const { busy, pending, send } = useSend(environment.key);
  const changes = remote.value?.changes;
  const readOnly =
    mission.archivedAt !== null || environment.state !== "connected" || !allows(environment, "git");

  if (!changes)
    return <ChangesStatusView error={remote.error} onRetry={() => void remote.refresh()} />;

  const act = async (action: WorkspaceGitAction): Promise<boolean> => {
    const reply = await send(
      { type: "workspace-git", missionId, repositoryId, action },
      "workspace-changes",
      { tag: action.kind, timeoutMs: 120_000 },
    );

    await remote.refresh();

    if (!reply) return false;
    if (action.kind !== "stage" && action.kind !== "unstage") toast(doneMessages[action.kind]);
    if (action.kind === "push" || action.kind === "commit") void requests.refresh();

    return true;
  };

  const { branch, files } = changes;
  const staged = files.filter((file) => file.staged);
  const unstaged = files.filter((file) => !file.staged);
  const discardable = unstaged.filter((file) => file.status !== "conflicted");
  const sync = syncOf(branch);
  const request = requests.value?.pullRequests.find((entry) => entry.repositoryId === repositoryId);
  const copy = forgeCopy(request?.provider);
  const found = request?.result.status === "found" ? request.result.pullRequest : null;
  const paths = (group: ReadonlyArray<ChangedFile>) => [...new Set(group.map((file) => file.path))];
  const params = { environmentId: environmentParam(environment), missionId };

  const section = (title: string, group: ReadonlyArray<ChangedFile>, kind: "stage" | "unstage") =>
    group.length === 0 ? null : (
      <ChangeSectionView
        title={title}
        count={group.length}
        action={kind === "stage" ? "Stage all" : "Unstage all"}
        busy={busy}
        onAll={readOnly ? undefined : () => void act({ kind, paths: paths(group) })}
      >
        {group.map((file) => (
          <ChangedFileView
            key={`${file.staged}:${file.path}`}
            path={file.path}
            status={file.status}
            staged={file.staged}
            additions={file.lineChanges?.additions}
            deletions={file.lineChanges?.deletions}
            busy={busy}
            onOpen={() =>
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/diff",
                params: {
                  ...params,
                  repositoryId,
                  path: file.path,
                  staged: file.staged ? "1" : "0",
                },
              })
            }
            onToggle={
              readOnly
                ? undefined
                : () => void act({ kind: file.staged ? "unstage" : "stage", paths: [file.path] })
            }
          />
        ))}
      </ChangeSectionView>
    );

  const changeRequest = () => {
    if (!request || request.result.status === "not-github" || request.result.status === "detached")
      return null;

    if (found)
      return (
        <ChangeRequestView
          heading={copy.Request}
          title={found.title}
          detail={`${changeRequestReference(request.provider, found.number)}, ${found.state}`}
          opens
          onOpen={() => openPullRequest(environment, project, repositoryId, found)}
        />
      );

    if (request.result.status === "none")
      return (
        <ChangeRequestView
          heading={copy.Request}
          title={`Create a ${copy.request}`}
          detail={branch.upstream ? "From this branch" : "Publish the branch first"}
          dim={!branch.upstream || readOnly}
          opens
          onOpen={
            branch.upstream && !readOnly
              ? () =>
                  router.push({
                    pathname: "/env/[environmentId]/mission/[missionId]/pull-request",
                    params: { ...params, repositoryId },
                  })
              : undefined
          }
        />
      );

    return (
      <ChangeRequestView
        heading={copy.Request}
        icon="warning"
        title={`${copy.Requests} unavailable`}
        detail={request.result.status === "unavailable" ? request.result.message : undefined}
      />
    );
  };

  return (
    <RepositoryChangesView
      branch={
        <BranchView
          name={branch.name ?? "Detached HEAD"}
          state={branchState(branch)}
          sync={readOnly ? undefined : sync?.label}
          syncing={sync !== null && pending === sync.kind}
          busy={busy}
          onSync={() => sync && void act({ kind: sync.kind })}
          onMore={readOnly ? undefined : () => setSheet("branch")}
        />
      }
      empty={files.length === 0}
      request={changeRequest()}
      readOnly={
        !readOnly || files.length === 0
          ? undefined
          : mission.archivedAt === null && environment.state === "connected"
            ? "no-access"
            : "for-now"
      }
      refreshing={remote.loading}
      commitDisabled={busy || files.length === 0}
      onRefresh={() => void remote.refresh()}
      onCommit={
        !readOnly && (files.length > 0 || branch.lastCommit) ? () => setSheet("commit") : undefined
      }
      sheets={
        <>
          <CommitSheet
            open={sheet === "commit"}
            environment={environment}
            missionId={missionId}
            repositoryId={repositoryId}
            staged={staged.length}
            total={files.length}
            branch={branch}
            busy={pending === "commit"}
            onClose={() => setSheet(null)}
            onCommit={(action) => void act(action).then((done) => done && setSheet(null))}
          />
          <BranchSheetView
            open={sheet === "branch"}
            name={branch.name ?? "Detached HEAD"}
            ahead={branch.ahead}
            behind={branch.behind}
            discardable={discardable.length}
            running={pending}
            busy={busy}
            onSync={(kind) => void act({ kind }).then(() => setSheet(null))}
            onDiscard={() => setSheet("discard")}
            onClose={() => setSheet(null)}
          />
          <DiscardView
            open={sheet === "discard"}
            count={discardable.length}
            busy={pending === "discard"}
            onDiscard={() =>
              void act({ kind: "discard", paths: paths(discardable) }).then(() => setSheet(null))
            }
            onClose={() => setSheet(null)}
          />
        </>
      }
    >
      {section("Staged", staged, "unstage")}
      {section(staged.length > 0 ? "Not staged" : "Changes", unstaged, "stage")}
    </RepositoryChangesView>
  );
}

export function MissionChangesTab({
  environment,
  mission,
  project,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const active =
    mission.workspaces.find((workspace) => workspace.repositoryId === chosen) ??
    mission.workspaces[0];

  if (!active) return <NoWorkspaceView />;

  return (
    <MissionChangesView
      choices={
        mission.workspaces.length > 1
          ? mission.workspaces.map(({ repositoryId }) => (
              <Chip
                key={repositoryId}
                label={
                  project?.repositories.find((repository) => repository.id === repositoryId)
                    ?.name ?? "Repository"
                }
                active={repositoryId === active.repositoryId}
                onPress={() => setChosen(repositoryId)}
              />
            ))
          : null
      }
    >
      <RepositoryChanges
        key={active.repositoryId}
        environment={environment}
        mission={mission}
        project={project}
        repositoryId={active.repositoryId}
      />
    </MissionChangesView>
  );
}
