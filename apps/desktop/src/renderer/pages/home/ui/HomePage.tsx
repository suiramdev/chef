import { IconBubbles } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbles";
import { IconCompassRound } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCompassRound";
import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { CreateThreadDrawer } from "../../../features/create-thread";
import { ProjectDrawer } from "../../../features/manage-project";
import { desktop, useDesktopState } from "../../../shared/api";

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <section className="m-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-lg border bg-card text-muted-foreground [&_svg]:size-5"
      >
        {icon}
      </span>
      <h1 className="mt-4 text-base font-semibold">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
      <div className="mt-5">{action}</div>
    </section>
  );
}

export function HomePage() {
  const { view } = useDesktopState();
  useEffect(() => {
    if (view.status !== "ready") return;
    void desktop
      .request({ type: "select-project", projectId: null })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [view.status]);

  if (view.status !== "ready") return null;
  if (view.snapshot.projects.length === 0)
    return (
      <EmptyState
        icon={<IconFolders />}
        title="No projects yet"
        description="Start from a local repository, a Git remote, or an empty group."
        action={
          <ProjectDrawer
            trigger={
              <Button type="button" size="sm">
                <IconPlusMedium aria-hidden="true" />
                New project
              </Button>
            }
          />
        }
      />
    );

  return (
    <EmptyState
      icon={<IconBubbles />}
      title="No thread open"
      description="Choose a thread from the sidebar or create a new branch and worktree."
      action={
        <CreateThreadDrawer
          trigger={
            <Button type="button" size="sm">
              New thread
            </Button>
          }
        />
      }
    />
  );
}

export function NotFoundPage() {
  return (
    <EmptyState
      icon={<IconCompassRound />}
      title="Page not found"
      description="This destination isn’t available."
      action={
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Go home
        </Button>
      }
    />
  );
}
