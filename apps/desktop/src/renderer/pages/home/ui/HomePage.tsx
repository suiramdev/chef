import { useEffect } from "react";
import { toast } from "sonner";

import { useSetupStore } from "../../../features/setup";
import { desktop, useDesktopState } from "../../../shared/api";
import { useWallpaper } from "../../../shared/model";
import { ServerScope } from "../../../shared/ui/server-scope";
import { ActivityOverview } from "../../../widgets/activity-overview";
import { DitherHero } from "../../../widgets/dither-hero";
import { useComposerServer } from "../model/composer-server";
import { FirstMissionIdeas } from "./FirstMissionIdeas";
import { HomePageView, NotFoundPageView } from "./HomePageView";
import { NewMissionComposer } from "./NewMissionComposer";

export function HomePage({ initialProjectId }: { initialProjectId?: string | null }) {
  const { view } = useDesktopState();
  const { wallpaper } = useWallpaper();
  const firstMission = useSetupStore(
    ({ phase, step }) => phase === "running" && step === "mission",
  );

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
    <HomePageView
      hero={<DitherHero wallpaper={wallpaper} />}
      composer={
        <ServerScope server={destination.server}>
          <NewMissionComposer
            initialProjectId={initialProjectId}
            destination={destination}
            firstMission={firstMission}
          />
        </ServerScope>
      }
      ideas={firstMission && <FirstMissionIdeas projectId={selectedProjectId ?? null} />}
      activity={!firstMission && projects.length > 0 && <ActivityOverview projects={projects} />}
    />
  );
}

export function NotFoundPage() {
  return <NotFoundPageView />;
}
