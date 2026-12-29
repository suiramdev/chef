import { startPrompt } from "@chef/client-runtime/forge-item-prompts";
import { botAvailableIn } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";

import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import { useItemMissions } from "../model/use-item-missions";
import { useStartMission } from "../model/use-start-mission";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";
import { AgentOptionView, HandOffView, NoAgentView, StartMissionView } from "./StartMissionView";

function HandOff() {
  const { detail } = useItem();
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const agents =
    view.status === "ready"
      ? view.snapshot.bots.filter((bot) => botAvailableIn(bot, detail.projectId))
      : [];

  if (agents.length === 0) return <NoAgentView />;

  function handOff(agentId: string) {
    const { text, mentions } = startPrompt(detail);

    void navigate({
      to: "/agents/$agentId",
      params: { agentId },
      state: { agentPrompt: text, agentMentions: mentions },
    });
  }

  return (
    <HandOffView noun={itemNoun(detail)}>
      {agents.map((agent) => (
        <AgentOptionView
          key={agent.id}
          name={agent.name}
          title={agent.title}
          icon={<OwnerIcon owner={agent} className="size-6" />}
          onSelect={() => handOff(agent.id)}
        />
      ))}
    </HandOffView>
  );
}

export function StartMission() {
  const { detail } = useItem();
  const start = useStartMission(detail);
  const [latest] = useItemMissions()(
    detail.missions
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
      .map(({ missionId }) => missionId),
  ).filter(({ mission }) => mission.archivedAt === null);

  if (!start && !latest) return null;

  return (
    <StartMissionView
      primary={detail.kind === "issue"}
      missionId={latest?.mission.id}
      onStart={start ? () => start(startPrompt(detail)) : undefined}
      handOff={<HandOff />}
    />
  );
}
