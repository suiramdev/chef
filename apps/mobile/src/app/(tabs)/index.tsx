import { listedMissions } from "@chef/client-runtime/listed-missions";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed, useColors } from "../../lib/theme";
import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { type MissionItem, missionSections } from "../../model/mission-list";
import { type Preferences, setPreferences, usePreferences } from "../../model/preferences";
import { usePullRequests } from "../../model/pull-requests";
import { environmentParam, useEnvironments } from "../../model/use-environments";
import {
  type MissionTarget,
  openMission,
  setArchived,
  setRead,
} from "../../model/use-mission-actions";
import { Button, Chip, ChipStrip, IconButton } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Icon, type IconName } from "../../ui/icon";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { MissionRow } from "../../ui/mission-row";
import { type MissionSheet, MissionSheets } from "../../ui/mission-sheets";
import { ProjectIcon } from "../../ui/project-icon";
import { LargeTitle, useTabBarInset } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
import { Welcome } from "../../ui/welcome";

const groupings: ReadonlyArray<{ id: Preferences["grouping"]; label: string }> = [
  { id: "project", label: "Project" },
  { id: "activity", label: "Activity" },
  { id: "status", label: "Mission status" },
  { id: "pull-request", label: "Pull request status" },
];

const targetOf = ({ environment, mission }: MissionItem): MissionTarget => ({
  key: environment.key,
  mission,
});

function serverProblem(environment: EnvironmentView): { title: string; detail: string } | null {
  if (!environment.enabled)
    return { title: `${environment.label} is off`, detail: "Turn it on under Servers." };

  if (environment.state === "connected" || environment.state === "connecting") return null;
  if (environment.state === "revoked")
    return { title: `${environment.label} removed this phone`, detail: "Pair it again to see it." };

  if (environment.state === "unauthorized")
    return { title: `${environment.label} refused this phone`, detail: "Pair it again to see it." };

  if (environment.state === "incompatible")
    return {
      title: `${environment.label} runs another version of Chef`,
      detail: environment.detail ?? "Update Chef there or here.",
    };

  return {
    title: `${environment.label} is offline`,
    detail: environment.snapshot
      ? "Its missions show as they were when it was last connected."
      : "Its missions show up when it answers.",
  };
}

