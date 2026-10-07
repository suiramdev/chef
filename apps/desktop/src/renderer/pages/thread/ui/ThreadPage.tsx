import type { Project, Session, Thread } from "@chef/domain";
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
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useConversation } from "../model/use-conversation";
import { statusLabels, ThreadConversation } from "./ThreadConversation";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { ThreadUsage } from "./ThreadUsage";
import { ThreadWorkbench } from "./ThreadWorkbench";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();
  const exists =
    view.status === "ready" && view.snapshot.threads.some((item) => item.id === threadId);

  useEffect(() => {
    if (!exists) return;
    void desktop
      .request({ type: "select-thread", threadId })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [threadId, exists]);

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
      key={thread.id}
      thread={thread}
      project={project}
      sessions={sessions}
      workspaceDetails={<WorkspaceDetails thread={thread} project={project} />}
    >
      <section className="mx-auto w-full max-w-6xl px-6 py-6">
        <ThreadPullRequests thread={thread} project={project} />
      </section>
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
  const { view, connectionLost } = useDesktopState();
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const mounted = useRef(true);
  const cancelling = useRef(false);
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === thread.agentAccountId)
      : undefined;

  const accountLabel = account
    ? `${account.name} · ${account.harnessId === "claude" ? "Claude Code" : "Codex"}`
    : "Account unavailable";

  const active =
    conversation.status === "preparing" ||
    conversation.status === "running" ||
    conversation.status === "awaiting-approval";

  const stopReason = connectionLost
    ? "Reconnect before stopping the agent."
    : conversation.loading
      ? "Restore conversation history before stopping the agent."
      : conversation.error
        ? "Restore the connection and conversation history before stopping the agent."
        : stopping
          ? "Waiting for the agent to stop."
          : !active
            ? "There is no active agent Run to stop."
            : undefined;

  const approval = conversation.approvals[0];

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function stop() {
    if (
      !active ||
      connectionLost ||
      conversation.loading ||
      conversation.error ||
      cancelling.current
    )
      return;

    cancelling.current = true;
    setStopping(true);
    setStopError(undefined);

    try {
      await desktop.cancelRun(thread.id);
    } catch (failure) {
      if (mounted.current) setStopError(userMessage(failure));
    } finally {
      cancelling.current = false;

      if (mounted.current) setStopping(false);
    }
  }

  return (
    <ThreadWorkbench
      thread={thread}
      project={project}
      sessions={sessions}
      terminalReason={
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
          aria-label={`Agent account: ${accountLabel}`}
          title={accountLabel}
        >
          <span className="truncate">{accountLabel}</span>
        </Button>
      }
      costDetails={
        <ThreadUsage
          usage={conversation.usage}
          loading={conversation.loading}
          error={conversation.error}
        />
      }
      workspaceDetails={<WorkspaceDetails thread={thread} project={project} />}
      runDetails={(showChat) => (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {conversation.loading ? "Restoring conversation…" : statusLabels[conversation.status]}
          </Badge>
          <span role="status" className="sr-only">
            {approval && !connectionLost ? "Waiting for your approval" : ""}
          </span>
          {approval && (
            <Button
              variant="secondary"
              size="sm"
              disabled={connectionLost || conversation.loading || Boolean(conversation.error)}
              onClick={() => showChat(`approval-${approval.approvalId}`)}
            >
              Review pending approval
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={Boolean(stopReason)}
            aria-describedby={stopReason ? `stop-reason-${thread.id}` : undefined}
            onClick={() => void stop()}
          >
            {stopping && (
              <span className="motion-reduce:hidden">
                <Spinner aria-hidden="true" />
              </span>
            )}
            Stop agent
          </Button>
          {stopReason && (
            <p id={`stop-reason-${thread.id}`} className="text-xs text-muted-foreground">
              {stopReason}
            </p>
          )}
          {stopError && !connectionLost && (
            <Alert variant="destructive">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}
    >
      <ThreadConversation thread={thread} project={project} conversation={conversation} />
    </ThreadWorkbench>
  );
}

function WorkspaceDetails({ thread, project }: { thread: Thread; project: Project }) {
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

  return (
    <section aria-label="Thread workspaces" className="w-full min-w-0 space-y-3">
      <Button
        variant="outline"
        size="sm"
        disabled={inspection.pending || connectionLost}
        onClick={() => setRefresh((value) => value + 1)}
      >
        {inspection.pending && (
          <span className="motion-reduce:hidden">
            <Spinner aria-hidden="true" />
          </span>
        )}
        Refresh
      </Button>
      {thread.mode === "checkout" && thread.workspaces.length > 0 && (
        <Alert role="note">
          <AlertTitle>Existing checkout</AlertTitle>
          <AlertDescription>
            Changes affect the existing checkout directly, including uncommitted files. Opening this
            Thread does not discard or stage existing changes.
          </AlertDescription>
        </Alert>
      )}
      {inspection.error && (inspection.source === "request" || !connectionLost) && (
        <Alert variant="destructive">
          <AlertTitle>Unable to refresh workspaces</AlertTitle>
          <AlertDescription>
            <p>{inspection.error}</p>
            {inspection.source === "request" ? (
              <p>
                The last known branch is retained. Check the checkout location, then use Refresh
                again.
              </p>
            ) : (
              <p>
                The last known branch is retained. Check the local service, then try Refresh again.
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}
      {thread.workspaces.length > 0 && (
        <dl aria-label="Repository workspaces" className="grid min-w-0 gap-3">
          {thread.workspaces.map((workspace) => {
            const repository = project.repositories.find(
              (item) => item.id === workspace.repositoryId,
            );

            const pathId = `workspace-path-${thread.id}-${workspace.repositoryId}`;

            return (
              <div key={workspace.repositoryId} className="min-w-0 space-y-2">
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <dt>Repository</dt>
                  <dd className="break-words">{repository?.name ?? "Repository unavailable"}</dd>
                  <dt>Branch</dt>
                  <dd className="break-all">{workspace.branch ?? "Detached HEAD"}</dd>
                  <dt>Mode</dt>
                  <dd>{thread.mode === "checkout" ? "Existing checkout" : "New worktree"}</dd>
                </div>
                <details>
                  <summary
                    aria-label={`Show workspace path for ${repository?.name ?? "Repository"}`}
                    className="cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    Show workspace path
                  </summary>
                  <div className="mt-2 min-w-0 space-y-2">
                    <label htmlFor={pathId}>
                      Workspace path for {repository?.name ?? "Repository"}
                    </label>
                    <Input
                      id={pathId}
                      readOnly
                      value={workspace.workspacePath}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <p className="text-xs text-muted-foreground">
                      Select this path, then press Command+C or Control+C to copy.
                    </p>
                  </div>
                </details>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
