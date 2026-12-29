import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { type Colors, themed, useColors } from "../lib/theme";
import { Chip, ChipStrip } from "./controls";
import { Group, SectionHeader } from "./list";
import { Txt } from "./text";

const heat = ["heat0", "heat1", "heat2", "heat3", "heat4"] as const satisfies ReadonlyArray<
  keyof Colors
>;

export function ActivityOverviewView({
  period,
  onPeriod,
  stats,
  title,
  summary,
  map,
  children,
}: {
  readonly period: "week" | "month";
  readonly onPeriod: (period: "week" | "month") => void;
  readonly stats: ReactNode;
  readonly title: string;
  readonly summary: string;
  readonly map: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      <ChipStrip>
        <Chip label="This week" active={period === "week"} onPress={() => onPeriod("week")} />
        <Chip label="This month" active={period === "month"} onPress={() => onPeriod("month")} />
      </ChipStrip>
      <View style={styles.stats}>{stats}</View>
      <SectionHeader
        title={title}
        action={
          <Txt variant="caption" tone="mutedForeground" style={styles.day}>
            {summary}
          </Txt>
        }
      />
      <View style={styles.map}>{map}</View>
      <View style={styles.gap} />
      <Group>{children}</Group>
    </View>
  );
}

export function ActivityStatView({
  label,
  value,
  change,
}: {
  readonly label: string;
  readonly value: string;
  readonly change: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.stat} accessible>
      <Txt variant="caption" tone="mutedForeground">
        {label}
      </Txt>
      <Txt variant="display" style={styles.number}>
        {value}
      </Txt>
      <Txt variant="caption" tone="mutedForeground">
        {change}
      </Txt>
    </View>
  );
}

export function HeatmapWeekView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.week}>{children}</View>;
}

export function HeatmapDayView({
  label,
  level,
  picked = false,
  onPress,
}: {
  readonly label: string;
  readonly level: 0 | 1 | 2 | 3 | 4;
  readonly picked?: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();

  return (
    <Pressable
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.cell, { backgroundColor: colors[heat[level]] }, picked && styles.picked]}
    />
  );
}

export function HeatmapGapView() {
  const styles = useStyles();

  return <View style={styles.cell} />;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    stats: {
      flexDirection: "row",
      flexWrap: "wrap",
      rowGap: 18,
      paddingHorizontal: 16,
      paddingTop: 6,
      paddingBottom: 12,
    },
    stat: { width: "50%", paddingRight: 10 },
    number: { fontSize: 26, lineHeight: 32 },
    day: { paddingRight: 8 },
    map: { flexDirection: "row", gap: 3, paddingHorizontal: 16 },
    week: { flex: 1, gap: 3 },
    cell: { aspectRatio: 1, borderRadius: 4 },
    picked: { borderWidth: 1.5, borderColor: colors.foreground },
    gap: { height: 16 },
  }),
);