export default function MissionsScreen() {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarInset();
  const now = useNow();
  const all = useEnvironments();
  const { grouping } = usePreferences();
  const [server, setServer] = useState<string | null>(null);
  const [options, setOptions] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [sheet, setSheet] = useState<MissionSheet | null>(null);
  const [held, setHeld] = useState<MissionItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const chosen = all.find((environment) => environment.key === server) ?? null;

  const wanted = useMemo(
    () =>
      all.flatMap((environment) =>
        environment.state === "connected" && environment.snapshot
          ? listedMissions(environment.snapshot)
              .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt))
              .slice(0, 20)
              .map((mission) => ({ key: environment.key, mission }))
          : [],
      ),
    [all],
  );

  usePullRequests(wanted);

  if (all.length === 0) return <Welcome />;

  const sections = missionSections(all, { grouping, server: chosen?.key ?? null, now });
  const items = sections.flatMap((section) => section.items);
  const selection = picked === null ? [] : items.filter((item) => picked.has(item.id));
  const targets = picked === null ? (held ? [targetOf(held)] : []) : selection.map(targetOf);
  const selectedServers = new Set(selection.map((item) => item.environment.key));
  const environment = held?.environment ?? selection[0]?.environment ?? null;
  const problems = all
    .filter((entry) => chosen === null || entry.key === chosen.key)
    .flatMap((entry) => {
      const problem = serverProblem(entry);

      return problem ? [{ entry, ...problem }] : [];
    });

  const stopPicking = () => {
    setPicked(null);
    setHeld(null);
  };

  const press = (item: MissionItem) => {
    if (picked === null) {
      openMission(environmentParam(item.environment), item.mission.id);

      return;
    }

    const next = new Set(picked);

    if (!next.delete(item.id)) next.add(item.id);
    setPicked(next);
  };

  const bulk: ReadonlyArray<{ icon: IconName; label: string; run: () => void; off?: boolean }> = [
    {
      icon: "message-done",
      label: "Mark read",
      run: () => void setRead(targets, true).then((done) => done && stopPicking()),
    },
    {
      icon: "handoff",
      label: "Hand off",
      run: () => setSheet("hand-off"),
      off: selectedServers.size > 1,
    },
    {
      icon: "archive",
      label: "Archive",
      run: () => void setArchived(targets, true).then((done) => done && stopPicking()),
    },
    { icon: "delete", label: "Delete", run: () => setSheet("delete") },
  ];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {picked === null ? (
        <LargeTitle
          title="Missions"
          actions={
            <IconButton icon="more" label="Sort, select and add" onPress={() => setOptions(true)} />
          }
        />
      ) : (
        <View style={styles.picking}>
          <Txt variant="title" style={styles.fill}>
            {selection.length} selected
          </Txt>
          <Button label="Done" tone="ghost" size="sm" onPress={stopPicking} />
        </View>
      )}
      <SectionList
        sections={sections.map((section) => ({ ...section, data: section.items }))}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: picked === null ? 96 + tabBar : 16 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.mutedForeground}
            onRefresh={() => {
              setRefreshing(true);
              environments.retryAll();
              void environments.refreshAll().finally(() => setRefreshing(false));
            }}
          />
        }
        ListHeaderComponent={
          <>
            {all.length > 1 && picked === null ? (
              <ChipStrip>
                <Chip
                  label="All servers"
                  active={chosen === null}
                  onPress={() => setServer(null)}
                />
                {all.map((entry) => (
                  <Chip
                    key={entry.key}
                    label={entry.label}
                    dot={entry.state === "connected" ? colors.success : colors.mutedForeground}
                    active={chosen?.key === entry.key}
                    onPress={() => setServer(entry.key)}
                  />
                ))}
              </ChipStrip>
            ) : null}
            {problems.map(({ entry, title, detail }) => (
              <View key={entry.key} style={styles.problem}>
                <Banner
                  icon="server-off"
                  title={title}
                  detail={detail}
                  action={
                    entry.state === "offline" ? (
                      <Button
                        label="Try again"
                        size="sm"
                        tone="secondary"
                        onPress={() => environments.retry(entry.key)}
                      />
                    ) : (
                      <Button
                        label="Open"
                        size="sm"
                        tone="secondary"
                        onPress={() =>
                          router.push({
                            pathname: "/servers/[server]",
                            params: { server: entry.key },
                          })
                        }
                      />
                    )
                  }
                />
              </View>
            ))}
          </>
        }
        renderSectionHeader={({ section }) => (
          <SectionHeader
            title={section.title}
            count={section.items.length}
            media={section.environment ? <ProjectIcon project={section.project} /> : null}
            action={
              section.environment && picked === null ? (
                <>
                  {section.server ? (
                    <View style={styles.server}>
                      <Icon icon="server" size={15} tone="mutedForeground" />
                      <Txt variant="caption" tone="mutedForeground">
                        {section.server}
                      </Txt>
                    </View>
                  ) : null}
                  <IconButton
                    icon="add"
                    label={`New mission in ${section.title}`}
                    onPress={() =>
                      router.push({
                        pathname: "/new",
                        params: {
                          server: section.environment?.key,
                          project: section.project?.id ?? "none",
                        },
                      })
                    }
                  />
                </>
              ) : null
            }
          />
        )}
        renderSectionFooter={({ section }) =>
          section.items.length === 0 ? (
            <Txt variant="small" tone="mutedForeground" style={styles.none}>
              No missions yet
            </Txt>
          ) : null
        }
        renderItem={({ item }) => (
          <MissionRow
            item={item}
            now={now}
            selected={picked === null ? undefined : picked.has(item.id)}
            onPress={() => press(item)}
            onLongPress={
              picked === null
                ? () => {
                    setHeld(item);
                    setSheet("menu");
                  }
                : undefined
            }
          />
        )}
        ListEmptyComponent={
          problems.length > 0 ? undefined : (
            <Empty
              icon="chef-hat"
              title="No missions yet"
              detail="Say what you want done. An agent works on your server, and you follow it from here."
              action={
                <Button label="New mission" icon="edit" onPress={() => router.push("/new")} />
              }
            />
          )
        }
      />
      {picked === null ? (
        items.length > 0 ? (
          <View style={[styles.compose, { bottom: 16 + tabBar }]}>
            <Button label="New mission" icon="edit" onPress={() => router.push("/new")} />
          </View>
        ) : null
      ) : (
        <View style={[styles.bulk, { paddingBottom: 8 + tabBar }]}>
          {bulk.map(({ icon, label, run, off }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              disabled={off || selection.length === 0}
              onPress={run}
              style={[styles.bulkItem, (off || selection.length === 0) && styles.dim]}
            >
              <Icon icon={icon} tone={icon === "delete" ? "removed" : "foreground"} />
              <Txt variant="caption" tone={icon === "delete" ? "removed" : "foreground"}>
                {label}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}
      <Sheet open={options} title="Missions" onClose={() => setOptions(false)}>
        <Group>
          <Row
            icon="edit"
            title="New mission"
            onPress={() => {
              setOptions(false);
              router.push("/new");
            }}
          />
          <Row
            icon="folder-open"
            title="Add a project"
            onPress={() => {
              setOptions(false);
              router.push("/settings/project-add");
            }}
          />
          <Row
            icon="checklist"
            title="Select missions"
            onPress={() => {
              setOptions(false);
              setPicked(new Set());
            }}
          />
          <Row
            icon="archive"
            title="Archived"
            trail="forward"
            onPress={() => {
              setOptions(false);
              router.push("/archived");
            }}
          />
        </Group>
        <SectionHeader title="Group by" />
        <Group>
          {groupings.map(({ id, label }) => (
            <Row
              key={id}
              title={label}
              trail={grouping === id ? "check" : undefined}
              onPress={() => {
                setPreferences({ grouping: id });
                setOptions(false);
              }}
            />
          ))}
        </Group>
        <Note>Missions waiting for you always come first.</Note>
      </Sheet>
      <MissionSheets
        sheet={sheet}
        environment={environment}
        targets={targets}
        onSheet={setSheet}
        onDone={stopPicking}
      />
    </View>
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
