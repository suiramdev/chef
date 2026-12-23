import { Button } from "@chef/ui/components/button";
import { IconCompass } from "@pixilui/icons/react/compass";
import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState } from "../../../shared/api";
import { useWallpaper } from "../../../shared/model";
import { ServerScope } from "../../../shared/ui/server-scope";
import { ActivityOverview } from "../../../widgets/activity-overview";
import { useComposerServer } from "../model/composer-server";
import { DitherHero } from "./DitherHero";
import { NewMissionComposer } from "./NewMissionComposer";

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

export function HomePage({ initialProjectId }: { initialProjectId?: string | null }) {
  const { view } = useDesktopState();
  const { wallpaper } = useWallpaper();
  const destination = useComposerServer(initialProjectId);
  const selectedProjectId =
    view.status === "ready" &&
    view.snapshot.projects.some(
      (project) => project.id === initialProjectId && project.archivedAt === null,
    )
      ? initialProjectId
      : null;

  useEffect(() => {
    if (view.status !== "ready") return;
    void desktop
      .request({ type: "select-project", projectId: selectedProjectId ?? null })
      .catch(() => toast.error("Couldn't save your last destination."));
  }, [view.status, selectedProjectId]);

  if (view.status !== "ready") return null;
  const projects = view.snapshot.projects.filter((project) => project.archivedAt === null);

  return (
    <div className="relative flex flex-1 flex-col">
      <DitherHero wallpaper={wallpaper} />
      <ServerScope server={destination.server}>
        <NewMissionComposer initialProjectId={initialProjectId} destination={destination} />
      </ServerScope>
      {projects.length > 0 && <ActivityOverview projects={projects} />}
    </div>
  );
}

export function NotFoundPage() {
  return (
    <EmptyState
      icon={<IconCompass />}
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
