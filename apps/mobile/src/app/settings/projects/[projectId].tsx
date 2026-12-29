import type { Project, Repository } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useRemote } from "../../../model/remote";
import {
  ArchiveProjectSheet,
  DeleteProjectSheet,
  ProjectTextSheet,
  ProjectView,
  RepositoryRowView,
  RepositorySheet,
} from "../../../screens/settings/projects/projectId-view";
import { useSave } from "../../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../../settings/server-page";
import { Empty } from "../../../ui/feedback";
import { PickSheet } from "../../../ui/pick-sheet";
import { goBack } from "../../../ui/screen";
import { toast } from "../../../ui/toast";

function BranchSheet({
  environmentKey,
  project,
  repository,
  onClose,
}: {
  readonly environmentKey: string;
  readonly project: Project;
  readonly repository: Repository;
  readonly onClose: () => void;
}) {
  const remote = useRemote(
    environmentKey,
    { type: "repository-branches", projectId: project.id, repositoryId: repository.id },
    "repository-branches",
    { timeoutMs: 30_000 },
  );

  const { save } = useSave(environmentKey);
  const { branches = [], defaultBranch = null } = remote.value ?? {};

  return (
    <PickSheet<string | null>
      open
      title="Base branch"
      search="Search branches"
      empty={remote.error ?? "Reading the branches…"}
      note="New worktrees start from it, and pull requests target it."
      value={repository.baseBranch}
      options={[
        { value: null, label: defaultBranch ? `${defaultBranch} (default)` : "Git default" },
        ...branches
          .filter((branch) => branch !== defaultBranch)
          .map((branch) => ({ value: branch, label: branch })),
      ]}
      onClose={onClose}
      onPick={(branch) => {
        onClose();

        if (branch !== repository.baseBranch)
          void save({
            type: "set-repository-base-branch",
            projectId: project.id,
            repositoryId: repository.id,
            branch,
          });
      }}
    />
  );
}

function ProjectPage({
  environment,
  snapshot,
  editable,
  project,
}: ServerPage & { readonly project: Project }) {
  const { pending, busy, save } = useSave(environment.key);
  const [sheet, setSheet] = useState<"name" | "archive" | "delete" | "path" | null>(null);
  const [text, setText] = useState("");
  const [branchOf, setBranchOf] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const missions = snapshot.missions.filter((mission) => mission.projectId === project.id);
  const ids = new Set(missions.map((mission) => mission.id));
  const running =
    snapshot.activity.some((entry) => ids.has(entry.missionId)) ||
    snapshot.sessions.some(
      (session) =>
        session.kind === "terminal" && session.status === "running" && ids.has(session.missionId),
    );

  const worktrees = missions.reduce(
    (count, mission) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  const archived = project.archivedAt !== null;
  const repository = project.repositories.find((entry) => entry.id === opened);
  const branching = project.repositories.find((entry) => entry.id === branchOf);

  return (
    <ProjectView
      name={project.name}
      server={environment.label}
      missions={missions.length}
      repositories={project.repositories.length}
      archived={archived}
      editable={editable}
      restoring={busy}
      onRestore={() =>
        void save({ type: "set-project-archived", projectId: project.id, archived: false })
      }
      onName={() => {
        setText(project.name);
        setSheet("name");
      }}
      onAddRepository={() =>
        router.push({ pathname: "/settings/project-add", params: { projectId: project.id } })
      }
      onArchive={() => setSheet("archive")}
      onDelete={() => {
        setText("");
        setSheet("delete");
      }}
      sheets={
        <>
          <RepositorySheet
            open={repository !== undefined && sheet === null}
            name={repository?.name}
            branch={repository?.baseBranch}
            folder={repository?.repositoryPath}
            remote={repository?.remoteUrl}
            onClose={() => setOpened(null)}
            onBranch={() => {
              if (!repository) return;
              setOpened(null);
              setBranchOf(repository.id);
            }}
            onFolder={() => {
              if (!repository) return;
              setText(repository.repositoryPath);
              setSheet("path");
            }}
          />
          {branching ? (
            <BranchSheet
              environmentKey={environment.key}
              project={project}
              repository={branching}
              onClose={() => setBranchOf(null)}
            />
          ) : null}
          <ProjectTextSheet
            open={sheet === "name" || sheet === "path"}
            asks={sheet === "path" ? "path" : "name"}
            server={environment.label}
            text={text}
            busy={busy}
            onText={setText}
            onClose={() => setSheet(null)}
            onSave={() =>
              void save(
                sheet === "path" && repository
                  ? {
                      type: "relocate-repository",
                      projectId: project.id,
                      repositoryId: repository.id,
                      path: text.trim(),
                    }
                  : { type: "rename-project", projectId: project.id, name: text.trim() },
              ).then((done) => done && setSheet(null))
            }
          />
          <ArchiveProjectSheet
            open={sheet === "archive"}
            name={project.name}
            archiving={pending === "set-project-archived"}
            onClose={() => setSheet(null)}
            onArchive={() =>
              void save({
                type: "set-project-archived",
                projectId: project.id,
                archived: true,
              }).then((done) => {
                if (!done) return;
                setSheet(null);
                toast(`${project.name} archived`, { icon: "archive" });
              })
            }
          />
          <DeleteProjectSheet
            open={sheet === "delete"}
            name={project.name}
            typed={text}
            missions={missions.length}
            worktrees={worktrees}
            running={running}
            deleting={pending === "delete-project"}
            onTyped={setText}
            onClose={() => setSheet(null)}
            onDelete={() =>
              void save({ type: "delete-project", projectId: project.id }).then((done) => {
                if (!done) return;
                toast(`${project.name} deleted`, { icon: "delete" });
                goBack("/settings/projects");
              })
            }
          />
        </>
      }
    >
      {project.repositories.map((entry) => (
        <RepositoryRowView
          key={entry.id}
          name={entry.name}
          folder={entry.repositoryPath}
          branch={entry.baseBranch}
          onPress={editable ? () => setOpened(entry.id) : undefined}
        />
      ))}
    </ProjectView>
  );
}

export default function ProjectScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();

  return (
    <ServerPageScreen title="Project">
      {(page) => {
        const project = page.snapshot.projects.find((entry) => entry.id === projectId);

        return project ? (
          <ProjectPage {...page} project={project} />
        ) : (
          <Empty icon="folder-open" title="Project not found" />
        );
      }}
    </ServerPageScreen>
  );
}
