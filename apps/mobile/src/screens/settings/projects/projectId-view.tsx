import { plural } from "@chef/client-runtime/plural";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../../../ui/controls";
import { Banner } from "../../../ui/feedback";
import { Field } from "../../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../../ui/list";
import { Sheet } from "../../../ui/sheet";
import { Txt } from "../../../ui/text";

export function ProjectView({
  name,
  server,
  missions,
  repositories,
  archived,
  editable,
  restoring = false,
  onRestore,
  onName,
  onAddRepository,
  onArchive,
  onDelete,
  children,
  sheets,
}: {
  readonly name: string;
  readonly server: string;
  readonly missions: number;
  readonly repositories: number;
  readonly archived: boolean;
  readonly editable: boolean;
  readonly restoring?: boolean;
  readonly onRestore: () => void;
  readonly onName: () => void;
  readonly onAddRepository: () => void;
  readonly onArchive: () => void;
  readonly onDelete: () => void;
  readonly children?: ReactNode;
  readonly sheets?: ReactNode;
}) {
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
                  busy={restoring}
                  onPress={onRestore}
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
          value={name}
          trail={editable ? "forward" : undefined}
          onPress={editable ? onName : undefined}
        />
        <Row title="Missions" value={String(missions)} />
      </Group>
      <SectionHeader title="Repositories" count={repositories} />
      <Group>
        {children}
        {editable && !archived ? (
          <Row icon="add" title="Add repository" onPress={onAddRepository} />
        ) : null}
      </Group>
      {editable ? (
        <>
          <View style={styles.gap} />
          <Group>
            {archived ? null : <Row title="Archive project" icon="archive" onPress={onArchive} />}
            <Row title="Delete project" icon="delete" tone="destructive" onPress={onDelete} />
          </Group>
        </>
      ) : null}
      {sheets}
      <Note>{`Files live on ${server}.`}</Note>
    </>
  );
}

export function RepositoryRowView({
  name,
  folder,
  branch,
  onPress,
}: {
  readonly name: string;
  readonly folder: string;
  readonly branch: string | null;
  readonly onPress?: () => void;
}) {
  return (
    <Row
      icon="git-branch"
      title={name}
      detail={folder}
      value={branch}
      trail={onPress ? "forward" : undefined}
      onPress={onPress}
    />
  );
}

export function RepositorySheet({
  open,
  name,
  branch,
  folder = "",
  remote,
  onBranch,
  onFolder,
  onClose,
}: {
  readonly open: boolean;
  readonly name?: string;
  readonly branch?: string | null;
  readonly folder?: string;
  readonly remote?: string | null;
  readonly onBranch: () => void;
  readonly onFolder: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={name} onClose={onClose}>
      {name === undefined ? null : (
        <Group>
          <Row
            title="Base branch"
            value={branch ?? "Git default"}
            trail="forward"
            onPress={onBranch}
          />
          <Row title="Folder" detail={folder} trail="forward" onPress={onFolder} />
          {remote ? <Row title="Remote" detail={remote} /> : null}
        </Group>
      )}
    </Sheet>
  );
}

export function ProjectTextSheet({
  open,
  asks,
  server,
  text,
  busy = false,
  onText,
  onSave,
  onClose,
}: {
  readonly open: boolean;
  readonly asks: "name" | "path";
  readonly server: string;
  readonly text: string;
  readonly busy?: boolean;
  readonly onText: (text: string) => void;
  readonly onSave: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={asks === "path" ? "Where the repository is" : "Project name"}
      onClose={onClose}
      footer={<Button label="Save" busy={busy} disabled={!text.trim()} onPress={onSave} />}
    >
      <View style={styles.form}>
        <Field
          label={asks === "path" ? `Folder on ${server}` : "Name"}
          autoFocus
          mono={asks === "path"}
          autoCapitalize={asks === "path" ? "none" : "sentences"}
          autoCorrect={asks !== "path"}
          value={text}
          onChangeText={onText}
        />
      </View>
    </Sheet>
  );
}

export function ArchiveProjectSheet({
  open,
  name,
  archiving = false,
  onArchive,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly archiving?: boolean;
  readonly onArchive: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Archive ${name}?`}
      onClose={onClose}
      footer={<Button label="Archive" busy={archiving} onPress={onArchive} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        The project and its missions are hidden. Nothing is deleted, and running agents keep
        working.
      </Txt>
    </Sheet>
  );
}

export function DeleteProjectSheet({
  open,
  name,
  typed,
  missions,
  worktrees,
  running,
  deleting = false,
  onTyped,
  onDelete,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly typed: string;
  readonly missions: number;
  readonly worktrees: number;
  readonly running: boolean;
  readonly deleting?: boolean;
  readonly onTyped: (typed: string) => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Delete ${name}?`}
      onClose={onClose}
      footer={
        <Button
          label="Delete project"
          tone="destructive"
          busy={deleting}
          disabled={running || typed.trim() !== name}
          onPress={onDelete}
        />
      }
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {[
          missions === 0
            ? "This removes the project from Chef."
            : `This removes the project and ${plural(missions, "mission")}, including their conversations.`,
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
          label={`Type ${name} to confirm`}
          value={typed}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={onTyped}
          error={running ? "Something is still running in this project. Stop it first." : null}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16 },
  gap: { height: 12 },
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 14 },
});
