import { threadApprovalMode } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import type { ChefApp } from "@usechef/plugin-sdk/app";
import { pluginMission } from "@usechef/plugin-sdk/stable";

import { desktop, localServerId, serverOf } from "../api";

async function snapshotOf(serverId: string): Promise<Snapshot> {
  const reply = await desktop.command({ type: "snapshot" }, serverId);

  if (reply.type !== "snapshot") throw new Error("Unexpected response from the local service");

  return reply.snapshot;
}

function serverFor(serverId: string | undefined, ids: ReadonlyArray<string | null | undefined>) {
  const named = new Set([
    ...(serverId === undefined ? [] : [serverId]),
    ...ids.flatMap((id) => (id ? [serverOf(id)] : [])),
  ]);

  if (named.size > 1)
    throw new Error("A mission's project, its agent and its server must be on the same server.");

  const [only = localServerId] = named;

  return only;
}

const setArchived = async (missionId: string, archived: boolean) => {
  await desktop.request({ type: "set-mission-archived", missionId, archived });
};

export const actions: Pick<
  ChefApp,
  "startMission" | "archiveMission" | "unarchiveMission" | "sendMessage"
> = {
  startMission: async ({ prompt, projectId = null, agentId = null, serverId: wanted }) => {
    const serverId = serverFor(wanted, [projectId, agentId]);
    const { agentAccounts, bots, threadSettings } = await snapshotOf(serverId);
    const agent = bots.find((bot) => bot.id === agentId);

    if (agentId !== null && !agent) throw new Error("This agent no longer exists.");
    const agentAccountId =
      agent?.agentAccountId ??
      agentAccounts.find(({ harnessId }) => harnessId === (agent?.harnessId ?? "chef"))?.id;

    if (!agentAccountId)
      throw new Error(
        "Connect Claude Code, Codex, OpenCode or Antigravity in Settings → Models, then try again.",
      );

    const started = await desktop.command(
      {
        type: "start-mission",
        projectId,
        agentAccountId,
        ownerBotId: agentId,
        model: null,
        effort: null,
        approvalMode: threadApprovalMode(threadSettings),
        mode: "worktree",
        prompt,
        context: { mentions: [], attachmentIds: [] },
      },
      serverId,
    );

    const mission =
      started.type === "mission-started" &&
      started.snapshot.missions.find(({ id }) => id === started.missionId);

    if (!mission) throw new Error("Unexpected response from the local service");

    return pluginMission(serverId, mission, started.snapshot);
  },
  archiveMission: (missionId) => setArchived(missionId, true),
  unarchiveMission: (missionId) => setArchived(missionId, false),
  sendMessage: async (missionId, text) => {
    const { missions, threadSettings } = await snapshotOf(serverOf(missionId));
    const mission = missions.find(({ id }) => id === missionId);

    if (!mission) throw new Error("This mission no longer exists.");

    await desktop.sendMessage({
      type: "send-message",
      missionId,
      prompt: text,
      model: mission.model,
      effort: mission.effort,
      effortAuto: mission.effortAuto ?? false,
      approvalMode: threadApprovalMode(threadSettings),
      context: { mentions: [], attachmentIds: [] },
    });
  },
};
