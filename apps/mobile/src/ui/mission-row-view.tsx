import { Pressable, StyleSheet, View } from "react-native";

import { type Colors, themed } from "../lib/theme";
import { Speck, type SpeckState } from "./controls";
import { Icon } from "./icon";
import { Txt } from "./text";

const pullRequestTones: Record<string, keyof Colors> = {
  open: "added",
  draft: "mutedForeground",
  merged: "accent",
  closed: "removed",
};

export function MissionRowView({
  name,
  meta,
  time,
  status,
  pullRequest,
  nested = false,
  offline = false,
  selected,
  onPress,
  onLongPress,
}: {
  readonly name: string;
  readonly meta: string;
  readonly time: string;
  readonly status: SpeckState;
  readonly pullRequest?: string | null;
  readonly nested?: boolean;
  readonly offline?: boolean;
  readonly selected?: boolean;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  const styles = useStyles();
  const strong = status === "attention" || status === "unread";

  return (
    <Pressable
      accessibilityRole={selected === undefined ? "button" : "checkbox"}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityLabel={`${name}. ${meta}. ${time}`}
      accessibilityHint={onLongPress ? "Hold for more actions" : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        nested && styles.nested,
        offline && styles.offline,
        pressed && styles.pressed,
      ]}
    >
      {selected === undefined ? null : (
        <View style={[styles.check, selected && styles.checked]}>
          {selected ? <Icon icon="check" size={14} tone="primaryForeground" /> : null}
        </View>
      )}
      <View style={styles.status}>
        <Speck state={status} />
      </View>
      <View style={styles.text}>
        <View style={styles.line}>
          <Txt variant={strong ? "title" : "item"} numberOfLines={1} style={styles.name}>
            {name}
          </Txt>
          <Txt variant="caption" tone="mutedForeground">
            {time}
          </Txt>
        </View>
        <View style={styles.line}>
          <Txt
            variant="small"
            tone={status === "attention" ? "modified" : "mutedForeground"}
            numberOfLines={1}
            style={styles.name}
          >
            {meta}
          </Txt>
          {pullRequest ? (
            <Icon
              icon="pull-request"
              size={16}
              tone={pullRequestTones[pullRequest] ?? "mutedForeground"}
            />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 62,
      paddingVertical: 9,
      paddingLeft: 14,
      paddingRight: 16,
      flexDirection: "row",
      gap: 10,
    },
    nested: { paddingLeft: 42 },
    offline: { opacity: 0.5 },
    pressed: { backgroundColor: colors.hover },
    check: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignSelf: "center",
      alignItems: "center",
      justifyContent: "center",
    },
    checked: { backgroundColor: colors.primary, borderColor: colors.primary },
    status: { width: 18, height: 22, alignItems: "center", justifyContent: "center" },
    text: { flex: 1, minWidth: 0, gap: 2 },
    line: { flexDirection: "row", alignItems: "center", gap: 8 },
    name: { flex: 1, minWidth: 0 },
  }),
);
