import type { Project, Thread } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ThreadConversation } from "./ThreadConversation";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { ThreadWorkbench } from "./ThreadWorkbench";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();
  const exists =
    view.status === "ready" && view.snapshot.threads.some((item) => item.id === threadId);

  // An opened Thread is the last destination that a launch without an explicit route restores.
  useEffect(() => {
    if (!exists) return;
    void desktop
      .request({ type: "select-thread", threadId })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [threadId, exists]);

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

  const sessions = view.snapshot.sessions.filter((session) => session.threadId === thread.id);

  return (
    <ThreadWorkbench key={thread.id} thread={thread} project={project} sessions={sessions}>
      {thread.harnessId ? (
        <ThreadConversation thread={thread} project={project} />
      ) : (
        <WorkspaceThread thread={thread} project={project} />
      )}
    </ThreadWorkbench>
  );
}

function WorkspaceThread({ thread, project }: { thread: Thread; project: Project }) {
  const [refresh, setRefresh] = useState(0);
  const [inspection, setInspection] = useState<{ pending: boolean; error?: string }>({
    pending: true,
  });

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
    </section>
  );
}
