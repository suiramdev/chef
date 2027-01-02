import { botAvatar, type PromptMention } from "@chef/domain";
import { IconBolt } from "@pixilui/icons/react/bolt";
import { IconPlan } from "@pixilui/icons/react/plan";
import { IconSearch } from "@pixilui/icons/react/search";
import { useNavigate } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import { FirstMissionIdeasView, IdeaView } from "./FirstMissionIdeasView";

export function FirstMissionIdeas({ projectId }: { projectId: string | null }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const agent =
    view.status === "ready" ? view.snapshot.bots.find((bot) => bot.archivedAt === null) : undefined;

  const write = (prompt: string, mentions: ReadonlyArray<PromptMention> = []) =>
    void navigate({
      to: "/",
      search: { projectId },
      state: { newMissionPrompt: prompt, newMissionMentions: mentions },
    });

  return (
    <FirstMissionIdeasView>
      {projectId === null ? (
        <IdeaView
          icon={<IconPlan aria-hidden="true" />}
          title="Plan an idea"
          description="Answer a few questions, get a plan"
          onChoose={() =>
            write("Help me turn an idea into a plan. Ask me what I want to build first.")
          }
        />
      ) : (
        <>
          <IdeaView
            icon={<IconSearch aria-hidden="true" />}
            title="Explain this project"
            description="How it’s built and where to look first"
            onChoose={() =>
              write(
                "Explain how this project is built: what it does, its main parts and which files to read first. Don’t change anything.",
              )
            }
          />
          <IdeaView
            icon={<IconBolt aria-hidden="true" />}
            title="Fix something small"
            description="Find one bug, fix it and test it"
            onChoose={() =>
              write("Find one small bug in this project, fix it, and check the fix with a test.")
            }
          />
        </>
      )}
      {agent && (
        <IdeaView
          icon={<AgentAvatar avatar={botAvatar(agent)} className="size-5" />}
          title={`Ask ${agent.name}`}
          description="Start with your new agent"
          onChoose={() =>
            write(`@${agent.name} `, [
              { start: 0, end: agent.name.length + 1, target: { type: "bot", botId: agent.id } },
            ])
          }
        />
      )}
    </FirstMissionIdeasView>
  );
}
