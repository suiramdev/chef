import { missionActivityStatuses } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useNow } from "../../../../../model/clock";
import { effortText, modelLabel, useModels } from "../../../../../model/models";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import { openMission } from "../../../../../model/use-mission-actions";
import {
  ActivityStatusView,
  AgentDetailsView,
  AgentMissionsView,
  AgentProfileView,
  DeleteAgentView,
  MissingProfileView,
  NoAgentMissionsView,
  type ProfilePart,
} from "../../../../../screens/env/environmentId/agent/botId/profile-view";
import { ActivityOverview } from "../../../../../ui/activity-overview";
import { BotAvatar } from "../../../../../ui/avatar";
import { MissionRow } from "../../../../../ui/mission-row";
import { toast } from "../../../../../ui/toast";

export default function AgentProfileScreen() {
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const snapshot = environment?.snapshot ?? null;
  const bot = snapshot?.bots.find((entry) => entry.id === params.botId);
  const now = useNow();
  const [part, setPart] = useState<ProfilePart>("missions");
  const [deleting, setDeleting] = useState(false);
  const catalog = useModels(environment);
  const { busy, send } = useSend(environment?.key);
  const activity = useRemote(
    environment?.key,
    part === "activity" ? { type: "activity", projectId: null, botId: params.botId } : null,
    "activity",
  );

  if (!environment || !bot) return <MissingProfileView />;

  const admin = allows(environment, "admin") && environment.state === "connected";
  const statuses = missionActivityStatuses(snapshot?.activity ?? []);
  const projects = new Map(snapshot?.projects.map((project) => [project.id, project.name]));
  const missions = (snapshot?.missions ?? [])
    .filter((mission) => mission.ownerBotId === bot.id && mission.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  const edit = () => router.push({ pathname: "/env/[environmentId]/agent/[botId]/edit", params });

  const list = (title: string, items: typeof missions) =>
    items.length === 0 ? null : (
      <AgentMissionsView title={title} count={items.length}>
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
      </AgentMissionsView>
    );

  const where =
    bot.availability.type === "everywhere"
      ? "All projects"
      : bot.availability.type === "outside-projects"
        ? "Outside projects"
        : bot.availability.projectIds.map((id) => projects.get(id) ?? "Deleted").join(", ");

  return (
    <AgentProfileView
      name={bot.name}
      title={bot.title}
      avatar={<BotAvatar bot={bot} size={88} />}
      part={part}
      onPart={setPart}
      onEdit={admin ? edit : undefined}
      sheet={
        <DeleteAgentView
          open={deleting}
          name={bot.name}
          busy={busy}
          onDelete={() =>
            void send({ type: "delete-bot", botId: bot.id }, "bots").then((done) => {
              if (!done) return;
              toast(`${bot.name} deleted`, { icon: "delete" });
              router.dismissTo("/agents");
            })
          }
          onClose={() => setDeleting(false)}
        />
      }
    >
      {part === "missions" ? (
        missions.length === 0 ? (
          <NoAgentMissionsView name={bot.name} />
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
        activity.error || !activity.value ? (
          <ActivityStatusView error={activity.error} onRetry={() => void activity.refresh()} />
        ) : (
          <ActivityOverview
            days={activity.value.days}
            labels={{
              missions: "Missions joined",
              prompts: `Prompts to ${bot.name}`,
              time: "Working time",
            }}
          />
        )
      ) : (
        <AgentDetailsView
          description={bot.description}
          instructions={bot.instructions}
          model={[modelLabel(catalog, bot.model), effortText(bot.effort)]
            .filter(Boolean)
            .join(", ")}
          approvals={bot.approvalMode === "ask" ? "ask" : "follow"}
          where={where}
          skills={
            bot.skills.type === "all"
              ? "All"
              : bot.skills.type === "none"
                ? "None"
                : String(bot.skills.names.length)
          }
          connectors={bot.mcpServers.join(", ")}
          onMemory={() =>
            router.push({ pathname: "/env/[environmentId]/agent/[botId]/memory", params })
          }
          onDelete={admin ? () => setDeleting(true) : undefined}
        />
      )}
    </AgentProfileView>
  );
}
