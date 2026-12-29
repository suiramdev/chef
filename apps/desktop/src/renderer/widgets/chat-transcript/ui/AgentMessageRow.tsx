import type { SentAgentMessage } from "@chef/client-runtime/thread-projection";
import { agentMessageStopReason, type AgentReference, type Bot } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { botAvatarById } from "../../../shared/ui/agent-avatar";
import { AgentLinkView, AgentMessageRowView, MissionLinkView } from "./AgentMessageRowView";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

export function AgentLink({ agent, bots }: { agent: AgentReference; bots: Bots }) {
  const { botId } = agent;
  const known = botId !== null && bots.some((bot) => bot.id === botId);

  return (
    <AgentLinkView
      name={agent.name}
      agentId={known ? botId : undefined}
      avatar={botId === null ? undefined : botAvatarById(bots, botId)}
    />
  );
}

function MissionLink({ missionId }: { missionId: string }) {
  const { view } = useDesktopState();
  const mission =
    view.status === "ready"
      ? view.snapshot.missions.find((item) => item.id === missionId)
      : undefined;

  return (
    <MissionLinkView
      name={mission?.name ?? null}
      missionId={missionId}
      deletedLabel="a mission that was deleted"
    />
  );
}

export function AgentMessageRow({ entry, bots }: { entry: SentAgentMessage; bots: Bots }) {
  const target =
    entry.target.type === "agent" ? (
      <AgentLink agent={{ botId: entry.target.botId, name: entry.target.name }} bots={bots} />
    ) : (
      <MissionLink missionId={entry.target.missionId} />
    );

  if (!entry.stopped) return null;

  return (
    <AgentMessageRowView
      sender={entry.sender.name}
      verb={entry.target.type === "agent" ? "messaging" : "posting in"}
      target={target}
      reason={agentMessageStopReason(entry.stopped)}
    />
  );
}
