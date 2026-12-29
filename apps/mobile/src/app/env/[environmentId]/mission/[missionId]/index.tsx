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
import {
  ConnectionBannerView,
  FindBarView,
  MissingMissionScreenView,
  MissingMissionView,
  MissionBarView,
  MissionDetailsView,
  MissionScreenView,
  WorkspaceDetailsView,
} from "../../../../../screens/env/environmentId/mission/missionId/index-view";
import { Row } from "../../../../../ui/list";
import { type MissionSheet, MissionSheets } from "../../../../../ui/mission-sheets";
import { type PickOption, PickSheet } from "../../../../../ui/pick-sheet";
import { goBack } from "../../../../../ui/screen";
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
    <MissionBarView
      title={title}
      subtitle={subtitle}
      view={mission ? tabNames[tab] : undefined}
      onDetails={mission ? () => setDetails(true) : undefined}
      onView={() => setChoosingTab(true)}
      onMenu={() => setSheet("menu")}
    />
  );

  if (!environment || !mission)
    return (
      <MissingMissionScreenView>
        {header("Mission")}
        <MissingMissionView
          reason={
            environment && !snapshot && environment.enabled && environment.state !== "revoked"
              ? environment.state === "offline"
                ? "offline"
                : "connecting"
              : "not-found"
          }
          server={environment?.label}
          onRetry={() => environment && environments.retry(environment.key)}
          onBack={() => router.dismissTo("/")}
        />
      </MissingMissionScreenView>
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
    <MissionScreenView
      bar={
        find === null ? (
          header(mission.name, place)
        ) : (
          <FindBarView query={find} onQuery={setFind} onClose={() => setFind(null)} />
        )
      }
      banner={
        connected ? null : (
          <ConnectionBannerView
            connecting={environment.state === "connecting"}
            onRetry={
              environment.state === "offline"
                ? () => environments.retry(environment.key)
                : undefined
            }
          />
        )
      }
      sheets={
        <>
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
          <MissionDetailsView
            open={details}
            title={mission.name}
            owner={owner?.name ?? defaultAgentName}
            model={[modelLabel(catalog, settings.model), effortText(settings.effort)]
              .filter(Boolean)
              .join(", ")}
            number={mission.number}
            parent={parent?.name}
            server={environment.label}
            lastActivity={formatFullDate(mission.lastActivityAt)}
            cost={
              thread.usage.costUsd === null
                ? "Not reported"
                : `${usd.format(thread.usage.costUsd)}${thread.usage.partial ? "+" : ""}`
            }
            watch={
              mission.workspaces.length > 0 && snapshot
                ? watch === "default"
                  ? `Default, ${fallback ? "on" : "off"}`
                  : missionWatchesPullRequests(mission, snapshot.threadSettings)
                    ? "On"
                    : "Off"
                : undefined
            }
            onOwner={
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
            onCost={() => {
              setDetails(false);
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/usage",
                params: params2,
              });
            }}
            onWatch={operates ? () => setWatching(true) : undefined}
            onClose={() => setDetails(false)}
            picker={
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
            }
          >
            {mission.workspaces.map((entry) => {
              const repository = project?.repositories.find(({ id }) => id === entry.repositoryId);

              return (
                <WorkspaceDetailsView
                  key={entry.repositoryId}
                  name={repository?.name ?? "Workspace"}
                  branch={entry.branch ?? "Detached HEAD"}
                  worktree={mission.mode !== "checkout"}
                  into={repository?.baseBranch}
                  path={entry.workspacePath}
                  onCopy={() =>
                    void Clipboard.setStringAsync(entry.workspacePath).then(() => toast("Copied"))
                  }
                />
              );
            })}
          </MissionDetailsView>
        </>
      }
    >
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
    </MissionScreenView>
  );
}
