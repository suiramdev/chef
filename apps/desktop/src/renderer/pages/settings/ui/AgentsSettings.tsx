import { botAvatar, type Bot } from "@chef/domain";
import { useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { addAgent, copyAgent, useCopyBlocker } from "../../../widgets/agent-form";
import {
  AddAgentButton,
  AgentListView,
  AgentRow,
  AgentsSettingsView,
  NoAgents,
} from "./AgentsSettingsView";

const addAgentButton = <AddAgentButton onClick={addAgent} />;

function skillsSummary(agent: Bot) {
  if (agent.skills.type === "all") return "All skills";
  if (agent.skills.type === "none" || agent.skills.names.length === 0) return "No skills";

  return agent.skills.names.length === 1 ? "1 skill" : `${agent.skills.names.length} skills`;
}

export function AgentsSettings() {
  const { view } = useDesktopState();
  const [deleting, setDeleting] = useState<Bot | null>(null);
  const copyBlocker = useCopyBlocker();

  if (view.status !== "ready") return null;
  const agents = view.snapshot.bots.filter((bot) => bot.archivedAt === null);

  return (
    <AgentsSettingsView addAgent={agents.length > 0 && addAgentButton}>
      {agents.length === 0 ? (
        <NoAgents addAgent={addAgentButton} />
      ) : (
        <AgentListView>
          {agents.map((agent) => (
            <AgentRow
              key={agent.id}
              agentId={agent.id}
              name={agent.name}
              title={agent.title}
              skills={skillsSummary(agent)}
              alwaysAsks={agent.approvalMode === "ask"}
              avatar={<AgentAvatarBadge avatar={botAvatar(agent)} mood="idle" className="size-6" />}
              copyBlocker={copyBlocker(agent.id)}
              onCopy={() => copyAgent(agent.id)}
              onDelete={() => setDeleting(agent)}
            />
          ))}
        </AgentListView>
      )}
      {deleting && (
        <DeleteAgentDialog
          agent={deleting}
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
        />
      )}
    </AgentsSettingsView>
  );
}
