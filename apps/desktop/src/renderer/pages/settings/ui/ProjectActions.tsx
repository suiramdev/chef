import type { Project } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import {
  ArchiveProjectDialogView,
  DeleteProjectDialogView,
  ProjectMenuView,
} from "./ProjectActionsView";

export async function setProjectArchived(project: Project, archived: boolean): Promise<void> {
  try {
    await desktop.request({ type: "set-project-archived", projectId: project.id, archived });
  } catch (failure) {
    toast.error(userMessage(failure));

    return;
  }

  if (!archived) {
    toast.success(`${project.name} restored`);

    return;
  }

  toast.success(`${project.name} archived`, {
    action: {
      label: "Undo",
      onClick: () => {
        desktop
          .request({ type: "set-project-archived", projectId: project.id, archived: false })
          .catch((failure: Error) => toast.error(userMessage(failure)));
      },
    },
  });
}

export function ProjectMenu({ project }: { project: Project }) {
  const [dialog, setDialog] = useState<"archive" | "delete" | null>(null);
  const archived = project.archivedAt !== null;

  return (
    <>
      <ProjectMenuView
        name={project.name}
        archived={archived}
        onRestore={() => void setProjectArchived(project, false)}
        onArchive={() => setDialog("archive")}
        onDelete={() => setDialog("delete")}
      />
      <ArchiveProjectDialog
        project={project}
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
      />
      <DeleteProjectDialog
        key={dialog === "delete" ? "open" : "closed"}
        project={project}
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
      />
    </>
  );
}

function ArchiveProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const [pending, setPending] = useState(false);

  async function archive() {
    setPending(true);
    await setProjectArchived(project, true);
    setPending(false);
    onOpenChange(false);
  }

  return (
    <ArchiveProjectDialogView
      name={project.name}
      open={open}
      pending={pending}
      onOpenChange={onOpenChange}
      onArchive={() => void archive()}
    />
  );
}

function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  if (view.status !== "ready") return null;
  const missions = view.snapshot.missions.filter((mission) => mission.projectId === project.id);
  const missionIds = new Set(missions.map((mission) => mission.id));
  const worktrees = missions.reduce(
    (count, mission) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  const running =
    view.snapshot.activity.some((entry) => missionIds.has(entry.missionId)) ||
    view.snapshot.sessions.some(
      (session) =>
        session.kind === "terminal" &&
        session.status === "running" &&
        missionIds.has(session.missionId),
    );

  async function remove() {
    setPending(true);
    setError(undefined);

    try {
      await desktop.request({ type: "delete-project", projectId: project.id });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    }

    onOpenChange(false);
    toast.success(`${project.name} deleted`);
    await navigate({ to: "/settings/projects" });
  }

  return (
    <DeleteProjectDialogView
      name={project.name}
      open={open}
      missions={missions.length}
      worktrees={worktrees}
      running={running}
      pending={pending}
      error={error}
      onOpenChange={onOpenChange}
      onDelete={() => void remove()}
    />
  );
}
