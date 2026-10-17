import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { isThreadUnread, type Project, type Session, type Thread } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useAccountModels } from "../../../features/select-model";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useConversation } from "../model/use-conversation";
import { useThreadPrompt } from "../model/use-thread-prompt";
import { statusLabels, ThreadConversation } from "./ThreadConversation";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { ThreadUsage } from "./ThreadUsage";
import { ThreadWorkbench } from "./ThreadWorkbench";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();
  const opened =
    view.status === "ready"
      ? view.snapshot.threads.find((item) => item.id === threadId)
      : undefined;

  const exists = opened !== undefined;
  const lastActivityAt = opened?.lastActivityAt;
  const unread = opened !== undefined && isThreadUnread(opened);
  const readActivity = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!exists) return;
    void desktop
      .request({ type: "select-thread", threadId })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [threadId, exists]);

  useEffect(() => {
    if (lastActivityAt === undefined) return;
    const activityKey = `${threadId}@${lastActivityAt}`;

    if (readActivity.current === activityKey) return;
    readActivity.current = activityKey;

    if (!unread) return;
    void desktop
      .request({ type: "set-thread-read", threadId, read: true })
      .catch(() => toast.error("Couldn't mark this thread as read."));
  }, [threadId, lastActivityAt, unread]);

  if (view.status !== "ready")
    return (
      <div role="status" className="flex items-center justify-center gap-2 p-6">
        <span className="motion-reduce:hidden">
          <Spinner aria-hidden="true" />
        </span>
        Loading thread…
      </div>
    );

  const thread = view.snapshot.threads.find((item) => item.id === threadId);
  const project = view.snapshot.projects.find((item) => item.id === thread?.projectId);

  if (!thread || !project)
    return (
      <Empty role="region" aria-labelledby="thread-not-found-title">
        <EmptyHeader>
          <EmptyTitle>
            <h1 id="thread-not-found-title">Thread not found</h1>
          </EmptyTitle>
          <EmptyDescription>
            This Thread is no longer available. Start another Thread or choose a Project.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link to="/" />}>New thread</Button>
          <Button variant="outline" render={<Link to="/settings/projects" />}>
            View Projects
          </Button>
        </EmptyContent>
      </Empty>
    );

  const sessions = view.snapshot.sessions.filter((session) => session.threadId === thread.id);

  return thread.harnessId ? (
    <ConversationWorkspace key={thread.id} thread={thread} project={project} sessions={sessions} />
  ) : (
    <ThreadWorkbench
      thread={thread}
      project={project}
      sessions={sessions}
      workspaceSummary={<WorkspaceSummary thread={thread} project={project} />}
    >
      {({ showPullRequests }) => (
        <section className="mx-auto w-full max-w-6xl px-6 py-6">
          <ThreadPullRequests thread={thread} project={project} onDetails={showPullRequests} />
        </section>
      )}
    </ThreadWorkbench>
  );
}

function ConversationWorkspace({
  thread,
  project,
  sessions,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
}) {
  const conversation = useConversation(thread.id);
  const catalog = useAccountModels(thread.agentAccountId);
  const prompt = useThreadPrompt(thread, conversation);
  const { view, connectionLost } = useDesktopState();
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === thread.agentAccountId)
      : undefined;

  const accountLabel = account
    ? `${account.name} · ${account.harnessId === "claude" ? "Claude Code" : "Codex"}`
    : "Account unavailable";

  const approval = conversation.approvals[0];

  return (
    <ThreadWorkbench
      thread={thread}
      project={project}
      sessions={sessions}
      prompt={prompt}
      workspaceReason={
        conversation.status === "preparing"
          ? "Workspaces are still being prepared."
          : project.repositories.length === 0
            ? "This Project has no repositories."
            : "This Thread has no prepared repository workspace."
      }
      accountDetails={
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 max-w-64 shrink"
          render={<Link to="/settings/accounts" />}
          aria-label={`Provider: ${accountLabel}`}
          title={accountLabel}
        >
          <span className="truncate">{accountLabel}</span>
        </Button>
      }
      costDetails={
        <ThreadUsage
          usage={conversation.usage}
          modelNames={new Map(catalog.all.map((model) => [model.id, model.name]))}
          loading={conversation.loading}
          error={conversation.error}
        />
      }
      workspaceSummary={<WorkspaceSummary thread={thread} project={project} />}
      runStatus={(showChat) => (
        <>
          <span role="status" className="sr-only">
            {conversation.loading
              ? "Restoring conversation…"
              : approval
                ? statusLabels["awaiting-approval"]
                : statusLabels[conversation.status]}
          </span>
          {approval ? (
            <Button
              variant="secondary"
              size="sm"
              aria-label="Review pending approval"
              disabled={connectionLost || conversation.loading || Boolean(conversation.error)}
              onClick={() => showChat(`approval-${approval.approvalId}`)}
            >
              Review approval
            </Button>
          ) : (
            <Badge variant="secondary">
              {conversation.loading ? "Restoring conversation…" : statusLabels[conversation.status]}
            </Badge>
          )}
        </>
      )}
    >
      {({ showPullRequests }) => (
        <ThreadConversation
          thread={thread}
          project={project}
          conversation={conversation}
          pullRequests={
            thread.workspaces.length > 0 && (
              <ThreadPullRequests
                thread={thread}
                project={project}
                prompt={prompt}
                onDetails={showPullRequests}
              />
            )
          }
        />
      )}
    </ThreadWorkbench>
  );
}

