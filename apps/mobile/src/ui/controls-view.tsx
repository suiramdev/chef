import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Txt } from "./text";

export function TabStripView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.tabs}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsContent}
        accessibilityRole="tablist"
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function TabView({
  label,
  count,
  selected,
  onPress,
}: {
  readonly label: string;
  readonly count?: number;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={styles.tab}
    >
      <Txt
        variant={selected ? "label" : "small"}
        tone={selected ? "foreground" : "mutedForeground"}
      >
        {label}
      </Txt>
      {count ? (
        <Txt variant="caption" tone="mutedForeground">
          {count}
        </Txt>
      ) : null}
      {selected ? <View style={styles.tabMark} /> : null}
    </Pressable>
  );
}

export function SegmentedView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {children}
    </View>
  );
}

export function SegmentView({
  label,
  selected,
  onPress,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.segment, selected && styles.segmentActive]}
    >
      <Txt
        variant={selected ? "label" : "small"}
        tone={selected ? "foreground" : "mutedForeground"}
        numberOfLines={1}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    tabs: { borderBottomWidth: 1, borderBottomColor: colors.border },
    tabsContent: { paddingHorizontal: 7 },
    tab: {
      height: 44,
      paddingHorizontal: 9,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    tabMark: {
      position: "absolute",
      left: 9,
      right: 9,
      bottom: 0,
      height: 2,
      borderTopLeftRadius: 2,
      borderTopRightRadius: 2,
      backgroundColor: colors.foreground,
    },
    segmented: {
      flexDirection: "row",
      marginHorizontal: 16,
      marginVertical: 8,
      padding: 3,
      borderRadius: 13,
      backgroundColor: colors.active,
    },
    segment: { flex: 1, height: 38, alignItems: "center", justifyContent: "center" },
    segmentActive: { backgroundColor: colors.raised, borderRadius: 10 },
  }),
);
