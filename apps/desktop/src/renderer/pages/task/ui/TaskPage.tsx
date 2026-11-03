import { IconStop } from "@central-icons-react/round-filled-radius-3-stroke-2/IconStop";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { isTaskUnread, isThreadUnread, type Project, type Session, type Task } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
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
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { Effect } from "effect";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { useAccountModels } from "../../../features/select-model";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { usePullRequestStore } from "../../../shared/model";
import {
  useTaskThreadUsage,
  useTaskUsageTotal,
  type TaskThreadUsage,
} from "../model/task-thread-usage";
import { useTaskPrompt } from "../model/use-task-prompt";
import { taskForge } from "../model/use-task-pull-requests";
import { useThread } from "../model/use-thread";
import { TaskPullRequests } from "./TaskPullRequests";
import { statusLabels, TaskThread } from "./TaskThread";
import { TaskUsage } from "./TaskUsage";
import { TaskWorkbench, type WorkbenchChat } from "./TaskWorkbench";

export function TaskPage({ taskId }: { taskId: string }) {
  const { view } = useDesktopState();
  const opened =
    view.status === "ready" ? view.snapshot.tasks.find((item) => item.id === taskId) : undefined;

  const exists = opened !== undefined;
  const lastActivityAt = opened?.lastActivityAt;
  // SAFETY: an agent Task is read Thread by Thread, when each Thread tab is visible.
  const unread = opened !== undefined && !opened.harnessId && isTaskUnread(opened, []);
  const readActivity = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!exists) return;
    void desktop
      .request({ type: "select-task", taskId })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [taskId, exists]);

  useEffect(() => {
    if (lastActivityAt === undefined) return;
    const activityKey = `${taskId}@${lastActivityAt}`;

    if (readActivity.current === activityKey) return;
    readActivity.current = activityKey;

    if (!unread) return;
    void desktop
      .request({ type: "set-task-read", taskId, read: true })
      .catch(() => toast.error("Couldn't mark this task as read."));
  }, [taskId, lastActivityAt, unread]);

  if (view.status !== "ready")
    return (
      <div role="status" className="flex items-center justify-center p-6">
        <ThinkingShimmer>Loading task…</ThinkingShimmer>
      </div>
    );

  const task = view.snapshot.tasks.find((item) => item.id === taskId);
  const project = view.snapshot.projects.find((item) => item.id === task?.projectId);

  if (!task || !project)
    return (
      <Empty role="region" aria-labelledby="task-not-found-title">
        <EmptyHeader>
          <EmptyTitle>
            <h1 id="task-not-found-title">Task not found</h1>
          </EmptyTitle>
          <EmptyDescription>
            This Task is no longer available. Start another Task or choose a Project.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link to="/" />}>New task</Button>
          <Button variant="outline" render={<Link to="/settings/projects" />}>
            View Projects
          </Button>
        </EmptyContent>
      </Empty>
    );

  const sessions = view.snapshot.sessions.filter((session) => session.taskId === task.id);

  return task.harnessId ? (
    <AgentTaskWorkbench key={task.id} task={task} project={project} sessions={sessions} />
  ) : (
    <TaskWorkbench
      task={task}
      project={project}
      sessions={sessions}
      workspaceSummary={<WorkspaceSummary task={task} project={project} />}
    >
      {({ showPullRequests }) => (
        <section className="mx-auto w-full max-w-6xl px-6 py-6">
          <TaskPullRequests task={task} project={project} onDetails={showPullRequests} />
        </section>
      )}
    </TaskWorkbench>
  );
}

function AgentTaskWorkbench({
  task,
  project,
  sessions,
}: {
  task: Task;
  project: Project;
  sessions: ReadonlyArray<Session>;
}) {
  const { view } = useDesktopState();
  const chatUsage = useTaskThreadUsage();
  const activity =
    view.status === "ready"
      ? view.snapshot.activity.filter((entry) => entry.taskId === task.id)
      : [];

  return (
    <TaskWorkbench
      task={task}
      project={project}
      sessions={sessions}
      changesRevision={activity.map((entry) => `${entry.threadId}:${entry.status}`).join()}
      workspaceReason={
        activity.some((entry) => entry.status === "preparing")
          ? "Workspaces are still being prepared."
          : project.repositories.length === 0
            ? "This Project has no repositories."
            : "This Task has no prepared repository workspace."
      }
      costDetails={<TaskCost task={task} chats={chatUsage} />}
      workspaceSummary={<WorkspaceSummary task={task} project={project} />}
    >
      {(chat) => (
        <ChatPane key={chat.threadId} task={task} project={project} chat={chat} usage={chatUsage} />
      )}
    </TaskWorkbench>
  );
}

function TaskCost({ task, chats }: { task: Task; chats: TaskThreadUsage }) {
  const catalog = useAccountModels(task.agentAccountId);
  const total = useTaskUsageTotal(chats);

  return (
    <TaskUsage
      usage={total.usage}
      modelNames={new Map(catalog.all.map((model) => [model.id, model.name]))}
      loading={total.loading}
      error={total.error}
    />
  );
}

