import { plural } from "@chef/client-runtime/plural";
import { coffeeComparison, facts } from "@chef/client-runtime/spending-facts";
import type { GenerationKind } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, themed, useColors } from "../lib/theme";
import { useRemote } from "../model/remote";
import { environmentParam, useSettingsServer } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import { ServerPageScreen } from "../settings/server-page";
import { ActivityOverview } from "../ui/activity-overview";
import { Segmented } from "../ui/controls";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Group, Row, SectionHeader } from "../ui/list";
import { Txt } from "../ui/text";

const counts = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const sinceDay = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

const kinds: Record<
  GenerationKind,
  { label: string; swatch: keyof Colors; one: string; many: string }
> = {
  reply: { label: "Mission replies", swatch: "chart3", one: "reply", many: "replies" },
  title: { label: "Titles and branch names", swatch: "chart1", one: "mission", many: "missions" },
  delegation: { label: "Sub-agents", swatch: "chart5", one: "started", many: "started" },
  rephrase: { label: "Rephrasing", swatch: "chart2", one: "prompt", many: "prompts" },
  draft: { label: "Draft assistant", swatch: "chart4", one: "draft", many: "drafts" },
  "commit-message": {
    label: "Commit messages",
    swatch: "chart1",
    one: "message",
    many: "messages",
  },
  "cook-assistant": { label: "Cook assistant", swatch: "chart5", one: "answer", many: "answers" },
  "prompt-suggestion": {
    label: "Prompt suggestions",
    swatch: "chart2",
    one: "suggestion",
    many: "suggestions",
  },
};

const money = (amount: number) => (amount > 0 && amount < 0.01 ? "<$0.01" : dollars.format(amount));

const share = (ratio: number) =>
  ratio > 0 && ratio < 0.01 ? "<1%" : `${Math.round(ratio * 100)}%`;

export default function AnalyticsScreen() {
  const styles = useStyles();
  const colors = useColors();
  const environment = useSettingsServer();
  const [part, setPart] = useState<"spending" | "activity">("spending");
  const remote = useRemote(environment?.key, { type: "spending" }, "spending");
  const activity = useRemote(
    environment?.key,
    part === "activity" ? { type: "activity", projectId: null } : null,
    "activity",
  );

  const spending = remote.value?.spending;
  const known = spending ? facts(spending) : null;
  const priciest = spending?.missions.priciest;
  const shown = part === "spending" ? remote : activity;

  return (
    <ServerPageScreen
      title="Analytics"
      scope="read"
      onRefresh={() => void shown.refresh()}
      refreshing={shown.loading && shown.value !== undefined}
    >
      {(page) => (
        <>
          <Segmented
            value={part}
            onChange={setPart}
            options={[
              { id: "spending", label: "Spending" },
              { id: "activity", label: "Activity" },
            ]}
          />
          {shown.error && !shown.value ? (
            <Problem message={shown.error} onRetry={() => void shown.refresh()} />
          ) : !shown.value ? (
            <Loading label="Loading your analytics" />
          ) : part === "activity" ? (
            activity.value ? (
              <View style={styles.gap}>
                <ActivityOverview
                  days={activity.value.days}
                  labels={{ missions: "Missions", prompts: "Prompts", time: "Working time" }}
                />
              </View>
            ) : null
          ) : !spending || !known ? null : spending.costUsd === 0 &&
            spending.missions.count === 0 ? (
            <Empty
              icon="pie-chart"
              title="Nothing spent yet"
              detail="Start a mission and its replies, titles and rephrases show up here."
            />
          ) : (
            <>
              <View style={styles.total}>
                <Txt variant="display" style={styles.amount}>
                  {money(spending.costUsd)}
                </Txt>
                <Txt variant="small" tone="mutedForeground" style={styles.center}>
                  {`Across ${plural(spending.missions.count, "mission")}${
                    spending.since ? ` since ${sinceDay.format(new Date(spending.since))}` : ""
                  }. ${coffeeComparison(spending.costUsd)}.`}
                </Txt>
              </View>
              {spending.costUsd > 0 ? (
                <View style={styles.bar}>
                  {spending.generations.map((entry) =>
                    entry.costUsd > 0 ? (
                      <View
                        key={entry.kind}
                        style={{
                          flexGrow: entry.costUsd / spending.costUsd,
                          minWidth: 3,
                          backgroundColor: colors[kinds[entry.kind].swatch],
                        }}
                      />
                    ) : null,
                  )}
                </View>
              ) : null}
              <SectionHeader title="Where it went" />
              <Group>
                {spending.generations.map((entry) => {
                  const kind = kinds[entry.kind];

                  return (
                    <Row
                      key={entry.kind}
                      media={
                        <View style={[styles.swatch, { backgroundColor: colors[kind.swatch] }]} />
                      }
                      title={kind.label}
                      detail={
                        entry.count === 0
                          ? "None yet"
                          : `${counts.format(entry.count)} ${entry.count === 1 ? kind.one : kind.many}`
                      }
                      value={money(entry.costUsd)}
                    />
                  );
                })}
              </Group>
              <SectionHeader title="Nice to know" />
              <Group>
                <Row
                  title="A typical mission"
                  value={
                    known.averageMissionUsd === null ? "None yet" : money(known.averageMissionUsd)
                  }
                />
                <Row
                  title="Favorite model"
                  detail={
                    known.favoriteModel
                      ? `${share(known.favoriteModel.share)} of your spend`
                      : undefined
                  }
                  value={known.favoriteModel?.name ?? "None yet"}
                />
                <Row
                  title="Read from cache"
                  detail="Of input tokens, the cheap kind"
                  value={known.cacheShare === null ? "None yet" : share(known.cacheShare)}
                />
                <Row
                  title="Written for you"
                  detail={`${counts.format(spending.tokens.outputTokens)} output tokens`}
                  value={plural(known.pagesWritten, "page")}
                />
                {priciest ? (
                  <Row
                    title="Priciest mission"
                    detail={priciest.name}
                    value={money(priciest.costUsd)}
                    trail="forward"
                    onPress={() =>
                      openMission(environmentParam(page.environment), priciest.missionId)
                    }
                  />
                ) : null}
              </Group>
            </>
          )}
        </>
      )}
    </ServerPageScreen>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    gap: { paddingTop: 10 },
    total: { alignItems: "center", gap: 4, paddingHorizontal: 24, paddingVertical: 22 },
    amount: { fontSize: 44, lineHeight: 52 },
    center: { textAlign: "center" },
    bar: {
      flexDirection: "row",
      height: 12,
      gap: 2,
      marginHorizontal: 16,
      borderRadius: 6,
      overflow: "hidden",
    },
    swatch: { width: 12, height: 12, borderRadius: 4 },
  }),
);
