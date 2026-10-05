import type { Project, Session, Thread } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ThreadConversation } from "./ThreadConversation";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { ThreadTerminal } from "./ThreadTerminal";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return <p role="status">Loading thread…</p>;
  const thread = view.snapshot.threads.find((item) => item.id === threadId);
  const project = view.snapshot.projects.find((item) => item.id === thread?.projectId);

  if (!thread || !project)
    return (
      <section className="mx-auto w-full max-w-3xl space-y-4 px-6 py-10">
        <h1 className="text-xl font-semibold">Thread not found</h1>
        <p role="alert">
          This thread isn’t available. Choose another thread or return to your Projects.
        </p>
        <Button variant="outline" render={<Link to="/settings/projects" />}>
          View Projects
        </Button>
      </section>
    );

  return thread.harnessId ? (
    <ThreadConversation key={thread.id} thread={thread} project={project} />
  ) : (
    <WorkspaceThread
      key={thread.id}
      thread={thread}
      project={project}
      sessions={view.snapshot.sessions.filter((session) => session.threadId === thread.id)}
    />
  );
}

function WorkspaceThread({
  thread,
  project,
  sessions,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
}) {
  const id = useId();
  const [refresh, setRefresh] = useState(0);
  const [inspection, setInspection] = useState<{ pending: boolean; error?: string }>({
    pending: true,
  });

  const [repositoryId, setRepositoryId] = useState<string | null>(
    thread.workspaces.length === 1 ? (thread.workspaces[0]?.repositoryId ?? null) : null,
  );

  const session = sessions.findLast(
    (item) =>
      item.repositoryId === repositoryId || (thread.workspaces.length === 1 && !item.repositoryId),
  );

  useEffect(() => {
    let current = true;
    setInspection({ pending: true });
    void desktop.refreshThread(thread.id).then(
      () => {
        if (current) setInspection({ pending: false });
      },
      (failure) => {
        if (current) setInspection({ pending: false, error: userMessage(failure) });
      },
    );

    return () => {
      current = false;
    };
  }, [thread.id, refresh]);

  return (
    <section className="mx-auto w-full max-w-6xl space-y-8 px-6 py-6">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold break-words">{thread.name}</h1>
        <p className="text-sm text-muted-foreground">
          {thread.mode === "checkout"
            ? "The repository’s existing checkout. Changes here affect that checkout directly."
            : "A separate Git worktree for this thread."}
        </p>
        <Button
          variant="outline"
          disabled={inspection.pending}
          onClick={() => setRefresh((value) => value + 1)}
        >
          Refresh
        </Button>
        {inspection.error && (
          <p role="alert" className="text-sm text-destructive">
            {inspection.error}
          </p>
        )}
      </header>
      <dl aria-label="Thread details" className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Project</dt>
          <dd className="break-words">
            <Link
              to="/settings/projects/$projectId"
              params={{ projectId: project.id }}
              className="underline underline-offset-4"
            >
              {project.name}
            </Link>
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Mode</dt>
          <dd>{thread.mode === "checkout" ? "Existing checkout" : "New worktree"}</dd>
        </div>
        {thread.workspaces.map((workspace) => {
          const repository = project.repositories.find(
            (item) => item.id === workspace.repositoryId,
          );

          return (
            <div key={workspace.repositoryId} className="space-y-3 sm:col-span-2">
              <div className="space-y-1">
                <dt className="text-sm text-muted-foreground">Repository</dt>
                <dd className="break-words">{repository?.name ?? "Repository unavailable"}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm text-muted-foreground">Branch</dt>
                <dd className="font-mono text-sm break-all">
                  {inspection.pending
                    ? "Checking checkout…"
                    : inspection.error
                      ? "Unavailable"
                      : (workspace.branch ?? "Detached HEAD")}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm text-muted-foreground">Workspace</dt>
                <dd className="font-mono text-sm break-all">{workspace.workspacePath}</dd>
              </div>
            </div>
          );
        })}
      </dl>
      <ThreadPullRequests thread={thread} project={project} />
      {thread.workspaces.length > 1 && (
        <div className="space-y-2">
          <label htmlFor={`${id}-terminal-repository`} className="text-sm font-medium">
            Terminal repository
          </label>
          <Select
            value={repositoryId}
            items={thread.workspaces.map((workspace) => ({
              value: workspace.repositoryId,
              label:
                project.repositories.find((repository) => repository.id === workspace.repositoryId)
                  ?.name ?? workspace.repositoryId,
            }))}
            onValueChange={setRepositoryId}
          >
            <SelectTrigger id={`${id}-terminal-repository`}>
              <SelectValue placeholder="Choose a workspace" />
            </SelectTrigger>
            <SelectContent>
              {thread.workspaces.map((workspace) => (
                <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                  {project.repositories.find(
                    (repository) => repository.id === workspace.repositoryId,
                  )?.name ?? workspace.repositoryId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {repositoryId ? (
        <ThreadTerminal
          key={`${thread.id}:${repositoryId}`}
          threadId={thread.id}
          repositoryId={repositoryId}
          session={session}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Choose an available workspace before opening a terminal.
        </p>
      )}
    </section>
  );
}
