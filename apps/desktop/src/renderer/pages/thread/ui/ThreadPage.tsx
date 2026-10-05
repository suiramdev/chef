import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ThreadTerminal } from "./ThreadTerminal";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();
  const thread =
    view.status === "ready"
      ? view.snapshot.threads.find((item) => item.id === threadId)
      : undefined;

  const project =
    view.status === "ready"
      ? view.snapshot.projects.find((item) => item.id === thread?.projectId)
      : undefined;

  const repository = project?.repositories.find((item) => item.id === thread?.repositoryId);
  const [refresh, setRefresh] = useState(0);
  const [inspection, setInspection] = useState<{
    threadId: string;
    pending: boolean;
    error?: string;
  }>();

  const available = !!thread;

  useEffect(() => {
    if (!available) return;
    let current = true;
    setInspection({ threadId, pending: true });
    void desktop.refreshThread(threadId).then(
      () => {
        if (current) setInspection({ threadId, pending: false });
      },
      (failure: Error) => {
        if (current) setInspection({ threadId, pending: false, error: userMessage(failure) });
      },
    );

    return () => {
      current = false;
    };
  }, [threadId, available, refresh]);

  if (view.status !== "ready") return <p role="status">Loading thread…</p>;

  if (!thread || !project || !repository)
    return (
      <section className="mx-auto w-full max-w-3xl space-y-4 px-6 py-10">
        <h1 className="text-xl font-semibold">Thread not found</h1>
        <p role="alert">
          This thread isn’t available. Choose another thread or return to your projects.
        </p>
        <Button variant="outline" render={<Link to="/settings/projects" />}>
          View projects
        </Button>
      </section>
    );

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
          disabled={inspection?.threadId === threadId && inspection.pending}
          onClick={() => setRefresh((value) => value + 1)}
        >
          Refresh
        </Button>
        {inspection?.threadId === threadId && inspection.error && (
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
          <dt className="text-sm text-muted-foreground">Repository</dt>
          <dd className="break-words">{repository.name}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Branch</dt>
          <dd className="font-mono text-sm break-all">
            {inspection?.threadId !== threadId || inspection.pending
              ? "Checking checkout…"
              : inspection.error
                ? "Unavailable"
                : (thread.branch ?? "Detached HEAD")}
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Mode</dt>
          <dd>{thread.mode === "checkout" ? "Existing checkout" : "New worktree"}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Workspace</dt>
          <dd className="font-mono text-sm break-all">{thread.workspacePath}</dd>
        </div>
      </dl>
      <ThreadTerminal
        key={thread.id}
        threadId={thread.id}
        session={view.snapshot.sessions.findLast((session) => session.threadId === thread.id)}
      />
    </section>
  );
}
