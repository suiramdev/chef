import { botAvatar, type Bot, type Project } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useId, useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { usePageTab, useUnsent } from "../../../shared/model";
import type { AgentMood } from "../../../shared/ui/agent-avatar";
import { ActivityLinkContext } from "../../../widgets/chat-transcript";
import { AgentChat } from "./AgentChat";
import { addedText, availabilityText, useAgentModelName } from "./AgentDetails";
import { AgentPageView, AgentTitleView, MissingAgentView } from "./AgentPageView";
import { AgentSidebar } from "./AgentSidebar";
import type { AgentSidebarTab } from "./AgentSidebarView";

function AgentTitle({
  agent,
  mood,
  projects,
  onDelete,
}: {
  agent: Bot;
  mood: AgentMood | undefined;
  projects: ReadonlyArray<Project>;
  onDelete(): void;
}) {
  const model = useAgentModelName(agent);

  return (
    <AgentTitleView
      agentId={agent.id}
      name={agent.name}
      avatar={botAvatar(agent)}
      mood={mood}
      description={agent.description}
      model={model}
      effort={agent.effort}
      asksFirst={agent.approvalMode === "ask"}
      everywhere={agent.availability.type === "everywhere"}
      availability={availabilityText(agent, projects)}
      added={addedText(agent)}
      onDelete={onDelete}
    />
  );
}

export function AgentPage({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const pageTab = usePageTab();
  const sidebarId = useId();
  const [tab, setTab] = useUnsent<AgentSidebarTab>(`agent-sidebar-tab:${agentId}`, "missions");
  const [sidebar, setSidebar] = useUnsent(`agent-sidebar:${agentId}`, false);
  const [deleting, setDeleting] = useState(false);
  const [mood, setMood] = useState<AgentMood>();
  const openMissions = useCallback(() => {
    setTab("missions");
    setSidebar(true);
  }, [setTab, setSidebar]);

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent) return <MissingAgentView />;
  const projects = view.snapshot.projects.filter((project) => project.archivedAt === null);

  return (
    <AgentPageView
      title={
        <AgentTitle
          agent={agent}
          mood={mood}
          projects={projects}
          onDelete={() => setDeleting(true)}
        />
      }
      sidebarId={sidebarId}
      sidebarOpen={sidebar}
      onToggleSidebar={() => setSidebar((open) => !open)}
      chat={
        <ActivityLinkContext value={openMissions}>
          <AgentChat key={agent.id} agent={agent} onMoodChange={setMood} />
        </ActivityLinkContext>
      }
      sidebar={
        sidebar && (
          <AgentSidebar
            id={sidebarId}
            agent={agent}
            mood={mood}
            projects={projects}
            tab={tab}
            onTabChange={setTab}
            onDelete={() => setDeleting(true)}
          />
        )
      }
    >
      <DeleteAgentDialog
        agent={agent}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() =>
          void navigate({
            to: "/",
            search: {},
            state: pageTab ? { replacesTab: pageTab } : undefined,
          })
        }
      />
    </AgentPageView>
  );
}