function ChatPane({
  task,
  project,
  chat,
  usage,
}: {
  task: Task;
  project: Project;
  chat: WorkbenchChat;
  usage: TaskThreadUsage;
}) {
  const { threadId } = chat;
  const thread = useThread(task.id, threadId);
  const prompt = useTaskPrompt(task, threadId, thread);
  const { connectionLost, view } = useDesktopState();
  const record =
    view.status === "ready"
      ? view.snapshot.threads.find((item) => item.id === threadId)
      : undefined;

  const readKey =
    record && chat.composerVisible && isThreadUnread(record)
      ? `${threadId}@${record.lastActivityAt}`
      : undefined;

  const marked = useRef<string | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const cancelling = useRef(false);
  const mounted = useRef(true);
  const active = ["preparing", "running", "awaiting-approval"].includes(thread.status);
  const approval = thread.approvals[0];
  const { events, loading, error } = thread;
  const named = (label: string) => (chat.title === "Thread" ? label : `${label} in ${chat.title}`);
  const stopReason = connectionLost
    ? "Reconnect before stopping the agent."
    : thread.loading
      ? "Restore thread history before stopping the agent."
      : thread.error
        ? "Restore the connection and thread history before stopping the agent."
        : stopping
          ? "Waiting for the agent to stop."
          : undefined;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    usage.report(threadId, { events, loading, error });
  }, [usage, threadId, events, loading, error]);

  useEffect(() => () => usage.forget(threadId), [usage, threadId]);

  useEffect(() => {
    if (!readKey || marked.current === readKey) return;
    marked.current = readKey;
    void desktop
      .request({ type: "set-thread-read", taskId: task.id, threadId, read: true })
      .catch(() => toast.error("Couldn't mark this thread as read."));
  }, [readKey, task.id, threadId]);

  async function stop() {
    if (!active || connectionLost || thread.loading || thread.error || cancelling.current) return;

    cancelling.current = true;
    setStopping(true);
    setStopError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () => desktop.cancelRun(task.id, threadId),
        catch: (failure) => failure,
      }).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) setStopError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            cancelling.current = false;

            if (mounted.current) setStopping(false);
          }),
        ),
      ),
    );
  }

  return (
    <>
      {chat.header &&
        createPortal(
          <>
            <span role="status" className="sr-only">
              {chat.title === "Thread" ? "" : `${chat.title}: `}
              {thread.loading
                ? "Restoring thread…"
                : approval
                  ? statusLabels["awaiting-approval"]
                  : statusLabels[thread.status]}
            </span>
            {approval && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={named("Review pending approval")}
                disabled={connectionLost || thread.loading || Boolean(thread.error)}
                onClick={() => chat.showChat(`approval-${approval.approvalId}`)}
              >
                Review approval
              </Button>
            )}
            {(active || stopping) && (
              <span
                aria-hidden={chat.composerVisible || undefined}
                inert={chat.composerVisible}
                className={`transition-all transition-discrete duration-150 ease-out starting:opacity-0 motion-reduce:transition-none ${chat.composerVisible ? "hidden opacity-0" : "inline-flex opacity-100"}`}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  title={named("Stop agent")}
                  aria-label={named("Stop agent")}
                  aria-busy={stopping || undefined}
                  aria-describedby={stopReason ? `header-stop-reason-${threadId}` : undefined}
                  disabled={Boolean(stopReason)}
                  onClick={() => void stop()}
                >
                  {stopping ? (
                    <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
                  ) : (
                    <IconStop aria-hidden="true" className="size-3.5" />
                  )}
                  Stop agent
                </Button>
                {stopReason && (
                  <span id={`header-stop-reason-${threadId}`} className="sr-only">
                    {stopReason}
                  </span>
                )}
              </span>
            )}
          </>,
          chat.header,
        )}
      <TaskThread
        task={task}
        project={project}
        threadId={threadId}
        thread={thread}
        stop={stop}
        stopping={stopping}
        stopReason={stopReason}
        stopError={stopError}
        pullRequests={
          task.workspaces.length > 0 && (
            <TaskPullRequests
              task={task}
              project={project}
              prompt={prompt}
              onDetails={chat.showPullRequests}
            />
          )
        }
      />
    </>
  );
}

function WorkspaceSummary({ task, project }: { task: Task; project: Project }) {
  const { connectionLost } = useDesktopState();
  const pullRequests = usePullRequestStore((store) => store.tasks[task.id]?.pullRequests);
  const forge = taskForge(task, project.repositories, pullRequests);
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
    void desktop.refreshTask(task.id).then(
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
  }, [task.id, refresh]);

  const showError =
    Boolean(inspection.error) && (inspection.source === "request" || !connectionLost);

  const workspaces = task.workspaces.map((workspace) => ({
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
        aria-label={`Task workspaces: ${summary}${showError ? ", refresh failed" : ""}`}
        className="flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        {(forge === "github" || forge === "gitlab") && (
          <RepositoryIcon repository={{ provider: forge, avatarUrl: null }} />
        )}
        <IconBranch aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{summary}</span>
        {showError && <span className="shrink-0 text-destructive">· Refresh failed</span>}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--available-height) w-96 max-w-(--available-width)"
      >
        <ScrollArea
          className="flex min-h-0 flex-col"
          viewportProps={{ role: "region", "aria-label": "Task workspaces" }}
        >
          <div className="space-y-3 p-1">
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
            {task.mode === "checkout" && (
              <Alert role="note">
                <AlertTitle>Existing checkout</AlertTitle>
                <AlertDescription>
                  Changes affect the existing checkout directly, including uncommitted files.
                  Opening this Task does not discard or stage existing changes.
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
                      ["Mode", task.mode === "checkout" ? "Existing checkout" : "New worktree"],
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
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
