import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "./controls";
import { Field } from "./field";
import { Group, Note, Row } from "./list";
import { Sheet } from "./sheet";
import { Txt } from "./text";

export function MissionMenuView({
  open,
  title,
  single,
  unread = false,
  canDelete,
  extra,
  onClose,
  onRename,
  onToggleRead,
  onHandOff,
  onArchive,
  onDelete,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly single: boolean;
  readonly unread?: boolean;
  readonly canDelete: boolean;
  readonly extra?: ReactNode;
  readonly onClose: () => void;
  readonly onRename: () => void;
  readonly onToggleRead: () => void;
  readonly onHandOff: () => void;
  readonly onArchive: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <Group>
        {single ? <Row icon="edit" title="Rename" onPress={onRename} /> : null}
        {single ? (
          <Row
            icon={unread ? "message-done" : "unread"}
            title={unread ? "Mark as read" : "Mark as unread"}
            onPress={onToggleRead}
          />
        ) : null}
        <Row icon="handoff" title="Hand off" trail="forward" onPress={onHandOff} />
        {extra}
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row icon="archive" title="Archive" onPress={onArchive} />
        {canDelete ? (
          <Row icon="delete" title="Delete" tone="destructive" onPress={onDelete} />
        ) : null}
      </Group>
    </Sheet>
  );
}

export function RenameMissionView({
  open,
  name,
  busy = false,
  onClose,
  onName,
  onSave,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly busy?: boolean;
  readonly onClose: () => void;
  readonly onName: (name: string) => void;
  readonly onSave: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Rename mission"
      onClose={onClose}
      footer={<Button label="Save" busy={busy} disabled={name.trim() === ""} onPress={onSave} />}
    >
      <View style={styles.form}>
        <Field label="Name" autoFocus value={name} onChangeText={onName} returnKeyType="done" />
      </View>
    </Sheet>
  );
}

export function HandOffView({
  open,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Sheet open={open} title="Hand off to" onClose={onClose}>
      <Group>{children}</Group>
      <Note>The new owner answers in the mission from now on.</Note>
    </Sheet>
  );
}

export function NoAgentMediaView() {
  return <View style={{ width: 32, height: 32 }} />;
}

export function DeleteMissionsView({
  open,
  name,
  count = 1,
  worktrees = 0,
  server,
  busy = false,
  onClose,
  onDelete,
  onArchive,
}: {
  readonly open: boolean;
  readonly name?: string;
  readonly count?: number;
  readonly worktrees?: number;
  readonly server: string;
  readonly busy?: boolean;
  readonly onClose: () => void;
  readonly onDelete: () => void;
  readonly onArchive: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={name === undefined ? `Delete ${count} missions?` : `Delete “${name}”?`}
      onClose={onClose}
      footer={
        <>
          <Button label="Delete permanently" tone="destructive" busy={busy} onPress={onDelete} />
          <Button label="Archive instead" tone="secondary" disabled={busy} onPress={onArchive} />
        </>
      }
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {worktrees > 0
          ? `Deletes the conversations and any uncommitted changes in ${worktrees === 1 ? "the worktree" : `the ${worktrees} worktrees`} Chef created.`
          : "Deletes the conversations."}{" "}
        Branches stay on {server}. This can’t be undone.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { height: 12 },
  form: { paddingHorizontal: 16, paddingVertical: 4 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
});