function WorkspaceSummary({ thread, project }: { thread: Thread; project: Project }) {
  const { connectionLost } = useDesktopState();
  const [refresh, setRefresh] = useState(0);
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
    setInspection({ pending: true });
    void desktop.refreshThread(thread.id).then(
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
  }, [thread.id, refresh]);

  const showError =
    Boolean(inspection.error) && (inspection.source === "request" || !connectionLost);

  const workspaces = thread.workspaces.map((workspace) => ({
    ...workspace,
    repositoryName:
      project.repositories.find((item) => item.id === workspace.repositoryId)?.name ?? "Repository",
  }));

  const summary = workspaces
    .map((workspace) =>
      workspaces.length > 1
        ? `${workspace.repositoryName}: ${workspace.branch ?? "Detached HEAD"}`
        : (workspace.branch ?? "Detached HEAD"),
    )
    .join(" · ");

  return (
    <Popover>
      <PopoverTrigger
        render={<button type="button" />}
        aria-label={`Thread workspaces: ${summary}${showError ? ", refresh failed" : ""}`}
        className="flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <IconBranch aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{summary}</span>
        {showError && <span className="shrink-0 text-destructive">· Refresh failed</span>}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--available-height) w-96 max-w-(--available-width)"
      >
        <section
          aria-label="Thread workspaces"
          className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-1"
        >
          <div className="flex items-center justify-between gap-2">
            <PopoverHeader>
              <PopoverTitle>Workspaces</PopoverTitle>
            </PopoverHeader>
            <Button
              variant="outline"
              size="sm"
              aria-label="Refresh"
              aria-busy={inspection.pending}
              disabled={inspection.pending || connectionLost}
              onClick={() => setRefresh((value) => value + 1)}
            >
              {inspection.pending ? "Refreshing…" : "Refresh"}
            </Button>
          </div>
          {thread.mode === "checkout" && (
            <Alert role="note">
              <AlertTitle>Existing checkout</AlertTitle>
              <AlertDescription>
                Changes affect the existing checkout directly, including uncommitted files. Opening
                this Thread does not discard or stage existing changes.
              </AlertDescription>
            </Alert>
          )}
          {showError && (
            <Alert variant="destructive">
              <AlertTitle>Unable to refresh workspaces</AlertTitle>
              <AlertDescription>
                <p>{inspection.error}</p>
                <p>
                  {inspection.source === "request"
                    ? "The last known branch is retained. Check the checkout location, then use Refresh again."
                    : "The last known branch is retained. Check the local service, then try Refresh again."}
                </p>
              </AlertDescription>
            </Alert>
          )}
          <dl aria-label="Repository workspaces" className="grid min-w-0 gap-4 text-xs">
            {workspaces.map((workspace) => (
              <div key={workspace.repositoryId} className="min-w-0 space-y-2">
                {(
                  [
                    ["Repository", workspace.repositoryName],
                    ["Branch", workspace.branch ?? "Detached HEAD"],
                    ["Mode", thread.mode === "checkout" ? "Existing checkout" : "New worktree"],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex min-w-0 justify-between gap-3">
                    <dt className="shrink-0 text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-all text-right">{value}</dd>
                  </div>
                ))}
                <Input
                  readOnly
                  aria-label={`Workspace path for ${workspace.repositoryName}`}
                  title="Select this path, then press Command+C or Control+C to copy."
                  value={workspace.workspacePath}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
            ))}
          </dl>
        </section>
      </PopoverContent>
    </Popover>
  );
}
