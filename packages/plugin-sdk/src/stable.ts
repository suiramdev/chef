import {
  type Author,
  type EndedRun,
  type EndedRunStatus,
  isMissionUnread,
  type MissionActivity,
  missionActivityStatuses,
} from "@chef/domain";
import type { Snapshot } from "@chef/protocol";

import type {
  Agent,
  Message,
  MessageSender,
  Mission,
  MissionRun,
  MissionStatus,
  Project,
  RunResult,
} from "./data";

export interface PluginData {
  readonly missions: ReadonlyArray<Mission>;
  readonly projects: ReadonlyArray<Project>;
  readonly agents: ReadonlyArray<Agent>;
}

type MissionSources = Pick<Snapshot, "activity" | "threads">;

const statuses: Record<MissionActivity["status"], MissionStatus> = {
  preparing: "working",
  running: "working",
  "awaiting-approval": "waiting",
};

const results: Record<EndedRunStatus, RunResult> = {
  completed: "completed",
  failed: "failed",
  cancelled: "stopped",
  interrupted: "interrupted",
};

function lastRun(threads: Snapshot["threads"]): MissionRun | null | undefined {
  let last: EndedRun | null = null;

  for (const { lastEndedRun } of threads) {
    if (lastEndedRun === undefined) return undefined;
    if (lastEndedRun && (!last || lastEndedRun.endedAt > last.endedAt)) last = lastEndedRun;
  }

  return last && { result: results[last.status], endedAt: last.endedAt };
}

function missionReader(serverId: string, { activity, threads }: MissionSources) {
  const active = missionActivityStatuses(activity);
  const threadsOf = Map.groupBy(threads, ({ missionId }) => missionId);

  return (mission: Snapshot["missions"][number]): Mission => {
    const status = active.get(mission.id);
    const owned = threadsOf.get(mission.id) ?? [];

    return {
      id: mission.id,
      serverId,
      name: mission.name,
      projectId: mission.projectId,
      agentId: mission.ownerBotId,
      status: status === undefined ? "idle" : statuses[status],
      preparing: status === "preparing",
      lastRun: lastRun(owned),
      unread: isMissionUnread(mission, owned),
      archived: mission.archivedAt !== null,
      lastActivityAt: mission.lastActivityAt,
      workspaces: mission.workspaces.map(({ repositoryId, branch, workspacePath }) => ({
        repositoryId,
        branch,
        path: workspacePath,
      })),
    };
  };
}

export const pluginMission = (
  serverId: string,
  mission: Snapshot["missions"][number],
  sources: MissionSources,
): Mission => missionReader(serverId, sources)(mission);

export const pluginData = (
  serverId: string,
  snapshot: MissionSources & Pick<Snapshot, "missions" | "projects" | "bots">,
): PluginData => ({
  missions: snapshot.missions.map(missionReader(serverId, snapshot)),
  projects: snapshot.projects.map((project) => ({
    id: project.id,
    serverId,
    name: project.name,
    archived: project.archivedAt !== null,
    repositories: project.repositories.map(({ id, name, repositoryPath }) => ({
      id,
      name,
      path: repositoryPath,
    })),
  })),
  agents: snapshot.bots.map((bot) => ({
    id: bot.id,
    serverId,
    name: bot.name,
    title: bot.title,
    description: bot.description,
    archived: bot.archivedAt !== null,
  })),
});

function senderOf(author: Author): MessageSender {
  switch (author.type) {
    case "person":
      return { type: "user" };
    case "assistant":
      return { type: "agent", agentId: null };
    case "bot":
      return { type: "agent", agentId: author.botId };
    case "chef":
      return { type: "chef" };
  }
}

export const pluginMessage = (
  serverId: string,
  message: {
    readonly messageId: string;
    readonly author: Author;
    readonly text: string;
    readonly createdAt: string;
  },
): Message => ({
  id: message.messageId,
  serverId,
  sentBy: senderOf(message.author),
  text: message.text,
  sentAt: message.createdAt,
});
