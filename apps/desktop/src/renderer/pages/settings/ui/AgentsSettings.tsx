import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { botAvatar, type Bot } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link } from "@tanstack/react-router";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  settingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

const addAgent = (
  <Button size="sm" render={<Link to="/settings/agents/new" />}>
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

  if (view.status !== "ready") return null;
  const agents = view.snapshot.bots.filter((bot) => bot.archivedAt === null);

  return (
    <SettingsPage
      eyebrow="Agents"
      title="Agents"
      description="Specialists you mention with @ in a mission. Messages without a mention go to Pi."
      actions={agents.length > 0 && addAgent}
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
            <EmptyContent>{addAgent}</EmptyContent>
          </Empty>
        </div>
      ) : (
        <ul aria-label="Agents" className={settingsCard}>
          {agents.map((agent) => {
            const summaryId = `agent-${agent.id}-summary`;

            return (
              <li key={agent.id}>
                <Link
                  to="/settings/agents/$agentId"
                  params={{ agentId: agent.id }}
                  aria-label={agent.name}
                  aria-describedby={summaryId}
                  className={settingsLinkRow}
                >
                  <SettingsRow
                    icon={<AgentAvatarBadge avatar={botAvatar(agent)} className="size-6" />}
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
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsPage>
  );
}
