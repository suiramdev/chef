import { listedMissions } from "@chef/client-runtime/listed-missions";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { RefreshControl, SectionList } from "react-native";

import { useColors } from "../../lib/theme";
import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { type MissionItem, missionSections } from "../../model/mission-list";
import { setPreferences, usePreferences } from "../../model/preferences";
import { usePullRequests } from "../../model/pull-requests";
import { environmentParam, useEnvironments } from "../../model/use-environments";
import {
  type MissionTarget,
  openMission,
  setArchived,
  setRead,
} from "../../model/use-mission-actions";
import {
  BulkActionView,
  EmptySectionView,
  MissionOptionsSheet,
  MissionSectionHeaderView,
  MissionsView,
  NoMissionsView,
  ServerChipsView,
  ServerChipView,
  ServerProblemView,
} from "../../screens/tabs/index-view";
import type { IconName } from "../../ui/icon";
import { MissionRow } from "../../ui/mission-row";
import { type MissionSheet, MissionSheets } from "../../ui/mission-sheets";
import { ProjectIcon } from "../../ui/project-icon";
import { useTabBarInset } from "../../ui/screen";
import { Welcome } from "../../ui/welcome";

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
  const colors = useColors();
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
    <MissionsView
      selected={picked === null ? null : selection.length}
      onOptions={() => setOptions(true)}
      onDone={stopPicking}
      onNew={items.length > 0 ? () => router.push("/new") : undefined}
      bulk={bulk.map(({ icon, label, run, off }) => (
        <BulkActionView
          key={label}
          icon={icon}
          label={label}
          disabled={off || selection.length === 0}
          onPress={run}
        />
      ))}
      sheets={
        <>
          <MissionOptionsSheet
            open={options}
            grouping={grouping}
            onClose={() => setOptions(false)}
            onNew={() => {
              setOptions(false);
              router.push("/new");
            }}
            onAddProject={() => {
              setOptions(false);
              router.push("/settings/project-add");
            }}
            onSelect={() => {
              setOptions(false);
              setPicked(new Set());
            }}
            onArchived={() => {
              setOptions(false);
              router.push("/archived");
            }}
            onGrouping={(next) => {
              setPreferences({ grouping: next });
              setOptions(false);
            }}
          />
          <MissionSheets
            sheet={sheet}
            environment={environment}
            targets={targets}
            onSheet={setSheet}
            onDone={stopPicking}
          />
        </>
      }
    >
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
              <ServerChipsView all={chosen === null} onAll={() => setServer(null)}>
                {all.map((entry) => (
                  <ServerChipView
                    key={entry.key}
                    name={entry.label}
                    connected={entry.state === "connected"}
                    active={chosen?.key === entry.key}
                    onPress={() => setServer(entry.key)}
                  />
                ))}
              </ServerChipsView>
            ) : null}
            {problems.map(({ entry, title, detail }) => (
              <ServerProblemView
                key={entry.key}
                title={title}
                detail={detail}
                action={entry.state === "offline" ? "Try again" : "Open"}
                onAction={() =>
                  entry.state === "offline"
                    ? environments.retry(entry.key)
                    : router.push({ pathname: "/servers/[server]", params: { server: entry.key } })
                }
              />
            ))}
          </>
        }
        renderSectionHeader={({ section }) => (
          <MissionSectionHeaderView
            title={section.title}
            count={section.items.length}
            icon={section.environment ? <ProjectIcon project={section.project} /> : null}
            server={section.server}
            onNew={
              section.environment && picked === null
                ? () =>
                    router.push({
                      pathname: "/new",
                      params: {
                        server: section.environment?.key,
                        project: section.project?.id ?? "none",
                      },
                    })
                : undefined
            }
          />
        )}
        renderSectionFooter={({ section }) =>
          section.items.length === 0 ? <EmptySectionView /> : null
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
          problems.length > 0 ? undefined : <NoMissionsView onNew={() => router.push("/new")} />
        }
      />
    </MissionsView>
  );
}
