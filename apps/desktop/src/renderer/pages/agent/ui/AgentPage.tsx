import { effortLabels } from "@chef/client-runtime/agent-models";
import { botAvatar, type Bot, type Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconCalendar } from "@pixilui/icons/react/calendar";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconMore } from "@pixilui/icons/react/more";
import { IconSidebarRight } from "@pixilui/icons/react/sidebar-right";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useId, useState } from "react";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { usePageTab } from "../../../shared/model";
import { AgentAvatarBadge, type AgentMood } from "../../../shared/ui/agent-avatar";
import { DetailRow } from "../../../shared/ui/detail-row";
import { ActivityLinkContext } from "../../../widgets/chat-transcript";
import { AgentChat } from "./AgentChat";
import { addedText, availabilityText, useAgentModelName } from "./AgentDetails";
import { AgentSidebar, type AgentSidebarTab } from "./AgentSidebar";

function MissingAgent() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconAgent />
        </EmptyMedia>
        <EmptyTitle>
          <h1>Agent not found</h1>
        </EmptyTitle>
        <EmptyDescription>This agent was deleted or never existed.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Go home
        </Button>
      </EmptyContent>
    </Empty>
  );
}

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
  const [open, setOpen] = useState(false);
  const model = useAgentModelName(agent);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <h1 className="flex min-w-0">
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-w-0 shrink"
              title={agent.name}
            />
          }
        >
          <AgentAvatarBadge avatar={botAvatar(agent)} mood={mood} className="size-5 shrink-0" />
          <span className="truncate font-medium text-foreground">{agent.name}</span>
        </PopoverTrigger>
      </h1>
      <PopoverContent align="start" className="w-84 max-w-(--available-width)">
        <div className="flex items-start gap-2">
          <PopoverTitle className="my-1 min-w-0 flex-1 wrap-anywhere">{agent.name}</PopoverTitle>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="icon-sm" aria-label="More actions" />
              }
            >
              <IconMore aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                render={<Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} />}
              >
                <IconEqualizer aria-hidden="true" />
                Edit agent
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                <IconDelete aria-hidden="true" />
                Delete agent
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {agent.description && <PopoverDescription>{agent.description}</PopoverDescription>}
        <dl>
          <DetailRow Icon={IconAiBrain} label="Model">
            <span className="truncate" title={model}>
              {model}
            </span>
            {agent.effort && <span className="shrink-0">· {effortLabels[agent.effort]}</span>}
          </DetailRow>
          <DetailRow Icon={IconGuardrail} label="Approvals">
            {agent.approvalMode === "ask" ? "Asks first" : "Follows the mission"}
          </DetailRow>
          <DetailRow Icon={IconKnowledge} label="Works in">
            <span className="truncate" title={availabilityText(agent, projects)}>
              {agent.availability.type === "everywhere"
                ? "Every project"
                : availabilityText(agent, projects)}
            </span>
          </DetailRow>
          <DetailRow Icon={IconCalendar} label="Added">
            {addedText(agent)}
          </DetailRow>
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export function AgentPage({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const pageTab = usePageTab();
  const sidebarId = useId();
  const [tab, setTab] = useState<AgentSidebarTab>("missions");
  const [sidebar, setSidebar] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mood, setMood] = useState<AgentMood>();
  const openMissions = useCallback(() => {
    setTab("missions");
    setSidebar(true);
  }, []);

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent) return <MissingAgent />;
  const projects = view.snapshot.projects.filter((project) => project.archivedAt === null);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-1 border-b px-2">
        <AgentTitle
          agent={agent}
          mood={mood}
          projects={projects}
          onDelete={() => setDeleting(true)}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Agent sidebar"
                aria-expanded={sidebar}
                aria-controls={sidebar ? sidebarId : undefined}
                onClick={() => setSidebar((open) => !open)}
              />
            }
          >
            <IconSidebarRight aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{sidebar ? "Hide sidebar" : "Show sidebar"}</TooltipContent>
        </Tooltip>
      </header>
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ActivityLinkContext value={openMissions}>
            <AgentChat key={agent.id} agent={agent} onMoodChange={setMood} />
          </ActivityLinkContext>
        </div>
        {sidebar && (
          <AgentSidebar
            id={sidebarId}
            agent={agent}
            mood={mood}
            projects={projects}
            tab={tab}
            onTabChange={setTab}
            onDelete={() => setDeleting(true)}
          />
        )}
      </div>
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
    </div>
  );
}
