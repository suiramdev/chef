import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed, useColors } from "../../lib/theme";
import { Button, Chip, ChipStrip, IconButton } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Icon, type IconName } from "../../ui/icon";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { LargeTitle, useTabBarInset } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

const groupings = [
  { id: "project", label: "Project" },
  { id: "activity", label: "Activity" },
  { id: "status", label: "Mission status" },
  { id: "pull-request", label: "Pull request status" },
] as const;

export type Grouping = (typeof groupings)[number]["id"];

export function MissionsView({
  selected,
  onOptions,
  onDone,
  children,
  onNew,
  bulk,
  sheets,
}: {
  readonly selected: number | null;
  readonly onOptions: () => void;
  readonly onDone: () => void;
  readonly children: ReactNode;
  readonly onNew?: () => void;
  readonly bulk?: ReactNode;
  readonly sheets?: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarInset();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {selected === null ? (
        <LargeTitle
          title="Missions"
          actions={<IconButton icon="more" label="Sort, select and add" onPress={onOptions} />}
        />
      ) : (
        <View style={styles.picking}>
          <Txt variant="title" style={styles.fill}>
            {selected} selected
          </Txt>
          <Button label="Done" tone="ghost" size="sm" onPress={onDone} />
        </View>
      )}
      {children}
      {selected === null ? (
        onNew ? (
          <View style={[styles.compose, { bottom: 16 + tabBar }]}>
            <Button label="New mission" icon="edit" onPress={onNew} />
          </View>
        ) : null
      ) : (
        <View style={[styles.bulk, { paddingBottom: 8 + tabBar }]}>{bulk}</View>
      )}
      {sheets}
    </View>
  );
}

export function BulkActionView({
  icon,
  label,
  disabled,
  onPress,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.bulkItem, disabled && styles.dim]}
    >
      <Icon icon={icon} tone={icon === "delete" ? "removed" : "foreground"} />
      <Txt variant="caption" tone={icon === "delete" ? "removed" : "foreground"}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function ServerChipsView({
  all,
  onAll,
  children,
}: {
  readonly all: boolean;
  readonly onAll: () => void;
  readonly children: ReactNode;
}) {
  return (
    <ChipStrip>
      <Chip label="All servers" active={all} onPress={onAll} />
      {children}
    </ChipStrip>
  );
}

export function ServerChipView({
  name,
  connected,
  active,
  onPress,
}: {
  readonly name: string;
  readonly connected: boolean;
  readonly active: boolean;
  readonly onPress: () => void;
}) {
  const colors = useColors();

  return (
    <Chip
      label={name}
      dot={connected ? colors.success : colors.mutedForeground}
      active={active}
      onPress={onPress}
    />
  );
}

export function ServerProblemView({
  title,
  detail,
  action,
  onAction,
}: {
  readonly title: string;
  readonly detail: string;
  readonly action: "Try again" | "Open";
  readonly onAction: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.problem}>
      <Banner
        icon="server-off"
        title={title}
        detail={detail}
        action={<Button label={action} size="sm" tone="secondary" onPress={onAction} />}
      />
    </View>
  );
}

export function MissionSectionHeaderView({
  title,
  count,
  icon,
  server,
  onNew,
}: {
  readonly title: string;
  readonly count: number;
  readonly icon?: ReactNode;
  readonly server?: string | null;
  readonly onNew?: () => void;
}) {
  const styles = useStyles();

  return (
    <SectionHeader
      title={title}
      count={count}
      media={icon}
      action={
        onNew ? (
          <>
            {server ? (
              <View style={styles.server}>
                <Icon icon="server" size={15} tone="mutedForeground" />
                <Txt variant="caption" tone="mutedForeground">
                  {server}
                </Txt>
              </View>
            ) : null}
            <IconButton icon="add" label={`New mission in ${title}`} onPress={onNew} />
          </>
        ) : null
      }
    />
  );
}

export function EmptySectionView() {
  const styles = useStyles();

  return (
    <Txt variant="small" tone="mutedForeground" style={styles.none}>
      No missions yet
    </Txt>
  );
}

export function NoMissionsView({ onNew }: { readonly onNew: () => void }) {
  return (
    <Empty
      icon="chef-hat"
      title="No missions yet"
      detail="Say what you want done. An agent works on your server, and you follow it from here."
      action={<Button label="New mission" icon="edit" onPress={onNew} />}
    />
  );
}

export function MissionOptionsSheet({
  open,
  grouping,
  onClose,
  onNew,
  onAddProject,
  onSelect,
  onArchived,
  onGrouping,
}: {
  readonly open: boolean;
  readonly grouping: Grouping;
  readonly onClose: () => void;
  readonly onNew: () => void;
  readonly onAddProject: () => void;
  readonly onSelect: () => void;
  readonly onArchived: () => void;
  readonly onGrouping: (grouping: Grouping) => void;
}) {
  return (
    <Sheet open={open} title="Missions" onClose={onClose}>
      <Group>
        <Row icon="edit" title="New mission" onPress={onNew} />
        <Row icon="folder-open" title="Add a project" onPress={onAddProject} />
        <Row icon="checklist" title="Select missions" onPress={onSelect} />
        <Row icon="archive" title="Archived" trail="forward" onPress={onArchived} />
      </Group>
      <SectionHeader title="Group by" />
      <Group>
        {groupings.map(({ id, label }) => (
          <Row
            key={id}
            title={label}
            trail={grouping === id ? "check" : undefined}
            onPress={() => onGrouping(id)}
          />
        ))}
      </Group>
      <Note>Missions waiting for you always come first.</Note>
    </Sheet>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    picking: {
      minHeight: 56,
      paddingLeft: 16,
      paddingRight: 8,
      flexDirection: "row",
      alignItems: "center",
    },
    problem: { paddingHorizontal: 16, paddingTop: 6 },
    server: { flexDirection: "row", alignItems: "center", gap: 5 },
    none: { paddingLeft: 42, paddingBottom: 10 },
    compose: {
      position: "absolute",
      right: 16,
      borderRadius: 14,
      shadowColor: "#000000",
      shadowOpacity: 0.18,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 4 },
      elevation: 6,
    },
    bulk: {
      flexDirection: "row",
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    bulkItem: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 4 },
    dim: { opacity: 0.4 },
  }),
);
