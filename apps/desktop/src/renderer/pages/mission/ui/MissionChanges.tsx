import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconChevronGrabberVertical } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronGrabberVertical";
import { IconChevronGrabberVerticalToward } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronGrabberVerticalToward";
import type {
  DiffSession,
  Project,
  Mission,
  WorkspaceChanges as WorkspaceChangesData,
  WorkspaceGitAction,
  WorkspacePullRequest,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";
import { ChangedFileRow, fileKey, type FileChange } from "./ChangedFileRow";
import { BranchCard, CommitBox, DiscardDialog } from "./git-panel-parts";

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

function ChangesPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-2">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex h-9 items-center gap-3 rounded-lg border px-3">
          <span className="size-3 rounded-sm bg-muted" />
          <span className="h-2 w-1/3 rounded-sm bg-muted" />
          <span className="ml-auto h-2 w-12 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}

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
    <ScrollArea
      className="@container-size min-h-0 min-w-0 flex-1"
      viewportProps={{ role: "region", "aria-label": "Git changes" }}
    >
      <div className="relative flex min-h-full min-w-0 flex-col">
        {children}
        {mission.workspaces.length === 0 ? (
          <div className="space-y-3 p-3">
            <h2 className="text-base font-semibold">Git changes</h2>
            <p className="text-sm text-muted-foreground">
              This mission has no prepared workspace. Git changes need a Repository workspace.
            </p>
          </div>
        ) : mission.workspaces.length === 1 ? (
          <div className="flex min-w-0 flex-1 flex-col p-3">
            {workspaceChanges(mission.workspaces[0]!)}
          </div>
        ) : (
          <Tabs
            value={active}
            onValueChange={(value) => {
              const workspace = mission.workspaces.find((item) => item.repositoryId === value);

              if (workspace) onSelect(workspace.repositoryId);
            }}
          >
            <div className="border-b px-3">
              <TabsList variant="line" aria-label="Workspaces">
                {mission.workspaces.map((workspace) => {
                  const count = counts[workspace.repositoryId];

                  return (
                    <TabsTrigger key={workspace.repositoryId} value={workspace.repositoryId}>
                      {repositoryName(workspace.repositoryId)}
                      {count !== undefined && count > 0 && (
                        <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
                      )}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </div>
            {mission.workspaces.map((workspace) => (
              <TabsContent key={workspace.repositoryId} value={workspace.repositoryId} keepMounted>
                <div className="px-3 pt-1 pb-3">
                  {workspaceChanges(workspace, { name: repositoryName(workspace.repositoryId) })}
                </div>
              </TabsContent>
            ))}
          </Tabs>
        )}
      </div>
    </ScrollArea>
  );
}

function WorkspaceHeading({ label }: { label: WorkspaceLabel | undefined }) {
  return <h2 className="sr-only">{label ? `${label.name} changes` : "Git changes"}</h2>;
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
      <WorkspaceChangesView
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

  return (
    <div aria-busy={!error} className="space-y-4">
      <WorkspaceHeading label={label} />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <>
          <p role="status" className="sr-only">
            Opening changes…
          </p>
          <ChangesPlaceholder />
        </>
      )}
    </div>
  );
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

function WorkspaceChangesView({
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
    <section
      aria-label={label ? `${label.name} changes` : undefined}
      aria-busy={reading || pending !== undefined}
      className="flex min-w-0 flex-1 flex-col gap-4"
    >
      <WorkspaceHeading label={label} />
      {reading && (
        <p role="status" className="sr-only">
          Reading Git changes…
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {state.status === "loading" && <ChangesPlaceholder />}
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}
      {selectionError && (
        <p role="alert" className="text-sm text-destructive">
          {selectionError}
        </p>
      )}
      {state.status === "error" && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={reading}
            onClick={() => setRefresh((value) => value + 1)}
          >
            Refresh changes
          </Button>
        </div>
      )}
      {changes &&
        (files.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm font-medium">No changes in this workspace.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Edits made by you or the agent show up here.
            </p>
          </div>
        ) : (
          <div aria-label="Changed files" className="space-y-3">
            <h3 className="sr-only">Changes</h3>
            {files.length > 1 && (
              <div className="flex min-h-7 items-center gap-2">
                <div className="ml-auto flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Expand all"
                    title="Expand all"
                    disabled={reading || allExpanded}
                    onClick={() => setExpanded(new Set(files.map(fileKey)))}
                  >
                    <IconChevronGrabberVertical aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Collapse all"
                    title="Collapse all"
                    disabled={reading || !anyExpanded}
                    onClick={() => setExpanded(new Set())}
                  >
                    <IconChevronGrabberVerticalToward aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
            {[true, false].map((isStaged) => {
              const group = isStaged ? staged : unstaged;

              if (group.length === 0) return null;
              const title = isStaged ? "Staged" : "Working tree";

              return (
                <section key={title} aria-label={`${title} files`} className="space-y-1.5">
                  <div className="flex min-h-6 items-center gap-2">
                    <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {group.length}
                    </span>
                    {!readOnly && (
                      <div className="ml-auto flex items-center gap-1">
                        {isStaged ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={locked}
                            onClick={() => void act({ kind: "unstage", paths: paths(group) })}
                          >
                            Unstage all
                          </Button>
                        ) : (
                          <>
                            {discardable.length > 0 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={locked}
                                onClick={() => setDiscarding(discardable)}
                              >
                                Discard all
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={locked}
                              onClick={() => void act({ kind: "stage", paths: paths(group) })}
                            >
                              Stage all
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <ul className="divide-y overflow-hidden rounded-lg border">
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
                  </ul>
                </section>
              );
            })}
          </div>
        ))}
      {!readOnly && (
        <footer className="mt-auto space-y-3 border-t bg-background pt-3 tall-pane:sticky tall-pane:bottom-0">
          {changes && (
            <BranchCard
              branch={changes.branch}
              pullRequest={pullRequest}
              pending={pending?.kind}
              disabled={locked}
              refresh={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh changes"
                  title="Refresh changes"
                  disabled={locked}
                  onClick={() => setRefresh((value) => value + 1)}
                >
                  <IconArrowRotateClockwise aria-hidden="true" />
                </Button>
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
        </footer>
      )}
      <DiscardDialog
        files={discarding}
        onCancel={() => setDiscarding(undefined)}
        onConfirm={() => {
          const targets = discarding;

          setDiscarding(undefined);

          if (targets) void act({ kind: "discard", paths: paths(targets) });
        }}
      />
    </section>
  );
}
