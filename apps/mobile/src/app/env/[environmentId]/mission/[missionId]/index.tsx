import { missionOwner } from "@chef/client-runtime/mission-owner";
import { formatFullDate } from "@chef/client-runtime/relative-time";
import { missionRunSettings } from "@chef/client-runtime/run-settings";
import {
  defaultAgentName,
  missionWatchesPullRequests,
  threadWatchPullRequests,
} from "@chef/domain";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../../../../lib/theme";
import { MissionActivityTab, workCount, workOf } from "../../../../../mission/activity";
import { MissionChangesTab } from "../../../../../mission/changes";
import { MissionChat } from "../../../../../mission/chat";
import { MissionFilesTab } from "../../../../../mission/files";
import { MissionTerminalTab } from "../../../../../mission/terminal";
import { environments } from "../../../../../model/environments";
import { effortText, modelLabel, useModels } from "../../../../../model/models";
import { watchMission } from "../../../../../model/notifications";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useEnvironments, useMission } from "../../../../../model/use-environments";
import { useThread } from "../../../../../model/use-thread";
import { Button, IconButton } from "../../../../../ui/controls";
import { Banner, Empty, Loading } from "../../../../../ui/feedback";
import { SearchField } from "../../../../../ui/field";
import { Icon } from "../../../../../ui/icon";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { type MissionSheet, MissionSheets } from "../../../../../ui/mission-sheets";
import { type PickOption, PickSheet } from "../../../../../ui/pick-sheet";
import { goBack, NavBar } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";
import { toast } from "../../../../../ui/toast";

type Tab = "chat" | "activity" | "changes" | "files" | "terminal";

const tabNames: Readonly<Record<Tab, string>> = {
  chat: "Chat",
  activity: "Activity",
  changes: "Changes",
  files: "Files",
  terminal: "Terminal",
};

