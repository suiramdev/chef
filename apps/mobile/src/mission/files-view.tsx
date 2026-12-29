import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button, ChipStrip, IconButton, Spinner } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { Icon } from "../ui/icon";
import { Txt } from "../ui/text";

const indentOf = (depth: number) => ({ paddingLeft: 16 + depth * 20 });

export function FolderStatusView({
  state,
  depth,
  error,
  onRetry,
}: {
  readonly state: "failed" | "loading" | "empty" | "empty-workspace";
  readonly depth: number;
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  const styles = useStyles();
  const indent = indentOf(depth);

  if (state === "failed")
    return (
      <View style={[styles.row, indent]}>
        <Txt variant="small" tone="removed" style={styles.fill}>
          {error}
        </Txt>
        <Button label="Try again" size="sm" tone="secondary" onPress={onRetry} />
      </View>
    );

  if (state === "loading")
    return (
      <View style={[styles.row, indent]}>
        <Spinner />
      </View>
    );

  return (
    <View style={[styles.row, indent]}>
      <Txt variant="small" tone="mutedForeground">
        {state === "empty-workspace" ? "This workspace is empty." : "Empty folder"}
      </Txt>
    </View>
  );
}

export function FolderEntryView({
  name,
  kind,
  open = false,
  depth,
  onPress,
  children,
}: {
  readonly name: string;
  readonly kind: "folder" | "file";
  readonly open?: boolean;
  readonly depth: number;
  readonly onPress: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();
  const folder = kind === "folder";

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={folder ? { expanded: open } : undefined}
        onPress={onPress}
        style={({ pressed }) => [styles.row, indentOf(depth), pressed && styles.pressed]}
      >
        <Icon icon={folder ? "folder-open" : "file"} size={20} tone="mutedForeground" />
        <Txt numberOfLines={1} style={styles.fill}>
          {name}
        </Txt>
        {folder ? (
          <Icon icon={open ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
        ) : null}
      </Pressable>
      {children}
    </View>
  );
}

export function NoMissionFilesView({ reason }: { readonly reason: "no-repository" | "locked" }) {
  return reason === "no-repository" ? (
    <Empty icon="files" title="No files yet" detail="This mission has no repository to open." />
  ) : (
    <Empty
      icon="lock"
      title="This phone can’t open files"
      detail="Pair it again with Operate access."
    />
  );
}

export function MissionFilesView({
  repository,
  choices,
  onRefresh,
  children,
}: {
  readonly repository: string;
  readonly choices?: ReactNode;
  readonly onRefresh: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {choices ? <ChipStrip>{choices}</ChipStrip> : null}
      <View style={styles.head}>
        <Txt variant="mono" style={styles.fill}>
          {repository}
        </Txt>
        <IconButton icon="regenerate" label="Refresh files" onPress={onRefresh} />
      </View>
      {children}
    </ScrollView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    content: { paddingBottom: 40 },
    head: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8 },
    row: { minHeight: 46, paddingRight: 16, flexDirection: "row", alignItems: "center", gap: 10 },
    pressed: { backgroundColor: colors.hover },
  }),
);
