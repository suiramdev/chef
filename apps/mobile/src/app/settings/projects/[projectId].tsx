import { plural } from "@chef/client-runtime/plural";
import type { Project, Repository } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useRemote } from "../../../model/remote";
import { useSave } from "../../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../../settings/server-page";
import { Button } from "../../../ui/controls";
import { Banner, Empty } from "../../../ui/feedback";
import { Field } from "../../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../../ui/list";
import { PickSheet } from "../../../ui/pick-sheet";
import { goBack } from "../../../ui/screen";
import { Sheet } from "../../../ui/sheet";
import { Txt } from "../../../ui/text";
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
    <>
      {archived ? (
        <View style={styles.banner}>
          <Banner
            icon="archive"
            title="Archived"
            detail="Hidden from missions."
            action={
              editable ? (
                <Button
                  label="Restore"
                  size="sm"
                  tone="secondary"
                  busy={busy}
                  onPress={() =>
                    void save({
                      type: "set-project-archived",
                      projectId: project.id,
                      archived: false,
                    })
                  }
                />
              ) : undefined
            }
          />
        </View>
      ) : null}
      <View style={styles.gap} />
      <Group>
        <Row
          title="Name"
          value={project.name}
          trail={editable ? "forward" : undefined}
          onPress={
            editable
              ? () => {
                  setText(project.name);
                  setSheet("name");
                }
              : undefined
          }
        />
        <Row title="Missions" value={String(missions.length)} />
      </Group>
      <SectionHeader title="Repositories" count={project.repositories.length} />
      <Group>
        {project.repositories.map((entry) => (
          <Row
            key={entry.id}
            icon="git-branch"
            title={entry.name}
            detail={entry.repositoryPath}
            value={entry.baseBranch}
            trail={editable ? "forward" : undefined}
            onPress={editable ? () => setOpened(entry.id) : undefined}
          />
        ))}
        {editable && !archived ? (
          <Row
            icon="add"
            title="Add repository"
            onPress={() =>
              router.push({
                pathname: "/settings/project-add",
                params: { projectId: project.id },
              })
            }
          />
        ) : null}
      </Group>
      {editable ? (
        <>
          <View style={styles.gap} />
          <Group>
            {archived ? null : (
              <Row title="Archive project" icon="archive" onPress={() => setSheet("archive")} />
            )}
            <Row
              title="Delete project"
              icon="delete"
              tone="destructive"
              onPress={() => {
                setText("");
                setSheet("delete");
              }}
            />
          </Group>
        </>
      ) : null}
      <Sheet
        open={repository !== undefined && sheet === null}
        title={repository?.name}
        onClose={() => setOpened(null)}
      >
        {repository ? (
          <>
            <Group>
              <Row
                title="Base branch"
                value={repository.baseBranch ?? "Git default"}
                trail="forward"
                onPress={() => {
                  setOpened(null);
                  setBranchOf(repository.id);
                }}
              />
              <Row
                title="Folder"
                detail={repository.repositoryPath}
                trail="forward"
                onPress={() => {
                  setText(repository.repositoryPath);
                  setSheet("path");
                }}
              />
              {repository.remoteUrl ? <Row title="Remote" detail={repository.remoteUrl} /> : null}
            </Group>
          </>
        ) : null}
      </Sheet>
      {branching ? (
        <BranchSheet
          environmentKey={environment.key}
          project={project}
          repository={branching}
          onClose={() => setBranchOf(null)}
        />
      ) : null}
      <Sheet
        open={sheet === "name" || sheet === "path"}
        title={sheet === "path" ? "Where the repository is" : "Project name"}
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Save"
            busy={busy}
            disabled={!text.trim()}
            onPress={() =>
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
        }
      >
        <View style={styles.form}>
          <Field
            label={sheet === "path" ? `Folder on ${environment.label}` : "Name"}
            autoFocus
            mono={sheet === "path"}
            autoCapitalize={sheet === "path" ? "none" : "sentences"}
            autoCorrect={sheet !== "path"}
            value={text}
            onChangeText={setText}
          />
        </View>
      </Sheet>
      <Sheet
        open={sheet === "archive"}
        title={`Archive ${project.name}?`}
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Archive"
            busy={pending === "set-project-archived"}
            onPress={() =>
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
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          The project and its missions are hidden. Nothing is deleted, and running agents keep
          working.
        </Txt>
      </Sheet>
      <Sheet
        open={sheet === "delete"}
        title={`Delete ${project.name}?`}
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Delete project"
            tone="destructive"
            busy={pending === "delete-project"}
            disabled={running || text.trim() !== project.name}
            onPress={() =>
              void save({ type: "delete-project", projectId: project.id }).then((done) => {
                if (!done) return;
                toast(`${project.name} deleted`, { icon: "delete" });
                goBack("/settings/projects");
              })
            }
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          {[
            missions.length === 0
              ? "This removes the project from Chef."
              : `This removes the project and ${plural(missions.length, "mission")}, including their conversations.`,
            worktrees > 0
              ? `Chef also deletes the ${plural(worktrees, "worktree")} it made for them, with any uncommitted changes.`
              : null,
            "Branches and your own checkouts stay on disk. This can’t be undone.",
          ]
            .filter(Boolean)
            .join(" ")}
        </Txt>
        <View style={styles.form}>
          <Field
            label={`Type ${project.name} to confirm`}
            value={text}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setText}
            error={running ? "Something is still running in this project. Stop it first." : null}
          />
        </View>
      </Sheet>
      <Note>{`Files live on ${environment.label}.`}</Note>
    </>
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

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16 },
  gap: { height: 12 },
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 14 },
});
