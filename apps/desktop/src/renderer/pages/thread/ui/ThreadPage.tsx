import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";

export function ThreadPage({ threadId }: { threadId: string }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return <p role="status">Loading thread…</p>;

  const thread = view.snapshot.threads.find((item) => item.id === threadId);
  const project = view.snapshot.projects.find((item) => item.id === thread?.projectId);
  const repository = project?.repositories.find((item) => item.id === thread?.repositoryId);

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
    <section className="mx-auto w-full max-w-3xl space-y-8 px-6 py-10">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold break-words">{thread.name}</h1>
        <p className="text-sm text-muted-foreground">A separate Git worktree for this thread.</p>
      </header>
      <dl className="space-y-6">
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
          <dd className="font-mono text-sm break-all">{thread.branch}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Workspace</dt>
          <dd className="font-mono text-sm break-all">{thread.workspacePath}</dd>
        </div>
      </dl>
    </section>
  );
}