const counted = (count: number, one: string, many: string) =>
  count > 0 ? `${count} ${count === 1 ? one : many}` : undefined;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function MissionScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ environmentId: string; missionId: string }>();
  const servers = useEnvironments();
  const { environment, snapshot, mission } = useMission(params.environmentId, params.missionId);
  const [tab, setTab] = useState<Tab>("chat");
  const [choosingTab, setChoosingTab] = useState(false);
  const [details, setDetails] = useState(false);
  const [watching, setWatching] = useState(false);
  const [sheet, setSheet] = useState<MissionSheet | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const thread = useThread(environment?.key ?? null, params.missionId);
  const catalog = useModels(environment);
  const { send } = useSend(environment?.key);
  const work = useMemo(() => workOf(thread), [thread]);
  const workspace = mission?.workspaces[0];
  const connected = environment?.state === "connected";
  const changes = useRemote(
    environment?.key,
    workspace
      ? {
          type: "workspace-changes",
          missionId: params.missionId,
          repositoryId: workspace.repositoryId,
        }
      : null,
    "workspace-changes",
    { timeoutMs: 30_000, refreshOn: mission?.lastActivityAt },
  );

  const key = environment?.key;
  const operates = allows(environment, "operate");
  const lastActivityAt = mission?.lastActivityAt;

  useEffect(() => watchMission(params.missionId), [params.missionId]);

  useEffect(() => {
    if (!key || !connected || !operates || !lastActivityAt) return;
    const threadId = params.missionId;

    void environments
      .call(key, { type: "set-thread-read", missionId: threadId, threadId, read: true }, "ack")
      .catch(() => undefined);
  }, [connected, key, lastActivityAt, operates, params.missionId]);

  const header = (title: string, subtitle?: string) => (
    <NavBar
      title={title}
      subtitle={subtitle}
      onTitlePress={mission ? () => setDetails(true) : undefined}
      actions={
        mission ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View: ${tabNames[tab]}`}
              accessibilityHint="Switches between the chat and the mission’s work"
              onPress={() => setChoosingTab(true)}
              style={({ pressed }) => [styles.view, pressed && styles.pressed]}
            >
              <View style={styles.viewPill}>
                <Txt variant="label" numberOfLines={1}>
                  {tabNames[tab]}
                </Txt>
                <Icon icon="disclosure" size={14} tone="mutedForeground" />
              </View>
            </Pressable>
            <IconButton icon="more" label="Mission actions" onPress={() => setSheet("menu")} />
          </>
        ) : null
      }
    />
  );

  if (!environment || !mission)
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {header("Mission")}
        {environment && !snapshot && environment.enabled && environment.state !== "revoked" ? (
          environment.state === "offline" ? (
            <Empty
              icon="server-off"
              title={`${environment.label} is offline`}
              detail="This mission shows up when it answers."
              action={
                <Button label="Try again" onPress={() => environments.retry(environment.key)} />
              }
            />
          ) : (
            <Loading label={`Connecting to ${environment.label}`} />
          )
        ) : (
          <Empty
            icon="chat"
            title="Mission not found"
            detail="It was deleted, or its server isn’t paired with this phone."
            action={<Button label="Back to missions" onPress={() => router.dismissTo("/")} />}
          />
        )}
      </View>
    );

  const project = snapshot?.projects.find((entry) => entry.id === mission.projectId) ?? null;
  const ownerBot = missionOwner(mission, snapshot?.bots ?? []);
  const owner = ownerBot ? { botId: ownerBot.id, name: ownerBot.name } : null;
  const settings = missionRunSettings(mission, ownerBot, catalog.standard);
  const files = changes.value?.changes.files.length ?? 0;
  const params2 = { environmentId: params.environmentId, missionId: mission.id };
  const changed = counted(files, "changed file", "changed files");
  const tabs: ReadonlyArray<PickOption<Tab>> = [
    { value: "chat", label: tabNames.chat },
    {
      value: "activity",
      label: tabNames.activity,
      detail: counted(workCount(work), "item", "items"),
    },
    ...(workspace
      ? ([
          { value: "changes", label: tabNames.changes, detail: changed },
          { value: "files", label: tabNames.files },
          { value: "terminal", label: tabNames.terminal },
        ] as const)
      : []),
  ];

  const place = [
    project?.name ?? "No project",
    changed ?? (servers.length > 1 ? environment.label : undefined),
  ]
    .filter(Boolean)
    .join(" · ");

  const fallback = snapshot ? threadWatchPullRequests(snapshot.threadSettings) : false;
  const watch =
    mission.watchPullRequests === null || mission.watchPullRequests === undefined
      ? "default"
      : mission.watchPullRequests
        ? "on"
        : "off";

  const parent = snapshot?.missions.find((entry) => entry.id === mission.parentMissionId);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {find === null ? (
        header(mission.name, place)
      ) : (
        <View style={styles.find}>
          <View style={styles.fill}>
            <SearchField
              value={find}
              onChangeText={setFind}
              placeholder="Find in conversation"
              autoFocus
            />
          </View>
          <IconButton icon="close" label="Close search" onPress={() => setFind(null)} />
        </View>
      )}
      {connected ? null : (
        <View style={styles.banner}>
          <Banner
            icon="wifi-off"
            title={environment.state === "connecting" ? "Reconnecting…" : "Connection lost"}
            detail="The agent keeps working. The app catches up when it reconnects."
            action={
              environment.state === "offline" ? (
                <Button
                  label="Retry"
                  size="sm"
                  tone="secondary"
                  onPress={() => environments.retry(environment.key)}
                />
              ) : undefined
            }
          />
        </View>
      )}
      <View style={styles.fill}>
        {tab === "chat" ? (
          <MissionChat
            environment={environment}
            mission={mission}
            thread={thread}
            owner={owner}
            highlight={find?.trim() || null}
          />
        ) : tab === "activity" ? (
          <MissionActivityTab environment={environment} missionId={mission.id} work={work} />
        ) : tab === "changes" ? (
          <MissionChangesTab environment={environment} mission={mission} project={project} />
        ) : tab === "files" ? (
          <MissionFilesTab environment={environment} mission={mission} project={project} />
        ) : (
          <MissionTerminalTab environment={environment} mission={mission} project={project} />
        )}
      </View>
      <PickSheet<Tab>
        open={choosingTab}
        title="View"
        options={tabs}
        value={tab}
        onClose={() => setChoosingTab(false)}
        onPick={setTab}
      />
      <MissionSheets
        sheet={sheet}
        environment={environment}
        targets={[{ key: environment.key, mission }]}
        onSheet={setSheet}
        onDone={(action) => {
          if (action !== "other") goBack();
        }}
        extra={
          <Row
            icon="search"
            title="Find in conversation"
            onPress={() => {
              setSheet(null);
              setTab("chat");
              setFind("");
            }}
          />
        }
      />
      <Sheet open={details} title={mission.name} onClose={() => setDetails(false)}>
        <Group>
          <Row
            title="Owner"
            value={owner?.name ?? defaultAgentName}
            trail={ownerBot ? "forward" : undefined}
            onPress={
              ownerBot
                ? () => {
                    setDetails(false);
                    router.push({
                      pathname: "/env/[environmentId]/agent/[botId]",
                      params: { environmentId: params.environmentId, botId: ownerBot.id },
                    });
                  }
                : undefined
            }
          />
          <Row
            title="Model"
            value={[modelLabel(catalog, settings.model), effortText(settings.effort)]
              .filter(Boolean)
              .join(", ")}
          />
          {mission.number === undefined ? null : (
            <Row title="Mission" value={`M-${mission.number}`} />
          )}
          {parent ? <Row title="Started from" value={parent.name} /> : null}
          <Row title="Server" value={environment.label} />
          <Row title="Last activity" value={formatFullDate(mission.lastActivityAt)} />
          <Row
            title="Cost"
            value={
              thread.usage.costUsd === null
                ? "Not reported"
                : `${usd.format(thread.usage.costUsd)}${thread.usage.partial ? "+" : ""}`
            }
            trail="forward"
            onPress={() => {
              setDetails(false);
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/usage",
                params: params2,
              });
            }}
          />
        </Group>
        {mission.workspaces.map((entry) => {
          const repository = project?.repositories.find(({ id }) => id === entry.repositoryId);

          return (
            <View key={entry.repositoryId}>
              <SectionHeader title={repository?.name ?? "Workspace"} />
              <Group>
                <Row
                  icon="git-branch"
                  title={entry.branch ?? "Detached HEAD"}
                  detail={mission.mode === "checkout" ? "Existing checkout" : "Its own worktree"}
                />
                {repository?.baseBranch ? <Row title="Into" value={repository.baseBranch} /> : null}
                <Row
                  icon="clipboard"
                  title="Copy path"
                  detail={entry.workspacePath}
                  detailLines={1}
                  onPress={() =>
                    void Clipboard.setStringAsync(entry.workspacePath).then(() => toast("Copied"))
                  }
                />
              </Group>
            </View>
          );
        })}
        {mission.workspaces.length > 0 && snapshot ? (
          <>
            <SectionHeader title="Pull requests" />
            <Group>
              <Row
                title="Watch"
                detail="Wakes the agent when checks fail, a review lands or it conflicts"
                value={
                  watch === "default"
                    ? `Default, ${fallback ? "on" : "off"}`
                    : missionWatchesPullRequests(mission, snapshot.threadSettings)
                      ? "On"
                      : "Off"
                }
                trail={operates ? "choose" : undefined}
                onPress={operates ? () => setWatching(true) : undefined}
              />
            </Group>
          </>
        ) : null}
        <Txt> </Txt>
        <PickSheet<string>
          open={watching}
          title="Watch pull requests"
          value={watch}
          options={[
            { value: "default", label: `Default (${fallback ? "on" : "off"})` },
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
          onClose={() => setWatching(false)}
          onPick={(value) =>
            void send(
              {
                type: "set-mission-watch-pull-requests",
                missionId: mission.id,
                watch: value === "default" ? null : value === "on",
              },
              "snapshot",
            )
          }
        />
      </Sheet>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    pressed: { opacity: 0.6 },
    view: { height: 44, justifyContent: "center" },
    viewPill: {
      height: 32,
      paddingLeft: 12,
      paddingRight: 9,
      borderRadius: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: colors.active,
    },
    find: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingRight: 4 },
    banner: { paddingHorizontal: 16, paddingTop: 10 },
  }),
);
