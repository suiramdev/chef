import { missionActivityStatuses, type Mission } from "@chef/domain";
import { Link, router, Stack } from "expo-router";
import { useMemo } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";

import { colors, space, text } from "../lib/theme";
import { environments, type EnvironmentView } from "../model/environments";
import { useEnvironments } from "../model/use-environments";
import { Button, Empty, StatusDot, TransportBadge } from "../ui/primitives";

type Row = {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly projectName: string;
  readonly activity: "preparing" | "running" | "awaiting-approval" | null;
};

type Section = { readonly environment: EnvironmentView; readonly data: ReadonlyArray<Row> };

const activityColors = {
  preparing: colors.warning,
  running: colors.info,
  "awaiting-approval": colors.warning,
} as const;

const activityLabels = {
  preparing: "Preparing",
  running: "Running",
  "awaiting-approval": "Needs approval",
} as const;

function relativeTime(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);

  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);

  if (hours < 24) return `${hours} h`;

  return `${Math.round(hours / 24)} d`;
}

function sections(all: ReadonlyArray<EnvironmentView>): Array<Section> {
  return all.map((environment) => {
    const snapshot = environment.snapshot;
    const projects = new Map(snapshot?.projects.map((project) => [project.id, project.name]));
    const activity = missionActivityStatuses(snapshot?.activity ?? []);
    const data = (snapshot?.missions ?? [])
      .filter((mission) => mission.archivedAt === null)
      .sort((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt))
      .map((mission) => ({
        environment,
        mission,
        projectName:
          mission.projectId === null
            ? "No project"
            : (projects.get(mission.projectId) ?? "Project"),
        activity: activity.get(mission.id) ?? null,
      }));

    return { environment, data };
  });
}

export default function MissionsScreen() {
  const all = useEnvironments();
  const data = useMemo(() => sections(all), [all]);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/environments" style={styles.headerLink}>
              Environments
            </Link>
          ),
        }}
      />
      {all.length === 0 ? (
        <View style={styles.center}>
          <Empty
            title="No environment yet"
            body="Run the daemon with CHEF_DAEMON_TCP and CHEF_DAEMON_TOKEN, then paste its pairing link."
          />
          <Button label="Add environment" onPress={() => router.push("/pair")} />
        </View>
      ) : (
        <SectionList
          sections={data}
          keyExtractor={(row) => `${row.environment.key}:${row.mission.id}`}
          refreshControl={
            <RefreshControl
              refreshing={false}
              tintColor={colors.mutedForeground}
              onRefresh={() => environments.retryAll()}
            />
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={text.label}>{section.environment.label}</Text>
              <TransportBadge state={section.environment.state} />
            </View>
          )}
          renderSectionFooter={({ section }) =>
            section.data.length === 0 ? (
              <Text style={[text.muted, styles.sectionEmpty]}>
                {section.environment.snapshot
                  ? "No missions on this environment."
                  : "Waiting for the daemon…"}
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/env/[environmentId]/mission/[missionId]",
                  params: {
                    environmentId: item.environment.environmentId ?? item.environment.key,
                    missionId: item.mission.id,
                  },
                })
              }
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={styles.rowMain}>
                <View style={styles.rowTitle}>
                  {item.mission.lastReadAt === null ||
                  item.mission.lastReadAt < item.mission.lastActivityAt ? (
                    <StatusDot color={colors.primary} />
                  ) : null}
                  <Text style={[text.body, styles.flex]} numberOfLines={1}>
                    {item.mission.name}
                  </Text>
                  <Text style={text.muted}>{relativeTime(item.mission.lastActivityAt)}</Text>
                </View>
                <View style={styles.rowMeta}>
                  <Text style={text.muted} numberOfLines={1}>
                    {item.projectName}
                    {item.mission.model ? ` · ${item.mission.model}` : ""}
                  </Text>
                  {item.activity ? (
                    <View style={styles.activity}>
                      <StatusDot color={activityColors[item.activity]} />
                      <Text style={text.muted}>{activityLabels[item.activity]}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          )}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.list}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg },
  headerLink: { color: colors.primary, fontSize: 15, paddingHorizontal: space.sm },
  list: { paddingBottom: space.xl },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
  },
  sectionEmpty: { paddingHorizontal: space.lg, paddingBottom: space.md },
  row: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pressed: { backgroundColor: colors.card },
  rowMain: { gap: space.xs },
  rowTitle: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rowMeta: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  activity: { flexDirection: "row", alignItems: "center", gap: space.xs },
  flex: { flex: 1 },
});
