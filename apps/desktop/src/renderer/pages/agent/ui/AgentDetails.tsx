import type { Bot, Project } from "@chef/domain";

import { usePiAccountModels } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";
import { AgentDetailsView } from "./AgentDetailsView";

const addedOn = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export function availabilityText(agent: Bot, projects: ReadonlyArray<Project>) {
  const { availability } = agent;

  if (availability.type === "everywhere") return "Every Project, and missions outside Projects";
  if (availability.type === "outside-projects") return "Only missions outside Projects";

  const names = projects
    .filter((project) => availability.projectIds.includes(project.id))
    .map((project) => project.name);

  return names.length > 0 ? names.join(", ") : "No Project yet";
}

function skillsText(agent: Bot) {
  const { skills } = agent;

  if (skills.type === "all") return "All installed skills";
  if (skills.type === "none" || skills.names.length === 0) return "No skills";

  return skills.names.join(", ");
}

export const approvalText = (agent: Bot) =>
  agent.approvalMode === "ask"
    ? "Asks before every command or file edit"
    : "Follows the mission’s approval mode";

export const addedText = (agent: Bot) => addedOn.format(new Date(agent.createdAt));

export function useAgentModelName(agent: Bot) {
  const { catalog } = usePiAccountModels();

  return agent.model
    ? (catalog.all.find((item) => item.id === agent.model)?.name ?? agent.model)
    : catalog.default.model
      ? `Pi’s default, ${catalog.default.model.name}`
      : "Pi’s default model";
}

export function AgentDetails({
  agent,
  projects,
  onDelete,
}: {
  agent: Bot;
  projects: ReadonlyArray<Project>;
  onDelete(): void;
}) {
  const { server } = useDesktopState();
  const model = useAgentModelName(agent);

  return (
    <AgentDetailsView
      agentId={agent.id}
      description={agent.description}
      instructions={agent.instructions}
      model={model}
      effort={agent.effort}
      approvals={approvalText(agent)}
      worksIn={availabilityText(agent, projects)}
      skills={skillsText(agent)}
      connectors={agent.mcpServers.length > 0 ? agent.mcpServers.join(", ") : "None"}
      added={addedText(agent)}
      editable={server === null}
      onDelete={onDelete}
    />
  );
}
