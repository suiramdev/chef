import { missionActivityStatuses } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useNow } from "../../../../../model/clock";
import { effortText, modelLabel, useModels } from "../../../../../model/models";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import { openMission } from "../../../../../model/use-mission-actions";
import { ActivityOverview } from "../../../../../ui/activity-overview";
import { BotAvatar } from "../../../../../ui/avatar";
import { Button, IconButton, Segmented } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { MissionRow } from "../../../../../ui/mission-row";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";
import { toast } from "../../../../../ui/toast";

type Part = "missions" | "activity" | "details";

export default function AgentProfileScreen() {
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const snapshot = environment?.snapshot ?? null;
  const bot = snapshot?.bots.find((entry) => entry.id === params.botId);
  const now = useNow();
  const [part, setPart] = useState<Part>("missions");
  const [deleting, setDeleting] = useState(false);
  const catalog = useModels(environment);
  const { busy, send } = useSend(environment?.key);
  const activity = useRemote(
    environment?.key,
    part === "activity" ? { type: "activity", projectId: null, botId: params.botId } : null,
    "activity",
  );

  if (!environment || !bot)
    return (
      <Screen header={<NavBar title="Agent" />}>
        <Empty icon="chef-hat" title="Agent not found" />
      </Screen>
    );

  const admin = allows(environment, "admin") && environment.state === "connected";
  const statuses = missionActivityStatuses(snapshot?.activity ?? []);
  const projects = new Map(snapshot?.projects.map((project) => [project.id, project.name]));
  const missions = (snapshot?.missions ?? [])
    .filter((mission) => mission.ownerBotId === bot.id && mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  const edit = () => router.push({ pathname: "/env/[environmentId]/agent/[botId]/edit", params });

  const list = (title: string, items: typeof missions) =>
    items.length === 0 ? null : (
      <>
        <SectionHeader title={title} count={items.length} />
        {items.map((mission) => {
          const status = statuses.get(mission.id);
          const project = mission.projectId
            ? (projects.get(mission.projectId) ?? "Deleted project")
            : "No project";

          return (
            <MissionRow
              key={mission.id}
              now={now}
              item={{
                id: mission.id,
                environment,
                mission,
                project,
                meta: status === "awaiting-approval" ? "Waiting for you" : project,
                nested: false,
                pullRequest: null,
                status: status === "awaiting-approval" ? "attention" : status ? "busy" : "idle",
              }}
              onPress={() => openMission(params.environmentId, mission.id)}
            />
          );
        })}
      </>
    );

  const where =
    bot.availability.type === "everywhere"
      ? "All projects"
      : bot.availability.type === "outside-projects"
        ? "Outside projects"
        : bot.availability.projectIds.map((id) => projects.get(id) ?? "Deleted").join(", ");

  return (
    <Screen
      header={
        <NavBar
          title={bot.name}
          actions={
            admin ? <IconButton icon="edit" label={`Edit ${bot.name}`} onPress={edit} /> : null
          }
        />
      }
    >
      <View style={styles.head}>
        <BotAvatar bot={bot} size={88} />
        <Txt variant="heading">{bot.name}</Txt>
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {bot.title}
        </Txt>
      </View>
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { id: "missions", label: "Missions" },
          { id: "activity", label: "Activity" },
          { id: "details", label: "Details" },
        ]}
      />
      {part === "missions" ? (
        missions.length === 0 ? (
          <Empty icon="chat" title="No missions yet" detail={`Hand one to ${bot.name}.`} />
        ) : (
          <>
            {list(
              "In progress",
              missions.filter((mission) => statuses.has(mission.id)),
            )}
            {list(
              "Completed",
              missions.filter((mission) => !statuses.has(mission.id)),
            )}
          </>
        )
      ) : part === "activity" ? (
        activity.error ? (
          <Problem message={activity.error} onRetry={() => void activity.refresh()} />
        ) : activity.value ? (
          <ActivityOverview
            days={activity.value.days}
            labels={{
              missions: "Missions joined",
              prompts: `Prompts to ${bot.name}`,
              time: "Working time",
            }}
          />
        ) : (
          <Loading label="Loading activity" />
        )
      ) : (
        <>
          <View style={styles.gap} />
          <Group>
            <Row title="Description" detail={bot.description || "None"} />
            <Row title="Instructions" detail={bot.instructions || "None"} detailLines={6} />
          </Group>
          <View style={styles.gap} />
          <Group>
            <Row
              title="Model"
              value={[modelLabel(catalog, bot.model), effortText(bot.effort)]
                .filter(Boolean)
                .join(", ")}
            />
            <Row
              title="Approvals"
              value={bot.approvalMode === "ask" ? "Asks first" : "Follows the mission"}
            />
            <Row title="Works in" value={where} />
            <Row
              title="Skills"
              value={
                bot.skills.type === "all"
                  ? "All"
                  : bot.skills.type === "none"
                    ? "None"
                    : String(bot.skills.names.length)
              }
            />
            <Row title="Connectors" value={bot.mcpServers.join(", ") || "None"} />
            <Row
              title="Memory"
              trail="forward"
              onPress={() =>
                router.push({ pathname: "/env/[environmentId]/agent/[botId]/memory", params })
              }
            />
          </Group>
          {admin ? (
            <>
              <View style={styles.gap} />
              <Group>
                <Row title="Delete agent" tone="destructive" onPress={() => setDeleting(true)} />
              </Group>
            </>
          ) : null}
        </>
      )}
      <Sheet
        open={deleting}
        title={`Delete ${bot.name}?`}
        onClose={() => setDeleting(false)}
        footer={
          <Button
            label="Delete agent"
            tone="destructive"
            busy={busy}
            onPress={() =>
              void send({ type: "delete-bot", botId: bot.id }, "bots").then((done) => {
                if (!done) return;
                toast(`${bot.name} deleted`, { icon: "delete" });
                router.dismissTo("/agents");
              })
            }
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          Its chat, instructions and memory go away. Missions it owned stay, and what it wrote keeps
          its name.
        </Txt>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: 4, paddingHorizontal: 24, paddingBottom: 8 },
  center: { textAlign: "center" },
  gap: { height: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
