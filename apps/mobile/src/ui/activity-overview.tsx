import {
  compareWithSameStretchOfPreviousPeriod,
  heatmap,
  type HeatmapCell,
  highlights,
  parseDay,
  type Period,
} from "@chef/client-runtime/activity-overview";
import { plural } from "@chef/client-runtime/plural";
import type { ActivityDay } from "@chef/domain";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { type Colors, themed, useColors } from "../lib/theme";
import { Chip, ChipStrip } from "./controls";
import { Group, Row, SectionHeader } from "./list";
import { Txt } from "./text";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dayLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const weeks = 18;

const heat = ["heat0", "heat1", "heat2", "heat3", "heat4"] as const satisfies ReadonlyArray<
  keyof Colors
>;

const duration = (ms: number) => {
  const minutes = Math.round(ms / 60_000);

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

function change(now: number, before: number, period: Period, show: (value: number) => string) {
  const gap = now - before;

  if (show(Math.abs(gap)) === show(0)) return `Same as last ${period}`;

  return `${show(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than last ${period}`;
}

export function ActivityOverview({
  days,
  labels,
}: {
  readonly days: ReadonlyArray<ActivityDay>;
  readonly labels: { readonly missions: string; readonly prompts: string; readonly time: string };
}) {
  const styles = useStyles();
  const colors = useColors();
  const [period, setPeriod] = useState<Period>("week");
  const [picked, setPicked] = useState<HeatmapCell | null>(null);
  const { current, previous } = useMemo(
    () => compareWithSameStretchOfPreviousPeriod(days, period),
    [days, period],
  );

  const map = useMemo(() => heatmap(days, weeks), [days]);
  const facts = useMemo(() => highlights(days), [days]);
  const stats = [
    {
      label: labels.missions,
      value: String(current.missions),
      change: change(current.missions, previous.missions, period, String),
    },
    {
      label: labels.prompts,
      value: String(current.prompts),
      change: change(current.prompts, previous.prompts, period, String),
    },
    {
      label: labels.time,
      value: duration(current.durationMs),
      change: change(current.durationMs, previous.durationMs, period, duration),
    },
    {
      label: "Spend",
      value: usd.format(current.costUsd),
      change: change(current.costUsd, previous.costUsd, period, (value) => usd.format(value)),
    },
  ];

  return (
    <View>
      <ChipStrip>
        <Chip label="This week" active={period === "week"} onPress={() => setPeriod("week")} />
        <Chip label="This month" active={period === "month"} onPress={() => setPeriod("month")} />
      </ChipStrip>
      <View style={styles.stats}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.stat} accessible>
            <Txt variant="caption" tone="mutedForeground">
              {stat.label}
            </Txt>
            <Txt variant="display" style={styles.number}>
              {stat.value}
            </Txt>
            <Txt variant="caption" tone="mutedForeground">
              {stat.change}
            </Txt>
          </View>
        ))}
      </View>
      <SectionHeader
        title={`Last ${weeks} weeks`}
        action={
          <Txt variant="caption" tone="mutedForeground" style={styles.day}>
            {picked
              ? `${dayLabel.format(parseDay(picked.date))}, ${plural(picked.prompts, "prompt")}`
              : plural(map.total, "prompt")}
          </Txt>
        }
      />
      <View style={styles.map}>
        {map.mondayFirstWeeks.map((week, index) => (
          <View key={index} style={styles.week}>
            {week.map((cell, day) =>
              cell ? (
                <Pressable
                  key={cell.date}
                  accessibilityLabel={`${dayLabel.format(parseDay(cell.date))}, ${plural(cell.prompts, "prompt")}`}
                  onPress={() => setPicked(cell)}
                  style={[
                    styles.cell,
                    { backgroundColor: colors[heat[cell.level]] },
                    picked?.date === cell.date && styles.picked,
                  ]}
                />
              ) : (
                <View key={day} style={styles.cell} />
              ),
            )}
          </View>
        ))}
      </View>
      <View style={styles.gap} />
      <Group>
        <Row title="Current streak" value={plural(facts.currentStreak, "day")} />
        <Row title="Longest streak" value={plural(facts.longestStreak, "day")} />
        <Row title="Most active month" value={facts.busiestMonth?.label ?? "None yet"} />
        <Row title="Most active day" value={facts.busiestWeekday?.label ?? "None yet"} />
      </Group>
    </View>
  );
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
