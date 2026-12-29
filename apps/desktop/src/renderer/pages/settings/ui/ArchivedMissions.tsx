import { plural } from "@chef/client-runtime/plural";
import type { Mission } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { DeleteMissionDialog } from "../../../features/delete-mission";
import { desktop, useBusyMissionIds, useDesktopState, userMessage } from "../../../shared/api";
import { MissionBadges } from "../../../shared/plugins";
import {
  ArchivedMissionContextMenuItems,
  ArchivedMissionMoreActions,
} from "../../../widgets/mission-actions";
import {
  ArchivedMissionRowView,
  ArchivedMissionsView,
  ArchivedTime,
  SelectionBarView,
} from "./ArchivedMissionsView";
import { DeleteArchivedMissions } from "./DeleteArchivedMissions";
import { PruneArchivedMissions } from "./PruneArchivedMissions";

export function ArchivedMissionsSection() {
  const { view } = useDesktopState();
  const [selection, setSelection] = useState<ReadonlySet<Mission["id"]>>(new Set());
  const [pending, setPending] = useState(false);
  const busy = useBusyMissionIds();

  if (view.status !== "ready") return null;
  const projectNames = new Map(view.snapshot.projects.map((project) => [project.id, project.name]));
  const archived = view.snapshot.missions
    .flatMap((mission) =>
      mission.archivedAt === null ? [] : [{ mission, at: mission.archivedAt }],
    )
    .sort((left, right) => right.at.localeCompare(left.at));

  const selected = archived.flatMap(({ mission }) => (selection.has(mission.id) ? [mission] : []));

  if (selected.length !== selection.size)
    setSelection(new Set(selected.map((mission) => mission.id)));

  function toggle(missionId: Mission["id"], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);

      if (checked) next.add(missionId);
      else next.delete(missionId);

      return next;
    });
  }

  async function restore() {
    const [first, ...rest] = selected.map((mission) => mission.id);

    if (first === undefined || pending) return;
    setPending(true);

    try {
      await desktop.request({ type: "restore-archived-missions", missionIds: [first, ...rest] });
      setSelection(new Set());
      toast.success(`${plural(selected.length, "mission")} restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <ArchivedMissionsView
      prune={
        archived.length > 0 && (
          <PruneArchivedMissions missions={archived.map(({ mission }) => mission)} />
        )
      }
      selectionBar={
        <SelectionBarView
          total={archived.length}
          selected={selected.length}
          pending={pending}
          deleteAction={
            <DeleteArchivedMissions
              missions={selected}
              pending={pending}
              onPendingChange={setPending}
              onDeleted={() => setSelection(new Set())}
            />
          }
          onSelectAll={(checked) =>
            setSelection(new Set(checked ? archived.map(({ mission }) => mission.id) : []))
          }
          onRestore={() => void restore()}
          onClear={() => setSelection(new Set())}
        />
      }
    >
      {archived.length > 0 &&
        archived.map(({ mission, at }) => (
          <li key={mission.id}>
            <ArchivedMissionRow
              mission={mission}
              archivedAt={at}
              projectName={
                mission.projectId === null
                  ? "No project"
                  : (projectNames.get(mission.projectId) ?? "Unknown project")
              }
              running={busy.has(mission.id)}
              selected={selection.has(mission.id)}
              disabled={pending}
              onSelectedChange={(checked) => toggle(mission.id, checked)}
            />
          </li>
        ))}
    </ArchivedMissionsView>
  );
}

function ArchivedMissionRow({
  mission,
  archivedAt,
  projectName,
  running,
  selected,
  disabled,
  onSelectedChange,
}: {
  mission: Mission;
  archivedAt: string;
  projectName: string;
  running: boolean;
  selected: boolean;
  disabled: boolean;
  onSelectedChange: (checked: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function restore() {
    setPending(true);

    try {
      await desktop.request({
        type: "set-mission-archived",
        missionId: mission.id,
        archived: false,
      });

      toast.success(`“${mission.name}” restored`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setPending(false);
    }
  }

  const menu = {
    mission,
    restoreLabel: "Restore",
    disabled: pending || disabled,
    deletable: !running,
    onRestore: () => void restore(),
    onDelete: () => setDeleting(true),
  } as const;

  return (
    <>
      <ArchivedMissionRowView
        name={mission.name}
        projectName={projectName}
        archived={<ArchivedTime date={archivedAt} />}
        running={running}
        selected={selected}
        selectable={!disabled}
        disabled={pending || disabled}
        restoring={pending}
        badges={<MissionBadges mission={mission} />}
        moreActions={<ArchivedMissionMoreActions {...menu} size="icon-sm" />}
        menuItems={<ArchivedMissionContextMenuItems {...menu} />}
        onSelectedChange={onSelectedChange}
        onRestore={() => void restore()}
        onDelete={() => setDeleting(true)}
      />
      <DeleteMissionDialog mission={mission} open={deleting} onOpenChange={setDeleting} />
    </>
  );
}
