import { IconCompassRound } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCompassRound";
import { Button } from "@chef/ui/components/button";
import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState } from "../../../shared/api";
import { useWallpaper } from "../model/wallpaper";
import { ActivityOverview } from "./ActivityOverview";
import { DitherHero } from "./DitherHero";
import { NewThreadComposer } from "./NewThreadComposer";
import { WallpaperMenu } from "./WallpaperMenu";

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

export function HomePage({ initialProjectId }: { initialProjectId?: string }) {
  const { view } = useDesktopState();
  const { wallpaper, choose, reset } = useWallpaper();
  const draftKey = useLocation({ select: (location) => location.state.__TSR_key });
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
      <div className="absolute end-3 top-3 z-10">
        <WallpaperMenu wallpaper={wallpaper} onChoose={choose} onReset={reset} />
      </div>
      <NewThreadComposer
        key={`${draftKey}:${initialProjectId ?? ""}`}
        initialProjectId={initialProjectId}
      />
      {projects.length > 0 && <ActivityOverview projects={projects} />}
    </div>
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
