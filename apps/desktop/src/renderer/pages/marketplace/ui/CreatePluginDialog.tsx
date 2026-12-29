import type { InstalledSkill } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { type PluginIdea, pluginIdeas } from "../config/plugin-ideas";
import { ready, useMarketplaceStore } from "../model/store";
import {
  CreatePluginDialogView,
  PluginIdeaView,
  PluginSkillOff,
  PluginToolsMissing,
} from "./CreatePluginDialogView";

const skillName = "build-plugin";

const skillCall = `/${skillName}`;

export function CreatePluginDialog({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  const skills = ready(useMarketplaceStore((state) => state.skills))?.skills;
  const skill = skills?.find((item) => item.name === skillName && item.source.type === "chef");
  const blocked = skills !== undefined && !skill?.enabled;

  const start = ({ request }: PluginIdea) => {
    onClose();
    void navigate({
      to: "/",
      search: { projectId: null },
      state: {
        newMissionPrompt: `${skillCall} Build a Chef plug-in that ${request}`,
        newMissionMentions: [
          { start: 0, end: skillCall.length, target: { type: "skill", name: skillName } },
        ],
      },
    });
  };

  return (
    <CreatePluginDialogView notice={blocked && <SkillOff skill={skill} />} onClose={onClose}>
      {pluginIdeas.map((idea) => (
        <PluginIdeaView
          key={idea.title}
          icon={<idea.icon aria-hidden="true" />}
          title={idea.title}
          summary={idea.summary}
          disabled={blocked}
          onStart={() => start(idea)}
        />
      ))}
    </CreatePluginDialogView>
  );
}

function SkillOff({ skill }: { skill: InstalledSkill | undefined }) {
  if (!skill) return <PluginToolsMissing />;

  const turnOn = () =>
    useMarketplaceStore
      .getState()
      .changeSkills({ type: "set-skill-enabled", directory: skill.directory, enabled: true })
      .catch((cause: unknown) => toast.error(userMessage(cause)));

  return <PluginSkillOff skill={skillName} onTurnOn={() => void turnOn()} />;
}
