import type { Mission } from "@chef/domain";
import { useSidebar } from "@chef/ui/components/sidebar";
import { useLocation } from "@tanstack/react-router";
import { useId, useState } from "react";

import { useUnarchiveMission } from "../features/archive-mission";
import { DeleteMissionDialog } from "../features/delete-mission";
import { busyMissionIds, type DesktopView, useDesktopState, listedServers } from "../shared/api";
import { MissionBadges, useHasMissionBadges, useHasPluginMenuItems } from "../shared/plugins";
import {
  ArchivedMissionContextMenuItems,
  ArchivedMissionMoreActions,
} from "../widgets/mission-actions";
import { ArchivedMissionItemView, ArchivedMissionsView } from "./ArchivedMissionsView";
import { PruneAllArchived } from "./PruneAllArchived";
import { InServer } from "./ServerScope";
import { useSidebarSelection } from "./sidebar-selection";
import { SelectionMenuItems } from "./SidebarSelection";

type ArchivedMission = { mission: Mission; projectName: string; archivedAt: string };

function archivedMissions(
  snapshots: ReadonlyArray<Extract<DesktopView, { status: "ready" }>["snapshot"]>,
): ReadonlyArray<ArchivedMission> {
  return snapshots
    .flatMap(({ missions, projects }) => {
      const names = new Map(
        projects.flatMap((project) =>
          project.archivedAt === null ? [[project.id, project.name] as const] : [],
        ),
      );

      return missions.flatMap((mission) => {
        const projectName =
          mission.projectId === null ? "No project" : names.get(mission.projectId);

        return mission.archivedAt === null || projectName === undefined
          ? []
          : [{ mission, projectName, archivedAt: mission.archivedAt }];
      });
    })
    .toSorted((left, right) => right.archivedAt.localeCompare(left.archivedAt));
}

export function ArchivedMissions({ view }: { view: DesktopView }) {
  const { servers } = useDesktopState();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [open, setOpen] = useState(false);

  if (view.status !== "ready") return null;

  const snapshots = [
    view.snapshot,
    ...listedServers(servers).flatMap((server) => (server.snapshot ? [server.snapshot] : [])),
  ];

  const archived = archivedMissions(snapshots);

  return (
    <ArchivedMissionsView
      open={open}
      onOpenChange={setOpen}
      count={archived.length}
      prune={
        <PruneAllArchived
          missions={archived.map(({ mission }) => mission)}
          busy={busyMissionIds(snapshots)}
        />
      }
    >
      {archived.map(({ mission, projectName }) => (
        <InServer key={mission.id} id={mission.id}>
          <ArchivedMissionItem
            mission={mission}
            projectName={projectName}
            current={pathname === `/missions/${mission.id}`}
          />
        </InServer>
      ))}
    </ArchivedMissionsView>
  );
}

function ArchivedMissionItem({
  mission,
  projectName,
  current,
}: {
  mission: Mission;
  projectName: string;
  current: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  const { server } = useDesktopState();
  const { selected, bulk } = useSidebarSelection(`archived:${mission.id}`);
  const { unarchive, pending } = useUnarchiveMission(mission);
  const [deleting, setDeleting] = useState(false);
  const badgesId = useId();
  const hasBadges = useHasMissionBadges();
  const hasMore = useHasPluginMenuItems("mission-menu");
  const menu = {
    mission,
    restoreLabel: "Unarchive",
    disabled: pending,
    onRestore: () => void unarchive(),
    onDelete: () => setDeleting(true),
  } as const;

  return (
    <ArchivedMissionItemView
      missionId={mission.id}
      name={mission.name}
      title={[mission.name, projectName, server?.name].filter(Boolean).join(" · ")}
      current={current}
      selected={selected}
      pending={pending}
      badges={<MissionBadges mission={mission} id={badgesId} icons />}
      badgesId={hasBadges ? badgesId : undefined}
      contextMenu={bulk ? <SelectionMenuItems /> : <ArchivedMissionContextMenuItems {...menu} />}
      renderMoreActions={
        hasMore
          ? (onOpenChange) => (
              <ArchivedMissionMoreActions {...menu} size="icon-xs" onOpenChange={onOpenChange} />
            )
          : undefined
      }
      dialog={<DeleteMissionDialog mission={mission} open={deleting} onOpenChange={setDeleting} />}
      onOpen={() => setOpenMobile(false)}
      onUnarchive={menu.onRestore}
      onDelete={menu.onDelete}
    />
  );
}
