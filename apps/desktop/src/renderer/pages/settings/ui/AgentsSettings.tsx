import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { botAvatar, type Bot } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { addAgent } from "../../../widgets/agent-form";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

const addAgentButton = (
  <Button type="button" size="sm" onClick={addAgent}>
    <IconPlusMedium aria-hidden="true" />
    Add agent
  </Button>
);

function skillsSummary(agent: Bot) {
  if (agent.skills.type === "all") return "All skills";
  if (agent.skills.type === "none" || agent.skills.names.length === 0) return "No skills";

  return agent.skills.names.length === 1 ? "1 skill" : `${agent.skills.names.length} skills`;
}

export function AgentsSettings() {
  const { view } = useDesktopState();
  const [deleting, setDeleting] = useState<Bot | null>(null);

  if (view.status !== "ready") return null;
  const agents = view.snapshot.bots.filter((bot) => bot.archivedAt === null);

  return (
    <SettingsPage
      eyebrow="Agents"
      title="Agents"
      description="Specialists you mention with @ in a mission."
      actions={agents.length > 0 && addAgentButton}
    >
      {agents.length === 0 ? (
        <div className="rounded-lg border border-dashed">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconAgent />
              </EmptyMedia>
              <EmptyTitle>No agents yet</EmptyTitle>
              <EmptyDescription>
                Add an agent with its own instructions, model and skills, then mention it in a
                mission.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>{addAgentButton}</EmptyContent>
          </Empty>
        </div>
      ) : (
        <SettingsCard render={<ul aria-label="Agents" />}>
          {agents.map((agent) => {
            const summaryId = `agent-${agent.id}-summary`;

            return (
              <li key={agent.id}>
                <ContextMenu>
                  <ContextMenuTrigger
                    render={
                      <Link
                        to="/settings/agents/$agentId"
                        params={{ agentId: agent.id }}
                        aria-label={agent.name}
                        aria-describedby={summaryId}
                        className={`${settingsLinkRow} data-popup-open:bg-hover`}
                      />
                    }
                  >
                    <SettingsRow
                      icon={
                        <AgentAvatarBadge
                          avatar={botAvatar(agent)}
                          mood="idle"
                          className="size-6"
                        />
                      }
                      title={agent.name}
                      description={
                        <span id={summaryId} className="break-words">
                          {agent.title} · {skillsSummary(agent)}
                          {agent.approvalMode === "ask" ? " · Always asks" : ""}
                        </span>
                      }
                    >
                      <SettingsRowChevron />
                    </SettingsRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem
                      render={
                        <Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} />
                      }
                    >
                      <IconSettingsSliderHor aria-hidden="true" />
                      Edit agent
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem variant="destructive" onClick={() => setDeleting(agent)}>
                      <IconTrashCan aria-hidden="true" />
                      Delete agent
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </li>
            );
          })}
        </SettingsCard>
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
    </SettingsPage>
  );
}
